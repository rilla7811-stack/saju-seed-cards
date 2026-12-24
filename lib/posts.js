import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 게시 기록. 파일이 깨졌으면 빈 기록으로 보지 않고 멈춘다. 바뀔 때마다 onSave로 바깥에도 저장한다. */
export function openPosts(file, onSave = () => {}) {
  const load = () => {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    try {
      const posts = JSON.parse(text);
      if (Array.isArray(posts)) return posts;
    } catch { /* 아래에서 알린다 */ }
    throw new Error('게시 기록(data/posts.json)이 깨져서 멈췄어요. 같은 글이 두 번 올라갈 수 있어 먼저 고쳐야 해요.');
  };
  const save = (posts) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(posts, null, 2));
    renameSync(`${file}.tmp`, file);
    onSave();
  };
  return {
    load,
    add(post) { save([...load(), post]); },
    update(containerId, change) { save(load().map((p) => (p.containerId === containerId ? { ...p, ...change } : p))); },
  };
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** 두 번 겹쳐 실행되지 않게 막는다. 전에 꺼진 실행이 남긴 표시는 치운다. */
export function lock(file) {
  for (let turn = 1; turn <= 2; turn += 1) {
    try {
      writeFileSync(file, String(process.pid), { flag: 'wx' });
      return () => rmSync(file, { force: true });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const pid = Number(readFileSync(file, 'utf8'));
      if (pid && alive(pid)) break;
      rmSync(file, { force: true });
    }
  }
  throw new Error('이미 실행 중이에요.');
}
