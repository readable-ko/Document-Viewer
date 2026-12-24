// 문단 고치기 엔진(한글, 워드)이 같이 쓰는 조각들.

// 고르려고 누른 문단. 글자 전체를 주거나 고칠 수 없는 이유를 준다
export type ParaForEdit =
  | { editable: true; text: string }
  | { editable: false; reason: 'object' | 'read-only' };

// 문서 전체를 뽑을 때의 문단 하나. cell 은 표 안의 문단에만 있다.
// row 는 문서 전체에서 센 표 줄 번호라서, row 가 같으면 같은 줄이고 col 까지 같으면 같은 칸이다
export type ListedPara<Ref> = { at: Ref; text: string; editable: boolean; cell?: { row: number; col: number } };

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

// 앞뒤 같은 부분을 뺀 가운데. 이모지 같은 서로게이트 쌍은 가르지 않는다
export function middleChange(before: string, after: string): { offset: number; count: number; text: string } {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  if (head > 0 && isHighSurrogate(before.charCodeAt(head - 1))) head--;
  let tail = 0;
  while (
    tail < before.length - head && tail < after.length - head
    && before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) tail++;
  if (tail > 0 && isLowSurrogate(before.charCodeAt(before.length - tail))) tail--;
  return { offset: head, count: before.length - head - tail, text: after.slice(head, after.length - tail) };
}
