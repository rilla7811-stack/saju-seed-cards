import { api, containerStatus } from './instagram.js';

async function waitReady(id, token, { fetchFn, sleep }) {
  for (let turn = 1; turn <= 20; turn += 1) {
    const status = await containerStatus(id, token, fetchFn);
    if (status === 'FINISHED') return;
    if (status !== 'IN_PROGRESS') throw new Error(`인스타가 이미지를 받지 못했어요 (${status}).`);
    await sleep(5000);
  }
  throw new Error('인스타가 이미지를 준비하는 데 너무 오래 걸려요.');
}

/** 게시 직전 상태(묶음)까지만 만든다. 이것만으로는 계정에 아무것도 올라가지 않는다. */
export async function makeContainer(me, urls, caption, token, io) {
  if (!caption?.trim()) throw new Error('함께 올릴 글이 비어 있어요.');
  if ([...caption].length > 2200) throw new Error('함께 올릴 글이 2,200자를 넘어요.');
  if (urls.length !== 6) throw new Error(`이미지가 6장이 아니에요 (${urls.length}장).`);
  const children = [];
  for (const image_url of urls) {
    children.push((await api('POST', `${me.id}/media`, { image_url, is_carousel_item: 'true' }, token, io.fetchFn)).id);
  }
  for (const id of children) await waitReady(id, token, io);
  const { id } = await api('POST', `${me.id}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption }, token, io.fetchFn);
  await waitReady(id, token, io);
  return id;
}

/**
 * 게시 요청은 딱 한 번만 보낸다. 답을 못 받으면 다시 보내지 않고 상태만 조회한다.
 * 결과: published(올라감), failed(분명히 안 올라감), uncertain(모름)
 */
export async function publishOnce(me, containerId, token, { fetchFn, sleep }) {
  try {
    const { id } = await api('POST', `${me.id}/media_publish`, { creation_id: containerId }, token, fetchFn);
    if (id) return { status: 'published', mediaId: id };
  } catch (error) {
    if (error.definite) {
      const now = await containerStatus(containerId, token, fetchFn).catch(() => null);
      if (now === 'PUBLISHED') return { status: 'published' };
      return now ? { status: 'failed', reason: error.message } : { status: 'uncertain', reason: error.message };
    }
  }
  for (let turn = 1; turn <= 5; turn += 1) {
    if (await containerStatus(containerId, token, fetchFn).catch(() => null) === 'PUBLISHED') return { status: 'published' };
    if (turn < 5) await sleep(60000);
  }
  return { status: 'uncertain', reason: '게시 요청의 답을 받지 못했어요.' };
}

const flat = (text) => (text ?? '').replace(/\s+/g, ' ').trim();

/** 올라간 글을 다시 읽어 글과 장수가 맞는지 본다. 문제를 글로 돌려준다. */
export async function checkPosted(mediaId, caption, token, { fetchFn, sleep }) {
  let post;
  for (let turn = 1; turn <= 3 && !post; turn += 1) {
    post = await api('GET', mediaId, { fields: 'caption,permalink,children{id}' }, token, fetchFn).catch(() => null);
    if (!post && turn < 3) await sleep(5000);
  }
  if (!post) return { problems: ['올라간 글을 다시 읽지 못했어요'] };
  const problems = [];
  if (!flat(post.caption)) problems.push('함께 올린 글이 비어 있어요');
  else if (flat(post.caption) !== flat(caption)) problems.push('함께 올린 글이 원래 글과 달라요');
  const count = post.children?.data?.length;
  if (count !== 6) problems.push(`이미지가 ${count ?? 0}장으로 보여요`);
  return { permalink: post.permalink, problems };
}
