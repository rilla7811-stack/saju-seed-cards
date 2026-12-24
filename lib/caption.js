/** 자동으로 올린 글마다 들어가는 줄. 이 줄로 자동 게시 글을 알아본다. */
export const AUTO_LINE = '※ 이 글자 하나로 정해지지 않아요.';

const TAGS = ['사주', '사주공부', '사주용어', '사주씨앗'];

/** 안내 문구와 해시태그는 AI에게 맡기지 않고 늘 같은 것을 붙인다. */
export const fullCaption = (term, card) => `${card.caption.trim()}

나중에 다시 보고 싶다면 저장해 두세요 🔖

${AUTO_LINE} 다른 글자와 함께 보고, 재미로 참고해 주세요.

${[term.name, ...TAGS].map((t) => `#${t.replaceAll(' ', '')}`).join(' ')}`;
