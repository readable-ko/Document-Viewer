import type { CellInput } from '../engines/sheet/edit.ts';

// 입력칸 글자를 칸 값으로 바꾼다. 숫자로 읽히면 숫자, 아니면 글자로 넣는다.
export function parseCellText(text: string, current: CellInput): CellInput {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'empty' };
  const number = toNumber(trimmed);
  if (number === undefined || (current.kind === 'text' && staysText(trimmed, current.value))) {
    return { kind: 'text', value: withoutAddedEnd(text, inputText(current)) };
  }
  return { kind: 'number', value: number };
}

// 글자 칸에 숫자를 넣을 때 글자로 둘지 정한다. "협의"를 1500으로 바꾸면 숫자여야 합계에 들어간다.
// 이미 번호를 글자로 적은 칸, "001"이나 16자리 이상인 번호는 숫자로 바꾸면 모양이 달라져서 글자로 둔다.
function staysText(typed: string, current: string): boolean {
  return toNumber(current.trim()) !== undefined || /^0\d/.test(typed) || typed.replace(/\D/g, '').length > 15;
}

// 다 쓰고 누른 Enter 는 끝에 줄바꿈으로 남는다. "자재\n"은 SUMIFS 의 "자재"와 달라 합계에서 빠지므로 뗀다.
// 원래 줄바꿈으로 끝나던 글은 그대로 둔다
function withoutAddedEnd(text: string, current: string): string {
  return /[\r\n]$/.test(current) ? text : text.replace(/[\r\n]+$/, '');
}

// "1,500,000", "-3.5" 같은 글자 -> 숫자. 숫자가 아니면 undefined
function toNumber(text: string): number | undefined {
  const plain = text.replace(/,/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(plain)) return undefined;
  return Number(plain);
}

// 입력칸에 처음 넣어 둘 글자
export function inputText(input: CellInput): string {
  if (input.kind === 'empty') return '';
  return String(input.value);
}
