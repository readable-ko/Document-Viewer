// 문단 고치기 엔진(한글, 워드)이 같이 쓰는 조각들.

// 고르려고 누른 문단. 글자 전체를 주거나 고칠 수 없는 이유를 준다
export type ParaForEdit =
  | { editable: true; text: string }
  | { editable: false; reason: 'object' | 'read-only' };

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
