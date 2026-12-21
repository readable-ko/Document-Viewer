import type { CellInput } from '../engines/sheet/edit.ts';

// 입력칸 글자를 칸 값으로 바꾼다. 원래 숫자 칸이면 숫자만 받는다.
// 원래 글자 칸은 "001" 같은 번호가 1이 되지 않게 글자로 둔다. 빈 칸은 숫자처럼 보이면 숫자로 넣는다.
export function parseCellText(text: string, current: CellInput): { ok: true; input: CellInput } | { ok: false; message: string } {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, input: { kind: 'empty' } };
  if (current.kind === 'text') return { ok: true, input: { kind: 'text', value: text } };
  const number = toNumber(trimmed);
  if (number !== undefined) return { ok: true, input: { kind: 'number', value: number } };
  if (current.kind === 'number') return { ok: false, message: '숫자만 넣어 주세요' };
  return { ok: true, input: { kind: 'text', value: text } };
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

// 고친 사본 이름. "견적서.xlsx" -> "견적서_수정.xlsx"
export function copyName(name: string): string {
  const base = name.replace(/\.xlsx$/i, '');
  return `${base.endsWith('_수정') ? base : `${base}_수정`}.xlsx`;
}
