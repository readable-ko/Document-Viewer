// IronCalc 가 엑셀과 다르게 계산하거나 못 하는 수식을 같은 값이 나오는 수식으로 바꾼다.
import type { MarkedToken } from '@ironcalc/wasm';
import { encodeCol } from './grid.ts';

export type Area = { sheet: string | null; top: number; left: number; bottom: number; right: number }; // 1부터 센다
export type HostFunction = 'NUMBERSTRING' | 'TEXT';

export type RewriteEnv = {
  tokenize: (formula: string) => MarkedToken[];
  // SUBTOTAL 이 실제로 볼 영역들. 하나도 없으면 빈 칸 주소를 준다
  subtotalAreas: (area: Area, skipHiddenRows: boolean) => string[];
  // 엔진에 없는 함수를 앱이 대신 계산한다. 결과가 들어갈 칸의 주소를 준다
  hostCall: (name: HostFunction, value: string, option: string) => string;
  // 이 식을 엔진이 계산하지 못하면 수식 칸 전체를 저장된 값으로 둔다
  guard: (value: string) => void;
};

type Arg = { text: string; tokens: MarkedToken[] };
type Call = { name: string; start: number; end: number; args: Arg[] };
// 바꾼 수식. 그대로 둘 때는 undefined, 앱에서 계산하면 안 될 때는 'keep'
type Rule = (args: Arg[], env: RewriteEnv) => string | 'keep' | undefined;

const SUBTOTAL_FUNCTIONS = ['AVERAGE', 'COUNT', 'COUNTA', 'MAX', 'MIN', 'PRODUCT', 'STDEV.S', 'STDEV.P', 'SUM', 'VAR.S', 'VAR.P'];

// 표시 형식의 요일(aaa 는 월, aaaa 는 월요일). 엑셀 한국어판에서만 한글로 나온다
export const WEEKDAY = /(?<!a)a{3,4}(?!a)/i;

