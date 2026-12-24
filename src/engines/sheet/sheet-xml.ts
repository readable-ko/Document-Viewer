// 시트 XML(xl/worksheets/sheetN.xml)을 문자열 그대로 다룬다.
// 고친 행만 다시 쓰고 나머지 글자는 한 글자도 바꾸지 않는다. 엑셀이 모르는 내용을 잃지 않으려는 것이다.
import { attr, escapeXml, stripInvalidXmlChars, unescapeXml } from '../ooxml.ts';
import { replaceNumbers, shiftFormula } from './formula-numbers.ts';
import { decodeCell, encodeCol } from './grid.ts';

// 칸에 들어갈 값. 수식 결과의 타입(t 속성)도 이것으로 정한다
export type XmlValue =
  | { kind: 'number'; value: number }
  | { kind: 'text'; value: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'error'; value: string };

type CellPart = { kind: 'cell'; col: number; raw: string };
type RowPart = CellPart | { kind: 'other'; raw: string };
type Row = { kind: 'row'; r: number; raw: string; open: string; parts: RowPart[]; dirty: boolean };
type SheetPart = Row | { kind: 'other'; raw: string };

export type SheetXml = {
  head: string; // <sheetData> 여는 태그까지
  parts: SheetPart[];
  tail: string; // </sheetData> 부터
  dirty: boolean;
};

// 칸 하나를 읽은 결과. formula 는 <f> 가 있는지다(공유 수식의 딸린 칸 포함).
// shared 는 공유 문자열(sharedStrings.xml) 번호다. 글자로 바꾸는 일은 부르는 쪽이 한다
export type CellRead = { formula: boolean; style: number; value: XmlValue | { kind: 'shared'; index: number } | null };

const ROW_RE = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
const CELL_RE = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

function removeAttrs(attrs: string, names: string[]): string {
  return names.reduce((s, n) => s.replace(new RegExp(`\\s${n}=(?:"[^"]*"|'[^']*')`), ''), attrs);
}

export function parseSheet(xml: string): SheetXml {
  const open = /<sheetData\b[^>]*?(\/?)>/.exec(xml);
  if (!open) throw new Error('시트 내용(sheetData)을 찾지 못했어요');
  const headEnd = open.index + open[0].length;
  if (open[1] === '/') {
    // 빈 시트. 행을 넣게 되면 여는 태그와 닫는 태그로 나눈다
    return { head: xml.slice(0, open.index) + '<sheetData>', parts: [], tail: '</sheetData>' + xml.slice(headEnd), dirty: false };
  }
  const close = xml.indexOf('</sheetData>', headEnd);
  if (close < 0) throw new Error('시트 내용(sheetData)이 닫히지 않았어요');
  const inner = xml.slice(headEnd, close);
  const parts: SheetPart[] = [];
  let last = 0;
  for (const m of inner.matchAll(ROW_RE)) {
    if (m.index > last) parts.push({ kind: 'other', raw: inner.slice(last, m.index) });
    parts.push(parseRow(m[0], m[1], m[2] ?? ''));
    last = m.index + m[0].length;
  }
  if (last < inner.length) parts.push({ kind: 'other', raw: inner.slice(last) });
  return { head: xml.slice(0, headEnd), parts, tail: xml.slice(close), dirty: false };
}

function parseRow(raw: string, attrs: string, inner: string): Row {
  const r = Number(attr(attrs, 'r'));
  if (!Number.isInteger(r) || r < 1) throw new Error('행 번호가 없는 시트는 고칠 수 없어요');
  const parts: RowPart[] = [];
  let last = 0;
  for (const m of inner.matchAll(CELL_RE)) {
    if (m.index > last) parts.push({ kind: 'other', raw: inner.slice(last, m.index) });
    const ref = attr(m[1], 'r');
    if (!ref) throw new Error('칸 주소가 없는 시트는 고칠 수 없어요');
    parts.push({ kind: 'cell', col: decodeCell(ref).c, raw: m[0] });
    last = m.index + m[0].length;
  }
  if (last < inner.length) parts.push({ kind: 'other', raw: inner.slice(last) });
  return { kind: 'row', r, raw, open: `<row${attrs}>`, parts, dirty: false };
}

export function serializeSheet(sheet: SheetXml): string {
  const body = sheet.parts.map((p) => {
    if (p.kind === 'other' || !p.dirty) return p.raw;
    return `${p.open}${p.parts.map((c) => c.raw).join('')}</row>`;
  });
  return sheet.head + body.join('') + sheet.tail;
}

