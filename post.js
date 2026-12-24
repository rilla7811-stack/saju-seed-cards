import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { runDaily } from './lib/daily.js';
import { publicUrls } from './lib/images.js';
import { checkConnection, connectPatiently, containerStatus, recentPosts } from './lib/instagram.js';
import { openPosts } from './lib/posts.js';
import { checkPosted, makeContainer, publishOnce } from './lib/publish.js';

// GitHub Actions가 매일 실행한다. --rehearse는 게시 직전까지만, --post는 실제 게시.
const mode = process.argv[2];
const token = process.env.IG_TOKEN?.trim();
const io = { fetchFn: fetch, sleep };
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

/** 게시 기록을 저장소에 남긴다. 실패하면 예외가 나서 게시 요청까지 가지 않는다. */
function savePosts() {
  run('git', 'add', 'data/posts.json');
  run('git', 'commit', '-q', '-m', 'Update post record');
  try { run('git', 'push', '-q'); } catch {
    run('git', 'pull', '-q', '--rebase');
    run('git', 'push', '-q');
  }
}

/** 저장소에 이슈로 알린다. 주인에게 메일이 간다. 같은 제목이 열려 있으면 또 만들지 않는다. */
function notify(title, body) {
  console.log(`${title}: ${body}`);
  try {
    const open = JSON.parse(run('gh', 'issue', 'list', '--state', 'open', '--limit', '100', '--json', 'title'));
    if (!open.some((i) => i.title === title)) run('gh', 'issue', 'create', '--title', title, '--body', body);
  } catch { console.log('알림을 남기지 못했어요.'); }
}

const queue = JSON.parse(readFileSync('queue.json', 'utf8'));
const posts = openPosts('data/posts.json', savePosts);
const pick = (used) => {
  const left = queue.filter((t) => !used.includes(t.id));
  return { term: left[0] ?? null, next: left[1] ?? null, left: left.length };
};
const folder = (term) => `cards/${term.id}`;
const prepare = async (term) => ({
  files: [1, 2, 3, 4, 5, 6].map((n) => `${folder(term)}/${n}.jpg`),
  caption: readFileSync(`${folder(term)}/caption.txt`, 'utf8'),
});
const upload = (files) => publicUrls(files, files[0].replace(/\/1\.jpg$/, ''), run('git', 'rev-parse', 'HEAD'), io);
const container = (me, urls, caption) => makeContainer(me, urls, caption, token, io);

async function rehearse() {
  const me = await checkConnection(token);
  const { term, left } = pick(posts.load().filter((p) => p.status === 'published').map((p) => p.termId));
  if (!term) throw new Error('올릴 카드가 없어요.');
  const { files, caption } = await prepare(term);
  await container(me, await upload(files), caption);
  console.log(`${me.username}: ${term.name} 카드를 인스타가 받았어요. 게시 요청은 보내지 않았어요. 남은 카드 ${left}개.`);
}

async function post() {
  const out = await runDaily({
    terms: queue, posts, pick, prepare, upload, container, notify,
    today: () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()),
    paused: () => existsSync('일시정지'),
    connect: () => connectPatiently(token, io),
    recent: (me) => recentPosts(me, token),
    statusOf: (id) => containerStatus(id, token),
    publish: (me, id) => publishOnce(me, id, token, io),
    check: (id, caption) => checkPosted(id, caption, token, io),
  }, { retry: true }); // 분명히 안 올라간 글만 failed로 남으므로, 그날의 예비 실행이 다시 해도 안전하다.
  console.log(out.result === 'published' ? `${out.term.name} 글을 올렸어요: ${out.permalink ?? ''}`
    : { paused: '일시정지 상태라 올리지 않았어요.', done: '오늘 글은 이미 올렸어요.' }[out.result]);
}

try {
  if (!token) throw new Error('비밀 보관함에 IG_TOKEN이 없어요.');
  const job = { '--rehearse': rehearse, '--post': post }[mode];
  if (!job) throw new Error('--rehearse 또는 --post를 붙여 주세요.');
  await job();
} catch (error) {
  console.error(error.message);
  if (mode === '--post') notify('카드뉴스를 올리지 못했어요', error.message);
  process.exitCode = 1;
}
