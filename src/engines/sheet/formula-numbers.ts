// 수식 글을 조각으로 나눠, 안에 적힌 숫자를 바꾸거나 다른 칸의 주소로 옮긴다. 계산기(WASM) 없이 돈다.
import { decodeCell, encodeCol } from './grid.ts';

type Token = { text: string; number: boolean; space: boolean };

// 문자열, '시트 이름', [ ] 안은 통째로 한 조각이다. 1월!A1 이나 #DIV/0! 처럼 글자가 이어지면 숫자가 아니라 이름이다
const TOKEN =
  /"(?:[^"]|"")*"|'(?:[^']|'')*'|\[[^\]]*\]|(?<number>(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?)(?![\w.$!\\?\u0080-\uFFFF])|[\w.$!\\?\u0080-\uFFFF]+|(?<space>\s+)|[^]/gi;
const lex = (formula: string): Token[] =>
  [...formula.matchAll(TOKEN)].map((m) => ({ text: m[0], number: m.groups?.number !== undefined, space: m.groups?.space !== undefined }));

// 띄어쓰기와 맨 앞의 = 를 뺀 조각
function meaningful(tokens: Token[]): Token[] {
  const solid = tokens.filter((t) => !t.space);
  return solid[0]?.text === '=' ? solid.slice(1) : solid;
}

// 세율이나 단가처럼 계산에 쓰는 숫자인지. 함수의 인자(ROUND 의 자릿수)와 줄 번호를 매기는 A2+1, 1-G14 의 1 은 아니다
function isAdjustable(tokens: Token[], i: number): boolean {
  if (!tokens[i].number) return false;
  const percent = tokens[i + 1]?.text === '%';
  const next = tokens[i + (percent ? 2 : 1)]?.text ?? '';
  let p = i - 1;
  while (/^[+-]$/.test(tokens[p]?.text ?? '') && /^[-+*/^&(,;{=<>]?$/.test(tokens[p - 1]?.text ?? '')) p--; // 음수 부호
  const prev = tokens[p]?.text ?? '';
  if (prev === ':' || next === ':') return false; // 3:5 는 줄 범위다
  if (/^[*/^]$/.test(prev) || /^[*/^]$/.test(next)) return true;
  const value = Number(tokens[i].text);
  return (/^[+-]$/.test(prev) || /^[+-]$/.test(next)) && (percent || !Number.isInteger(value) || value >= 100);
}

export function hasAdjustableNumber(formula: string): boolean {
  const tokens = meaningful(lex(formula));
  return tokens.some((_, i) => isAdjustable(tokens, i));
}

// 엑셀이 새 함수 앞에 파일에서만 붙이는 글자. 사람에게는 보이지 않는다
export const HIDDEN_PREFIX = /_xl(?:fn|ws|pm)\./gi;
const sameToken = (a: string, b: string) => {
  const plain = (text: string) => (text.startsWith('"') ? text : text.replace(HIDDEN_PREFIX, '').toUpperCase());
  return plain(a) === plain(b);
};

// original 에서 고칠 수 있는 숫자만 proposed 의 것으로 바꾼다. 다른 것이 하나라도 다르면 undefined.
// proposed 는 AI 가 쓴 글이라 숫자만 꺼내 쓰고 나머지는 파일에 넣지 않는다
export function replaceNumbers(original: string, proposed: string): string | undefined {
  const tokens = lex(original);
  const from = meaningful(tokens);
  const to = meaningful(lex(proposed));
  if (from.length !== to.length) return undefined;
  const swaps = new Map<Token, string>();
  for (const [i, token] of from.entries()) {
    const { text } = to[i];
    if (sameToken(token.text, text)) continue;
    if (!isAdjustable(from, i) || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text) || !Number.isFinite(Number(text))) return undefined;
    swaps.set(token, text);
  }
  return tokens.map((t) => swaps.get(t) ?? t.text).join('');
}

const MAX_ROWS = 1048576;
const MAX_COLS = 16384;
// 열과 줄. 하나만 있으면 A:A, 3:5 같은 범위의 한쪽이다
const REFERENCE = /^(?:(\$?)([A-Z]{1,3}))?(?:(\$?)([1-9]\d*))?$/i;
const columnOf = (letters: string) => decodeCell(`${letters}1`).c;
// 엑셀은 시트 끝을 넘어간 주소를 처음부터 다시 센다
const wrap = (n: number, size: number) => ((n % size) + size) % size;

// 채운 수식의 첫 칸 글을 rows 줄 아래, cols 칸 오른쪽의 글로 옮긴다.
// SheetJS 와 ExcelJS 가 풀어 주는 글은 파일에 쓸 수 없다. 문자열 "A4" 를 "A5" 로 바꾸고 3:5 는 옮기지 않는다.
// 시트 이름이 든 것은 엑셀이 만들지도 열지도 않아서 옮긴 답을 확인할 수 없다. 그래서 undefined 다
export function shiftFormula(formula: string, rows: number, cols: number): string | undefined {
  const tokens = lex(formula);
  if (tokens.some(({ text }) => text.startsWith("'") || /^[^"].*!./.test(text))) return undefined;
  return tokens.map(({ text }, i) => {
    const m = REFERENCE.exec(text);
    if (!m || tokens[i + 1]?.text === '(') return text;
    const [, fixedCol = '', col = '', fixedRow = '', row = ''] = m;
    const inRange = tokens[i - 1]?.text === ':' || tokens[i + 1]?.text === ':';
    if (!(col && row) && !inRange) return text;
    // XFE1 처럼 시트에 없는 자리는 주소가 아니라 이름이다
    if ((col && columnOf(col) >= MAX_COLS) || Number(row) > MAX_ROWS) return text;
    const newCol = !col || fixedCol ? col : encodeCol(wrap(columnOf(col) + cols, MAX_COLS));
    const newRow = !row || fixedRow ? row : wrap(Number(row) - 1 + rows, MAX_ROWS) + 1;
    return `${fixedCol}${newCol}${fixedRow}${newRow}`;
  }).join('');
}

// names(소문자 시트 이름) 가운데 하나라도 수식에 나오는지. INDIRECT("원가!A1") 처럼 문자열에 적힌 것도 센다
export function mentionsSheet(formula: string, names: string[]): boolean {
  return lex(formula.toLowerCase()).some(({ text }) => {
    if (text.startsWith('"')) return names.some((name) => text.includes(name));
    const written = text.startsWith("'") ? text.slice(1, -1).replaceAll("''", "'").split(':') : [text.split('!')[0]];
    return written.some((name) => names.includes(name));
  });
}