const rows = (sheet: SheetXml) => sheet.parts.filter((p): p is Row => p.kind === 'row');

// 값이나 수식이 든 칸을 줄 순서로 준다. 서식만 있는 빈 칸은 뺀다. row 는 1부터 센 줄 번호다
export function filledCells(sheet: SheetXml): { row: number; hidden: boolean; cells: { col: number; read: CellRead }[] }[] {
  return rows(sheet).map((row) => ({
    row: row.r,
    hidden: isOn(attr(row.open, 'hidden')),
    cells: row.parts.flatMap((p) => {
      const read = p.kind === 'cell' ? decodeCellXml(p.raw) : null;
      return p.kind === 'cell' && read && (read.formula || read.value) ? [{ col: p.col, read }] : [];
    }),
  }));
}

// 숨긴 열 번호(0부터). max 는 16384 까지 갈 수 있어서 범위로 준다
export function hiddenColumns(sheet: SheetXml): { from: number; to: number }[] {
  return [...sheet.head.matchAll(/<col\b[^>]*?\/?>/g)]
    .filter((m) => isOn(attr(m[0], 'hidden')))
    .map((m) => ({ from: Number(attr(m[0], 'min')) - 1, to: Number(attr(m[0], 'max')) - 1 }));
}

// 합친 칸의 범위("A1:C2")
export const mergedRanges = (sheet: SheetXml): string[] =>
  [...sheet.tail.matchAll(/<mergeCell\b[^>]*>/g)].flatMap((m) => attr(m[0], 'ref') ?? []);

const isOn = (flag: string | undefined) => flag === '1' || flag === 'true';

function findCell(sheet: SheetXml, ref: string): { row: Row; cell: CellPart } | undefined {
  const { r, c } = decodeCell(ref);
  const row = rows(sheet).find((x) => x.r === r + 1);
  const cell = row?.parts.find((p): p is CellPart => p.kind === 'cell' && p.col === c);
  return row && cell ? { row, cell } : undefined;
}

export function readCell(sheet: SheetXml, ref: string): CellRead {
  const found = findCell(sheet, ref);
  return found ? decodeCellXml(found.cell.raw) : { formula: false, style: 0, value: null };
}

// 수식 칸마다 파일에 저장된 결과(<v>). 키는 "F12" 같은 칸 주소다.
// ExcelJS 는 결과가 0 인 수식을 값 없음으로 읽어서, 저장된 결과는 XML 에서 직접 읽는다
export function formulaResults(sheet: SheetXml): Map<string, XmlValue | null> {
  const out = new Map<string, XmlValue | null>();
  for (const row of rows(sheet)) {
    for (const p of row.parts) {
      if (p.kind !== 'cell' || !/<f\b/.test(p.raw)) continue;
      const { value } = decodeCellXml(p.raw);
      out.set(`${encodeCol(p.col)}${row.r}`, value?.kind === 'shared' ? null : value);
    }
  }
  return out;
}

const FORMULA_RE = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/;

// 칸마다의 수식 글. 아래로 채운 수식(공유 수식)은 첫 칸에만 글이 있어서 나머지 칸의 글을 만들어 준다. group 은 그 묶음의 번호다.
// 배열 수식과 데이터 표는 칸 하나만 고칠 수 없어서 뺀다
export function formulaTexts(sheet: SheetXml): Map<string, { text: string; group?: string }> {
  const out = new Map<string, { text: string; group?: string }>();
  const heads = new Map<string, { row: number; col: number; text: string }>();
  for (const row of rows(sheet)) {
    for (const p of row.parts) {
      const f = p.kind === 'cell' ? FORMULA_RE.exec(p.raw) : null;
      if (p.kind !== 'cell' || !f) continue;
      const type = attr(f[1], 't') ?? 'normal';
      const text = unescapeXml(f[2] ?? '');
      const address = `${encodeCol(p.col)}${row.r}`;
      if (type === 'normal' && text) out.set(address, { text });
      if (type !== 'shared') continue;
      const group = attr(f[1], 'si') ?? '';
      if (text) heads.set(group, { row: row.r, col: p.col, text });
      const head = heads.get(group);
      const own = head && shiftFormula(head.text, row.r - head.row, p.col - head.col);
      if (own) out.set(address, { text: own, group });
    }
  }
  return out;
}

