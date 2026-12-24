import { AUTO_LINE } from './caption.js';

const PENDING = ['publishing', 'uncertain'];
const FEW = 7;

const tagOf = (term) => `#${term.name.replaceAll(' ', '')}`;
const isAuto = (post) => post.caption?.includes(AUTO_LINE);
const isTerm = (post, term) => isAuto(post) && post.caption.split(/\s+/).includes(tagOf(term));

/** 지난번에 결과를 모른 채 끝난 글이 있으면 먼저 확인한다. 여전히 모르면 멈춘다. */
async function settle(posts, d, me) {
  const p = posts.load().find((x) => PENDING.includes(x.status));
  if (!p) return;
  const now = await d.statusOf(p.containerId).catch(() => null);
  if (now === 'PUBLISHED') {
    const found = (await d.recent(me)).find((x) => isTerm(x, d.terms.find((t) => t.id === p.termId)));
    if (found) return posts.update(p.containerId, { status: 'published', mediaId: found.id });
  }
  if (now === 'EXPIRED' || now === 'ERROR') return posts.update(p.containerId, { status: 'failed', reason: now });
  throw new Error('지난번 글이 올라갔는지 확실하지 않아 멈췄어요. 인스타에서 직접 확인해 주세요.');
}

/** 하루 한 번의 실행. 바깥과 닿는 일은 모두 d로 받아 시험할 수 있게 한다. */
export async function runDaily(d, { retry = false } = {}) {
  if (d.paused()) return { result: 'paused' };
  const date = d.today();
  // extra는 사용자가 따로 올린 글이라 하루 한 번에 세지 않는다. 같은 용어를 막는 데는 그대로 쓴다.
  const ofToday = () => d.posts.load().filter((p) => p.date === date && !p.extra);
  if (ofToday().some((p) => p.status === 'published')) return { result: 'done' };
  if (!retry && ofToday().some((p) => p.status === 'failed')) return { result: 'rest' };

  const me = await d.connect();
  await settle(d.posts, d, me);
  if (ofToday().some((p) => p.status === 'published')) return { result: 'done' };

  const known = d.posts.load().map((p) => p.mediaId);
  if ((await d.recent(me)).some((p) => isAuto(p) && !known.includes(p.id))) {
    throw new Error('인스타에는 있는데 게시 기록에 없는 글이 있어 멈췄어요. 같은 글이 두 번 올라가지 않게 확인이 필요해요.');
  }

  const used = d.posts.load().filter((p) => p.status === 'published').map((p) => p.termId);
  const { term, next, left } = d.pick(used);
  if (!term) throw new Error('올릴 카드가 모두 떨어졌어요. 새 카드를 만들어 주세요.');

  let containerId;
  try {
    const { files, caption } = await d.prepare(term, next);
    const urls = await d.upload(files, `${date}-${term.id}`);
    const id = await d.container(me, urls, caption);
    if (d.paused()) return { result: 'paused' };
    if (d.today() !== date) throw new Error('만드는 동안 날짜가 바뀌어 올리지 않았어요.');
    // 요청을 보내기 전에 먼저 적어 둔다. 도중에 PC가 꺼져도 다시 올리지 않기 위해서다.
    d.posts.add({ date, termId: term.id, status: 'publishing', containerId: id });
    containerId = id;
    const out = await d.publish(me, id);
    if (out.status === 'published' && !out.mediaId) out.mediaId = (await d.recent(me).catch(() => [])).find((x) => isTerm(x, term))?.id;
    if (out.status === 'published' && !out.mediaId) Object.assign(out, { status: 'uncertain', reason: '올라간 글을 찾지 못했어요.' });
    d.posts.update(id, out);
    if (out.status === 'uncertain') throw new Error(`${term.name} 글이 올라갔는지 확실하지 않아요. 다시 올리지 않고 멈췄으니 인스타에서 확인해 주세요.`);
    if (out.status === 'failed') throw new Error(out.reason);
    const seen = await d.check(out.mediaId, caption);
    d.posts.update(id, { permalink: seen.permalink, problems: seen.problems });
    if (seen.problems.length) d.notify('카드뉴스를 확인해 주세요', `${term.name}: ${seen.problems.join(', ')}`);
    if (left - 1 <= FEW) d.notify('올릴 카드가 얼마 안 남았어요', `앞으로 ${left - 1}개 남았어요. 새 카드를 준비해 주세요.`);
    return { result: 'published', term, ...seen };
  } catch (error) {
    if (!containerId) d.posts.add({ date, termId: term.id, status: 'failed', reason: error.message });
    throw error;
  }
}
