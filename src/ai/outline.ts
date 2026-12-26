// 문서를 AI 에게 보낼 짧은 글(개요)로 바꾼다. 글마다 자리 이름을 붙여서, AI 는 바꿀 자리와 새 글자만 답하면 된다.
//   "자리:글자" 는 고칠 수 있는 곳, "자리=글자" 는 수식이나 그림이 들어 고칠 수 없는 곳이다.
//   "자리=글자 {=수식}" 은 수식 안의 숫자만 고칠 수 있는 엑셀 칸이다.

export type Outline<Edit> = {
  layout: string; // 자리 이름을 읽는 법. AI 에게 문서와 함께 보낸다
  text: string;
  // AI 가 답한 자리를 원본에서 다시 찾는다. 사람이 그 자리를 눌렀을 때와 같은 함수로 읽는다
  find: (id: string) => Promise<Spot<Edit>>;
  // 바꾼 자리(like)와 이름도 값도 같은데 바꾸지 않은 자리. 견적서의 "제관공"처럼 되풀이되는 줄을 AI 가 하나씩 빠뜨린다
  similar: (changed: string[]) => Similar[];
  // 이름이 같은 자리를 여럿 바꾸면서 남겨 둔, 값이 다른 자리. "케이블 단가를 전부"라고 했는데 규격이 다른 한 줄을 빠뜨린 것일 수 있다
  // 하나만 바꿨을 때는 "4SQ 케이블만"처럼 그 줄만 말한 것이라 찾지 않는다
  sameName: (changed: string[]) => string[];
};
export type Similar = { id: string; like: string };

export type Spot<Edit> =
  // id 는 정식 이름이다. 합친 칸은 어느 칸으로 말해도 왼쪽 위 칸이 된다
  // place 는 사용자가 알아볼 자리("을지 E10"), label 은 그 줄의 이름("제관공")이다. 없으면 빈 글자다. shown 은 문서에 보이는 모양("241,000")이다
  | { editable: true; id: string; place: string; label: string; before: string; shown: string; change: (text: string) => Change<Edit> }
  | { editable: false; reason: string };
// 고친 뒤 글자와, 고치기 엔진에 넘길 값. 넣으면 안 되는 글자면 problem 이다. warning 은 넣을 수는 있지만 알려야 할 것이다
export type Change<Edit> = { after: string; shown: string; warning?: string; edit: Edit } | { problem: string };

export const NO_SUCH_SPOT = { editable: false, reason: '문서에 없는 자리예요' } as const;
export const LOCKED = '보낸 곳에서 고치지 못하게 잠근 문서예요';

// 한 줄에 한 문단(엑셀은 한 줄)이라 글자 안의 줄바꿈은 기호로 적는다
const BREAK = '⏎';
export const toLine = (text: string) => text.replace(/\r\n?|\n/g, BREAK);
// AI 가 답한 글자를 되돌린다. 원래 글에 ⏎ 가 글자로 들어 있으면 그대로 둔다
export const fromLine = (text: string, before: string) => (before.includes(BREAK) ? text : text.replaceAll(BREAK, '\n'));

// 이보다 길면 보내지 않는다. 한글은 한 글자가 한 토큰 안팎이고, 10만 토큰부터 값이 오르는 모델이 있다
const MAX_CHARS = 80_000;
export function withinLimit(text: string): string {
  if (text.length > MAX_CHARS) throw new Error('문서가 너무 길어서 AI에게 맡길 수 없어요');
  return text;
}