// 조건이 걸린 자동 필터의 범위("A1:D7"). 필터 단추만 있고 조건이 없으면 undefined
export function activeFilterRef(sheet: SheetXml): string | undefined {
  const filter = /<autoFilter\b([^>]*[^/])>\s*<filterColumn\b/.exec(sheet.tail);
  return filter ? attr(filter[1], 'ref') : undefined;
}

function decodeCellXml(raw: string): CellRead {
  const m = /^<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)$/.exec(raw);
  const attrs = m?.[1] ?? '';
  const body = m?.[2] ?? '';
  const style = Number(attr(attrs, 's') ?? 0);
  const formula = /<f\b/.test(body);
  const t = attr(attrs, 't') ?? 'n';
  const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
  let value: CellRead['value'] = null;
  if (t === 'inlineStr') {
    value = { kind: 'text', value: textOf(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '') };
  } else if (v !== undefined) {
    const text = unescapeXml(v);
    if (t === 'n') value = { kind: 'number', value: Number(text) };
    else if (t === 'b') value = { kind: 'bool', value: text === '1' };
    else if (t === 'e') value = { kind: 'error', value: text };
    else if (t === 's') value = { kind: 'shared', index: Number(text) };
    else value = { kind: 'text', value: text }; // str, d
  }
  return { formula, style, value };
}

// <si> 나 <is> 안의 글자. 읽는 법 표시(<rPh>)는 뺀다
export function textOf(inner: string): string {
  const plain = inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  return [...plain.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => unescapeXml(m[1] ?? '')).join('');
}

// 새로 만드는 칸의 서식. 엑셀처럼 행 서식이 있으면 행을, 없으면 열 서식을 따른다
function inheritedStyle(sheet: SheetXml, row: Row | undefined, col: number): number {
  if (row && attr(row.open, 'customFormat') === '1') return Number(attr(row.open, 's') ?? 0);
  for (const m of sheet.head.matchAll(/<col\b[^>]*?\/?>/g)) {
    const min = Number(attr(m[0], 'min'));
    const max = Number(attr(m[0], 'max'));
    if (col + 1 >= min && col + 1 <= max) return Number(attr(m[0], 'style') ?? 0);
  }
  return 0;
}

// 칸이 없으면 행/열 순서를 지켜 새로 넣고, 그 칸의 XML 을 build 결과로 바꾼다.
// build 는 지금 칸의 여는 태그 속성(r 포함)과 내용을 받는다.
function replaceCell(sheet: SheetXml, ref: string, build: (attrs: string, body: string) => string): void {
  const { r, c } = decodeCell(ref);
  const address = `${encodeCol(c)}${r + 1}`;
  let row = rows(sheet).find((x) => x.r === r + 1);
  if (!row) {
    row = { kind: 'row', r: r + 1, raw: '', open: `<row r="${r + 1}">`, parts: [], dirty: true };
    const at = sheet.parts.findIndex((p) => p.kind === 'row' && p.r > r + 1);
    if (at < 0) sheet.parts.push(row);
    else sheet.parts.splice(at, 0, row);
  }
  let cell = row.parts.find((p): p is CellPart => p.kind === 'cell' && p.col === c);
  if (!cell) {
    const style = inheritedStyle(sheet, row, c);
    cell = { kind: 'cell', col: c, raw: `<c r="${address}"${style ? ` s="${style}"` : ''}/>` };
    const at = row.parts.findIndex((p) => p.kind === 'cell' && p.col > c);
    if (at >= 0) row.parts.splice(at, 0, cell);
    else {
      // 마지막 칸 바로 뒤. 행 끝의 extLst 같은 것보다 앞에 둔다
      const lastCell = row.parts.map((p) => p.kind).lastIndexOf('cell');
      row.parts.splice(lastCell + 1, 0, cell);
    }
    // spans 는 행 안 칸 범위를 알려 주는 선택 속성이다. 범위가 바뀌었으니 뺀다
    row.open = row.open.replace(/\sspans=(?:"[^"]*"|'[^']*')/, '');
    expandDimension(sheet, r, c);
  }
  const m = /^<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)$/.exec(cell.raw);
  if (!m) throw new Error(`칸 ${address} 를 읽지 못했어요`);
  cell.raw = build(m[1], m[2] ?? '');
  row.dirty = true;
  sheet.dirty = true;
}

