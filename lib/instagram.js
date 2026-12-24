import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export const ACCOUNT = 'saju_seed';
export const IMAGE_REPO = 'rilla7811-stack/saju-seed-cards';
const HOST = 'https://graph.facebook.com';
const VERSION = 'v27.0';

export function readToken(file) {
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const token = (parseEnv(text.replace(/^\uFEFF/, '')).IG_TOKEN ?? '').trim();
  if (!token) throw new Error('.env 파일의 IG_TOKEN= 뒤가 비어 있어요. 토큰을 붙여 넣고 저장해 주세요.');
  return token;
}

/** definite가 true면 인스타가 분명히 거절한 것이고, false면 처리됐는지 알 수 없는 것이다. */
export class IgError extends Error {
  constructor(message, { definite = false, code } = {}) {
    super(message);
    this.definite = definite;
    this.code = code;
  }
}

// 토큰은 주소에 넣지 않고 머리글로 보내며, 오류 글에 섞여 나오면 가린다.
export async function api(method, pathname, params, token, fetchFn = fetch) {
  const form = new URLSearchParams(params);
  const url = `${HOST}/${VERSION}/${pathname}${method === 'GET' && form.size ? `?${form}` : ''}`;
  let res, body;
  try {
    res = await fetchFn(url, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(method === 'POST' && { body: form }),
      signal: AbortSignal.timeout(60000),
    });
    body = await res.json();
  } catch {
    throw new IgError('인스타 서버와 연결하지 못했어요. 인터넷을 확인하고 다시 해 주세요.');
  }
  if (!res.ok || body.error) {
    const code = body.error?.code;
    const definite = res.status >= 400 && res.status < 500;
    if (code === 190) throw new IgError('토큰을 더 이상 쓸 수 없어요. 토큰을 새로 만들어 .env에 넣어 주세요.', { definite, code });
    const why = String(body.error?.message ?? `응답 ${res.status}`).replaceAll(token, '(토큰)');
    throw new IgError(`인스타가 요청을 거절했어요: ${why}`, { definite, code });
  }
  return body;
}

// 읽기만 한다. 게시하지 않는다.
// 통합 로그인 토큰에서 /me는 인스타가 아니라 시스템 사용자라서, 연결된 인스타 계정 목록에서 찾는다.
export async function checkConnection(token, fetchFn = fetch) {
  const body = await api('GET', 'me/assigned_instagram_accounts', { fields: 'id,username' }, token, fetchFn);
  const accounts = Array.isArray(body.data) ? body.data : [];
  const me = accounts.find((a) => a.username === ACCOUNT);
  if (!me) {
    const names = accounts.map((a) => a.username).filter(Boolean).join(', ') || '없음';
    throw new Error(`이 토큰에는 ${ACCOUNT} 계정이 없어요. 연결된 계정: ${names}`);
  }
  if (!me.id) throw new Error('인스타가 계정 번호를 알려 주지 않았어요.');
  await api('GET', `${me.id}/content_publishing_limit`, {}, token, fetchFn);
  return { id: String(me.id), username: me.username };
}

/** 계정에 올라간 최근 글. 읽기만 한다. */
export async function recentPosts(me, token, fetchFn = fetch) {
  const body = await api('GET', `${me.id}/media`, { fields: 'id,caption,timestamp', limit: '50' }, token, fetchFn);
  return body.data ?? [];
}

export const containerStatus = async (id, token, fetchFn = fetch) =>
  (await api('GET', id, { fields: 'status_code' }, token, fetchFn)).status_code;

/** PC를 막 켜서 인터넷이 아직 없을 때를 위해 5분까지 기다린다. 분명히 거절당하면 바로 멈춘다. */
export async function connectPatiently(token, { fetchFn = fetch, sleep }) {
  for (let turn = 1; ; turn += 1) {
    try { return await checkConnection(token, fetchFn); } catch (e) {
      if (!(e instanceof IgError) || e.definite || turn >= 11) throw e;
      await sleep(30000);
    }
  }
}
