import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { IMAGE_REPO } from './instagram.js';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** 공개 주소에서 받은 그림이 내 파일과 같은지 확인한다. */
export async function checkPublic(url, bytes, { fetchFn = fetch, sleep }) {
  for (let turn = 1; turn <= 5; turn += 1) {
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(20000) });
      if (res.ok && res.headers.get('content-type') === 'image/jpeg'
        && sha(Buffer.from(await res.arrayBuffer())) === sha(bytes)) return;
    } catch { /* 잠시 뒤 다시 본다 */ }
    if (turn < 5) await sleep(3000);
  }
  throw new Error('올린 이미지를 공개 주소에서 확인하지 못했어요.');
}

/** 저장소에 있는 카드 6장의 공개 주소. 커밋 번호를 넣어 나중에 내용이 바뀌지 않게 한다. */
export async function publicUrls(files, folder, commit, { fetchFn = fetch, sleep }) {
  const urls = files.map((_, i) => `https://raw.githubusercontent.com/${IMAGE_REPO}/${commit}/${folder}/${i + 1}.jpg`);
  await Promise.all(urls.map(async (url, i) => checkPublic(url, await readFile(files[i]), { fetchFn, sleep })));
  return urls;
}