// <dimension ref="A1:F20"/> 은 시트의 쓰인 범위다. 새 칸이 밖에 있으면 넓힌다
function expandDimension(sheet: SheetXml, r: number, c: number): void {
  sheet.head = sheet.head.replace(/(<dimension\b[^>]*?\sref=")([^"]*)(")/, (all, pre: string, ref: string, post: string) => {
    const [a, b = a] = ref.split(':');
    let s: { r: number; c: number };
    let e: { r: number; c: number };
    try {
      s = decodeCell(a);
      e = decodeCell(b);
    } catch {
      return all;
    }
    const from = `${encodeCol(Math.min(s.c, c))}${Math.min(s.r, r) + 1}`;
    const to = `${encodeCol(Math.max(e.c, c))}${Math.max(e.r, r) + 1}`;
    return `${pre}${from === to ? from : `${from}:${to}`}${post}`;
  });
}

const TYPE_ATTR: Record<XmlValue['kind'], string> = { number: '', text: ' t="str"', bool: ' t="b"', error: ' t="e"' };

function valueText(v: XmlValue): string {
  if (v.kind === 'number') return String(v.value);
  if (v.kind === 'bool') return v.value ? '1' : '0';
  return escapeXml(stripInvalidXmlChars(v.value));
}

// 사용자가 고친 값. 수식 칸이면 거부한다. 서식(s)은 그대로 두고 값과 타입만 바꾼다
export function writeInput(sheet: SheetXml, ref: string, input: XmlValue | null): void {
  replaceCell(sheet, ref, (attrs, body) => {
    if (/<f\b/.test(body)) throw new Error(`칸 ${ref} 는 수식이라 고칠 수 없어요`);
    const base = removeAttrs(attrs, ['t', 'vm', 'cm']);
    if (!input) return `<c${base}/>`;
    if (input.kind === 'text') {
      const text = escapeXml(stripInvalidXmlChars(input.value));
      return `<c${base} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
    }
    return `<c${base}${TYPE_ATTR[input.kind]}><v>${valueText(input)}</v></c>`;
  });
}

// 수식 안의 숫자만 바꾼다. formula 는 고친 수식 전체이고, 숫자 말고 다른 것이 다르면 거부한다.
// 채운 수식의 칸이면 먼저 그 묶음을 풀어서 나머지 칸의 수식을 지킨다
export function writeFormula(sheet: SheetXml, ref: string, formula: string): void {
  const found = findCell(sheet, ref);
  const tag = () => FORMULA_RE.exec(found?.cell.raw ?? '') ?? ['', '', ''];
  if (attr(tag()[1], 't') === 'shared') splitGroup(sheet, attr(tag()[1], 'si') ?? '');
  const [, attrs, text = ''] = tag();
  const isPlain = text !== '' && (attr(attrs, 't') ?? 'normal') === 'normal';
  const next = isPlain ? replaceNumbers(unescapeXml(text), formula) : undefined;
  if (!found || next === undefined) throw new Error(`칸 ${ref} 의 수식은 숫자만 바꿀 수 있어요`);
  found.cell.raw = withFormula(found.cell.raw, next);
  found.row.dirty = true;
  sheet.dirty = true;
}

// 같은 수식을 함께 쓰는 칸마다 자기 수식을 적는다
function splitGroup(sheet: SheetXml, group: string): void {
  const texts = formulaTexts(sheet);
  for (const row of rows(sheet)) {
    for (const p of row.parts) {
      const own = p.kind === 'cell' ? texts.get(`${encodeCol(p.col)}${row.r}`) : undefined;
      if (own?.group !== group) continue;
      p.raw = withFormula(p.raw, own.text);
      row.dirty = true;
    }
  }
}

const withFormula = (raw: string, text: string) =>
  raw.replace(FORMULA_RE, (_, attrs: string) => `<f${removeAttrs(attrs, ['t', 'ref', 'si'])}>${escapeXml(text)}</f>`);

// 다시 계산한 수식 결과. <f> 는 건드리지 않고 <v> 와 결과 타입만 바꾼다
export function writeFormulaResult(sheet: SheetXml, ref: string, value: XmlValue): void {
  replaceCell(sheet, ref, (attrs, body) => {
    const f = /<f\b[^>]*?(?:\/>|>[\s\S]*?<\/f>)/.exec(body);
    if (!f) throw new Error(`칸 ${ref} 에 수식이 없어요`);
    const rest = body.slice(f.index + f[0].length).replace(/<v\b[^>]*?(?:\/>|>[\s\S]*?<\/v>)/, '');
    const base = removeAttrs(attrs, ['t']);
    return `<c${base}${TYPE_ATTR[value.kind]}>${body.slice(0, f.index)}${f[0]}<v>${valueText(value)}</v>${rest}</c>`;
  });
}