const RULES: Record<string, Rule> = {
  // IronCalc 는 필터로 숨긴 행을 모르고, 다른 식과 섞인 소계("=SUBTOTAL(…)+0")를 두 번 더한다
  SUBTOTAL: ([kind, ...ranges], env) => {
    const code = Number(kind?.text);
    const name = SUBTOTAL_FUNCTIONS[(code % 100) - 1];
    const areas = ranges.map(areaOf);
    if (!name || !areas.every((a) => a !== undefined)) return 'keep';
    return `${name}(${areas.flatMap((a) => env.subtotalAreas(a, code > 100)).join(',')})`;
  },
  SUMIF: ([range, criterion, target], env) => {
    const from = areaOf(range);
    const to = target && areaOf(target);
    // 더할 범위의 크기가 다르면 엑셀은 왼쪽 위 칸에서 조건 범위만큼 넓혀서 본다
    if (from && to && (height(from) !== height(to) || width(from) !== width(to))) {
      const fitted = { ...to, bottom: to.top + height(from) - 1, right: to.left + width(from) - 1 };
      return `SUMIF(${range.text},${criterion.text},${addressOf(fitted)})`;
    }
    const sum = target ?? range;
    return RULES.SUMIFS([sum, range, criterion], env);
  },
  COUNTIF: (args, env) => RULES.COUNTIFS(args, env),
  // IronCalc 는 "<>가" 조건에서 빈 칸을 빼놓는다. 전체에서 "가"인 것을 빼면 엑셀과 같다
  SUMIFS: ([sum, ...pairs]) =>
    withoutNotEqual(pairs, (rest) => (rest.length ? `SUMIFS(${[sum.text, ...rest].join(',')})` : `SUM(${sum.text})`)),
  COUNTIFS: (pairs) =>
    withoutNotEqual(pairs, (rest) =>
      rest.length ? `COUNTIFS(${rest.join(',')})` : `(ROWS(${pairs[0].text})*COLUMNS(${pairs[0].text}))`),
  AVERAGEIF: (args) => (args.some((a) => notEqualTo(a) !== undefined) ? 'keep' : undefined),
  AVERAGEIFS: (args) => (args.some((a) => notEqualTo(a) !== undefined) ? 'keep' : undefined),
  NUMBERSTRING: ([value, kind], env) => (value && kind ? env.hostCall('NUMBERSTRING', value.text, kind.text) : 'keep'),
  TEXT: ([value, format], env) => {
    const code = format && stringOf(format);
    if (code === undefined) return undefined;
    // G/표준 은 한글판 엑셀이 쓰는 일반 형식의 이름이다
    const escaped = escapeLetters(code.replace('G/표준', 'General'));
    if (/\[DBNum/i.test(code) || WEEKDAY.test(code)) return env.hostCall('TEXT', value.text, escaped);
    return escaped === code ? undefined : `TEXT(${value.text},${quote(escaped)})`;
  },
};

// 오류를 다른 값으로 바꾸는 함수. 엔진이 못 하는 계산까지 감춰서 틀린 값이 조용히 나온다
const ERROR_HANDLERS = new Set(['IFERROR', 'IFNA', 'ISERROR', 'ISERR', 'ISNA', 'ERROR.TYPE']);

// 범위를 통째로 받는 함수. 값은 범위를 받지 않는 인자의 자리(0부터)다
const RANGE_FUNCTIONS = new Map<string, (arg: number) => boolean>([
  ...[
    'SUM', 'AVERAGE', 'AVERAGEA', 'COUNT', 'COUNTA', 'COUNTBLANK', 'MAX', 'MAXA', 'MIN', 'MINA', 'PRODUCT', 'SUMSQ',
    'STDEV', 'STDEV.S', 'STDEV.P', 'STDEVP', 'STDEVA', 'STDEVPA', 'VAR', 'VAR.S', 'VAR.P', 'VARP', 'VARA', 'VARPA',
    'MEDIAN', 'MODE', 'MODE.SNGL', 'GEOMEAN', 'HARMEAN', 'AVEDEV', 'DEVSQ', 'CORREL', 'SLOPE', 'INTERCEPT',
    'AND', 'OR', 'XOR', 'CONCAT', 'TEXTJOIN', 'ROWS', 'COLUMNS', 'NPV', 'IRR', 'SUBTOTAL', 'SUMPRODUCT',
  ].map((name): [string, () => boolean] => [name, () => false]),
  ...['LARGE', 'SMALL', 'PERCENTILE', 'PERCENTILE.INC', 'QUARTILE', 'QUARTILE.INC', 'INDEX'].map(
    (name): [string, (arg: number) => boolean] => [name, (arg) => arg > 0]),
  ...['VLOOKUP', 'HLOOKUP', 'LOOKUP', 'XLOOKUP', 'MATCH', 'XMATCH', 'RANK', 'RANK.EQ', 'RANK.AVG'].map(
    (name): [string, (arg: number) => boolean] => [name, (arg) => arg === 0]),
  ...['SUMIF', 'COUNTIF', 'COUNTIFS', 'AVERAGEIF'].map((name): [string, (arg: number) => boolean] => [name, (arg) => arg % 2 === 1]),
  ...['SUMIFS', 'AVERAGEIFS', 'MAXIFS', 'MINIFS'].map(
    (name): [string, (arg: number) => boolean] => [name, (arg) => arg > 0 && arg % 2 === 0]),
]);

// 여러 칸을 한 칸처럼 쓰는 수식(=ROUND(A1:A3,0) 등)은 엑셀과 IronCalc 의 규칙이 다르다.
// 범위를 받는 함수에 바로 넘기거나 SUMPRODUCT 안에서 연산자로만 쓸 때만 true
export function usesRangesPlainly(tokens: MarkedToken[], isRangeName: (name: string) => boolean): boolean {
  const stack: { name: string | undefined; arg: number }[] = [];
  const isEdge = (t: MarkedToken | undefined) => t?.token === 'LeftParenthesis' || t?.token === 'RightParenthesis' || t?.token === 'Comma';
  for (let i = 0; i < tokens.length; i++) {
    const { token } = tokens[i];
    const top = stack.at(-1);
    if (token === 'Colon') return false;
    if (token === 'LeftParenthesis') stack.push({ name: i > 0 ? identOf(tokens[i - 1]) : undefined, arg: 0 });
    else if (token === 'RightParenthesis') stack.pop();
    else if (token === 'Comma' && top) top.arg++;
    const area = areaOfToken(tokens[i]);
    const ident = identOf(tokens[i]);
    const isRange = area ? height(area) * width(area) > 1 : ident !== undefined && !isFunctionName(tokens, i) && isRangeName(ident);
    let last = i;
    if (token === 'LeftBrace') {
      last = tokens.findIndex((t, j) => j > i && t.token === 'RightBrace');
      if (last < 0) return false;
    } else if (!isRange) continue;
    const call = stack.findLast((s) => s.name !== undefined);
    const isDirect = call === top && isEdge(tokens[i - 1]) && isEdge(tokens[last + 1]);
    const isScalarArg = call?.name === undefined ? undefined : RANGE_FUNCTIONS.get(call.name);
    if (call?.name !== 'SUMPRODUCT' && !(isDirect && call && isScalarArg && !isScalarArg(call.arg))) return false;
    i = last;
  }
  return true;
}

// 앱에서 계산하면 안 되는 수식이면 undefined
export function rewriteFormula(formula: string, env: RewriteEnv): string | undefined {
  let source = formula;
  // 바꿀 때마다 자리가 달라지므로 다시 읽는다. 안쪽 함수부터 바꾼다
  for (let step = 0; step < 100; step++) {
    const hit = findRewrite(source, env);
    if (hit === 'keep') return undefined;
    if (!hit) {
      for (const call of callsIn(source, env.tokenize(source))) {
        if (ERROR_HANDLERS.has(call.name) && call.args[0]) env.guard(call.args[0].text);
      }
      return source;
    }
    source = source.slice(0, hit.start) + hit.text + source.slice(hit.end);
  }
  return undefined;
}

function findRewrite(source: string, env: RewriteEnv): { start: number; end: number; text: string } | 'keep' | undefined {
  for (const call of callsIn(source, env.tokenize(source)).sort((a, b) => b.start - a.start)) {
    const text = RULES[call.name]?.(call.args, env);
    if (text === 'keep') return 'keep';
    if (text !== undefined) return { start: call.start, end: call.end, text };
  }
  return undefined;
}

export const isFunctionName = (tokens: MarkedToken[], i: number) => tokens[i + 1]?.token === 'LeftParenthesis';

export function identOf({ token }: MarkedToken): string | undefined {
  return typeof token === 'object' && 'Ident' in token ? token.Ident.toUpperCase() : undefined;
}

function callsIn(source: string, tokens: MarkedToken[]): Call[] {
  const calls: Call[] = [];
  type Open = { call?: Call; from: number; since: number }; // 지금 인자의 시작 글자와 시작 토큰
  const stack: Open[] = [];
  const closeArg = (open: Open, i: number) => {
    const text = source.slice(open.from, tokens[i].start).trim();
    if (open.call && (text !== '' || open.call.args.length > 0)) open.call.args.push({ text, tokens: tokens.slice(open.since, i) });
    open.from = tokens[i].end;
    open.since = i + 1;
  };
  tokens.forEach((t, i) => {
    const top = stack.at(-1);
    if (t.token === 'LeftParenthesis' || t.token === 'LeftBrace') {
      const name = i > 0 && t.token === 'LeftParenthesis' ? identOf(tokens[i - 1]) : undefined;
      const call = name ? { name, start: tokens[i - 1].start, end: 0, args: [] } : undefined;
      stack.push({ call, from: t.end, since: i + 1 });
    } else if (t.token === 'Comma' && top) {
      closeArg(top, i);
    } else if ((t.token === 'RightParenthesis' || t.token === 'RightBrace') && top) {
      closeArg(top, i);
      stack.pop();
      if (top.call) calls.push({ ...top.call, end: t.end });
    }
  });
  return calls;
}

// 범위와 조건의 짝에서 "<>가" 하나를 없앤다. 남은 것은 다음 차례에 다시 바꾼다
function withoutNotEqual(pairs: Arg[], build: (rest: string[]) => string): string | undefined {
  const at = pairs.findIndex((a, i) => i % 2 === 1 && notEqualTo(a) !== undefined);
  if (at < 0) return undefined;
  const texts = pairs.map((a) => a.text);
  const others = texts.filter((_, i) => i !== at && i !== at - 1);
  const equal = notEqualTo(pairs[at]) ?? '""';
  return `(${build(others)}-${build(texts.map((t, i) => (i === at ? equal : t)))})`;
}

// "<>가" 는 "가", "<>"&A1 은 ""&A1 을 준다. "<>" 만 있으면(빈 칸이 아닌 것) IronCalc 가 맞게 센다
function notEqualTo({ text, tokens }: Arg): string | undefined {
  const first = tokens[0]?.token;
  if (typeof first !== 'object' || !('String' in first) || !first.String.startsWith('<>') || text === '"<>"') return undefined;
  return text.replace('"<>', '"');
}

function stringOf({ tokens }: Arg): string | undefined {
  const token = tokens.length === 1 ? tokens[0].token : undefined;
  return typeof token === 'object' && 'String' in token ? token.String : undefined;
}

export function areaOfToken({ token }: MarkedToken): Area | undefined {
  if (typeof token !== 'object') return undefined;
  if ('Reference' in token) {
    const { sheet, row, column } = token.Reference;
    return { sheet: sheet ?? null, top: row, left: column, bottom: row, right: column };
  }
  if ('Range' in token) {
    const { sheet, left, right } = token.Range;
    return { sheet: sheet ?? null, top: left.row, left: left.column, bottom: right.row, right: right.column };
  }
  return undefined;
}

const areaOf = (arg: Arg | undefined) => (arg?.tokens.length === 1 ? areaOfToken(arg.tokens[0]) : undefined);
const height = (a: Area) => a.bottom - a.top + 1;
const width = (a: Area) => a.right - a.left + 1;

export function addressOf(a: Area): string {
  const sheet = a.sheet === null ? '' : `'${a.sheet.replace(/'/g, "''")}'!`;
  const start = `${encodeCol(a.left - 1)}${a.top}`;
  const end = `${encodeCol(a.right - 1)}${a.bottom}`;
  return sheet + (start === end ? start : `${start}:${end}`);
}

const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;

// 표시 형식에서 따옴표 없이 쓴 "원", "₩" 앞에 \ 를 붙인다. 엑셀은 그대로 받지만 IronCalc 는 오류를 낸다
function escapeLetters(code: string): string {
  return code
    .split(/("[^"]*"|\\.|\[[^\]]*\])/)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/[^\x00-\x7F]/gu, '\\$&')))
    .join('');
}
