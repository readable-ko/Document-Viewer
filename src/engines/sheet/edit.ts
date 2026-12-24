// 엑셀 칸 값 고치기. 원본 zip 을 열어 바뀐 시트 XML 과 workbook.xml 만 문자열로 고친다.
// 나머지 파트(외부 링크, 인쇄 설정, calcChain 등)는 원래 바이트 그대로 둔다.
// ExcelJS 로 통째로 다시 쓰면 외부 링크와 정의된 이름이 사라져서 그 방식은 쓰지 않는다.
import type JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { attr, openOoxml, readPart, readRelationships, unescapeXml, writePart } from '../ooxml.ts';
import { HIDDEN_PREFIX } from './formula-numbers.ts';
import { encodeCol } from './grid.ts';
import { formatDbNum } from './korean-number.ts';
import { asXlsx } from './xls-to-xlsx.ts';
import { recalculate, type DefinedName, type SavedSheet } from './recalc.ts';
import {
  activeFilterRef, filledCells, formulaResults, formulaTexts, hiddenColumns, mergedRanges, parseSheet, readCell, serializeSheet, textOf,
  writeFormula, writeFormulaResult, writeInput, type CellRead, type SheetXml, type XmlValue,
} from './sheet-xml.ts';

export type CellAddress = { sheet: string; cell: string }; // 시트 이름, "F12"
export type CellInput =
  | { kind: 'number'; value: number }
  | { kind: 'text'; value: string }
  | { kind: 'empty' };
// 고치다 만 내용으로 휴대폰에 보관된다. 모양을 바꾸면 보관된 것을 열지 못한다
export type CellEdit =
  | { at: CellAddress; input: CellInput }
  // 수식 안의 숫자만 바꾼다. formula 는 "=ROUND(D5*1.12,0)" 처럼 고친 수식 전체다
  | { at: CellAddress; formula: string };
export type CellForEdit =
  // multiline 은 엑셀에서 줄을 바꿔 적는 칸(자동 줄 바꿈이 켜졌거나 이미 줄바꿈이 있는 글자 칸)이다
  // date 는 날짜로 보이는 칸(시각까지 보이는 칸은 뺀다)에만 있다. date1904 는 날을 1904년부터 세는 파일인지다
  | { editable: true; input: CellInput; display: string; multiline: boolean; date?: { date1904: boolean } }
  // formula 는 "=SUM(B2:B4)" 모양이다. 글로 적히지 않은 수식(데이터 표)이면 비어 있다
  | { editable: false; reason: 'formula'; formula: string }
  | { editable: false; reason: 'missing-sheet' };
export type EditResult = {
  bytes: Uint8Array;
  changed: CellAddress[]; // 사용자가 바꾼 칸
  recalculated: CellAddress[]; // 값이 바뀐 수식 칸. stale 에 든 칸은 뺀다
  kept: CellAddress[]; // 외부 링크, TODAY 같은 휘발 함수, 계산 실패로 캐시값을 그대로 둔 수식 칸
  stale: CellAddress[]; // 고친 값이 반영되지 않아 예전 값일 수 있는 수식 칸
};

// 시트 하나에서 값이나 수식이 든 칸 전부. AI 에게 보낼 글을 만들 때 쓴다
export type ListedCell = {
  cell: string; // "F12"
  input: CellInput; // 수식 칸이면 파일에 저장된 결과
  date?: { date1904: boolean };
  formula?: string; // 수식 칸에만 있다. "=SUM(B2:B4)" 모양이고, 배열 수식과 데이터 표는 비어 있다
};
export type ListedSheet = {
  name: string;
  hidden: boolean;
  rows: { row: number; hidden: boolean; cells: ListedCell[] }[]; // row 는 1부터 센다
  hiddenCols: { from: number; to: number }[]; // 0부터 센 열 번호. 끝도 들어간다
  merges: string[]; // "A1:C2"
  printArea?: string; // 있으면 뷰어가 이 범위만 보여 준다
};

// 열어 둔 통합문서. 시트 이름으로 시트 XML 경로를 찾는다
type Book = {
  zip: JSZip;
  workbookPath: string;
  workbookXml: string;
  sheets: { name: string; path: string; hidden: boolean; index: number }[]; // 엑셀에 보이는 순서. index 는 차트 시트까지 센 번호다
  sheetPaths: Map<string, string>; // 소문자 시트 이름 -> zip 안 경로
  names: DefinedName[];
};

// 옛 엑셀(.xls)은 xlsx 로 바꾼 사본을 연다. 그래서 읽기, 고치기, 목록이 모두 두 형식을 받고, 고친 결과는 언제나 xlsx 다
async function openBook(bytes: Uint8Array): Promise<Book> {
  const { zip, path: workbookPath, xml: workbookXml } = await openOoxml((await asXlsx(bytes)).bytes, 'xl/workbook.xml');
  const rels = new Map((await readRelationships(zip, workbookPath)).map((r) => [r.id, r]));

  const sheets: Book['sheets'] = [];
  for (const [index, m] of [...workbookXml.matchAll(/<sheet\b[^>]*?\/?>/g)].entries()) {
    const name = attr(m[0], 'name');
    const rid = /\s[\w]+:id="([^"]*)"/.exec(m[0])?.[1];
    const rel = rid ? rels.get(rid) : undefined;
    if (!name || !rel || !rel.type.endsWith('/worksheet')) continue;
    sheets.push({ name, path: rel.target, hidden: (attr(m[0], 'state') ?? 'visible') !== 'visible', index });
  }
  const sheetPaths = new Map(sheets.map((s) => [s.name.toLowerCase(), s.path]));
  const names: DefinedName[] = [];
  for (const m of workbookXml.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g)) {
    const name = attr(m[1], 'name');
    const local = attr(m[1], 'localSheetId');
    if (name) names.push({ name, localSheetId: local === undefined ? undefined : Number(local), ref: unescapeXml(m[2]) });
  }
  return { zip, workbookPath, workbookXml, sheets, sheetPaths, names };
}

function toXmlInput(input: CellInput): XmlValue | null {
  if (input.kind === 'empty') return null;
  if (input.kind === 'number' && !Number.isFinite(input.value)) throw new Error('숫자가 아니에요');
  return input;
}

export const readCellForEdit = async (bytes: Uint8Array, at: CellAddress): Promise<CellForEdit> => (await (await openCells(bytes))(at)).cell;

// 칸과, 그 칸에 값을 넣으면 보일 모양("241,000")을 주는 함수
export type OpenedCell = { cell: CellForEdit; show: (input: CellInput) => string };

// 한 번 열어 여러 칸을 읽는다. AI 가 고친 칸들을 확인할 때 칸마다 파일을 다시 열지 않게 한다
export async function openCells(bytes: Uint8Array): Promise<(at: CellAddress) => Promise<OpenedCell>> {
  const book = await openBook(bytes);
  const sheets = new Map<string, SheetXml>();
  return async (at) => {
    const path = book.sheetPaths.get(at.sheet.toLowerCase());
    if (!path) return { cell: { editable: false, reason: 'missing-sheet' }, show: () => '' };
    const sheet = sheets.get(path) ?? parseSheet(await readPart(book.zip, path));
    sheets.set(path, sheet);
    const saved = readCell(sheet, at.cell);
    const format = await numberFormat(book, saved.style);
    return {
      cell: await toCellForEdit(bytes, book, at, saved, format),
      show: (input) => (input.kind === 'number' ? formatNumber(format, input.value, usesDate1904(book)) : input.kind === 'text' ? input.value : ''),
    };
  };
}

async function toCellForEdit(bytes: Uint8Array, book: Book, at: CellAddress, cell: CellRead, format: NumberFormat): Promise<CellForEdit> {
  if (cell.formula) return { editable: false, reason: 'formula', formula: formulaText(bytes, at) };
  const v = cell.value;
  const date1904 = usesDate1904(book);
  const date = isDateOnly(format) ? { date: { date1904 } } : {};
  if (!v) return { editable: true, input: { kind: 'empty' }, display: '', multiline: await wrapsText(book, cell.style), ...date };
  if (v.kind === 'number') {
    return { editable: true, input: v, display: formatNumber(format, v.value, date1904), multiline: false, ...date };
  }
  const value = plainText(v, v.kind === 'shared' ? await sharedStrings(book) : []);
  const multiline = /[\r\n]/.test(value) || (await wrapsText(book, cell.style));
  return { editable: true, input: { kind: 'text', value }, display: value, multiline, ...date };
}

// 아래로 채운 수식은 첫 칸에만 글이 있고 나머지는 번호만 있다. SheetJS 가 칸마다 맞는 주소로 풀어 준다
function formulaText(bytes: Uint8Array, at: CellAddress): string {
  const cell = XLSX.read(bytes, { sheets: at.sheet }).Sheets[at.sheet]?.[at.cell] as XLSX.CellObject | undefined;
  return cell?.f ? `=${cell.f}` : '';
}

// 모든 시트의 칸을 한 번에 읽는다. 칸마다 readCellForEdit 을 부르면 큰 파일에서 zip 을 수천 번 연다
export async function listSheets(bytes: Uint8Array): Promise<ListedSheet[]> {
  const book = await openBook(bytes);
  const strings = await sharedStrings(book);
  const date = { date1904: usesDate1904(book) };
  const dateStyles = new Map<number, boolean>();
  const isDate = async (style: number) => {
    let found = dateStyles.get(style);
    if (found === undefined) {
      found = isDateOnly(await numberFormat(book, style));
      dateStyles.set(style, found);
    }
    return found;
  };

  const listed: ListedSheet[] = [];
  for (const { name, path, hidden, index } of book.sheets) {
    const sheet = parseSheet(await readPart(book.zip, path));
    const formulas = formulaTexts(sheet);
    const rows: ListedSheet['rows'] = [];
    for (const { row, hidden: hiddenRow, cells } of filledCells(sheet)) {
      const out: ListedCell[] = [];
      for (const { col, read } of cells) {
        const v = read.value;
        const input: CellInput = !v ? { kind: 'empty' } : v.kind === 'number' ? v : { kind: 'text', value: plainText(v, strings) };
        const cell = `${encodeCol(col)}${row}`;
        const text = formulas.get(cell)?.text.replace(HIDDEN_PREFIX, '');
        out.push({ cell, input, ...(read.formula && { formula: text ? `=${text}` : '' }), ...((await isDate(read.style)) ? { date } : {}) });
      }
      if (out.length > 0) rows.push({ row, hidden: hiddenRow, cells: out });
    }
    listed.push({ name, hidden, rows, hiddenCols: hiddenColumns(sheet), merges: mergedRanges(sheet), printArea: printArea(book, index) });
  }
  return listed;
}

// 인쇄 영역이 여럿이면 뷰어(exceljs.ts)처럼 첫 번째만 쓴다
function printArea(book: Book, sheetIndex: number): string | undefined {
  const ref = book.names.find((n) => n.name === '_xlnm.Print_Area' && n.localSheetId === sheetIndex)?.ref;
  const m = /!\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?/.exec(ref ?? '');
  return m ? `${m[1]}${m[2]}:${m[3] ?? m[1]}${m[4] ?? m[2]}` : undefined;
}

// 숫자가 아닌 값의 글자
function plainText(v: Exclude<NonNullable<CellRead['value']>, { kind: 'number' }>, strings: string[]): string {
  if (v.kind === 'shared') return strings[v.index] ?? '';
  if (v.kind === 'bool') return v.value ? 'TRUE' : 'FALSE';
  return v.value;
}

async function sharedStrings(book: Book): Promise<string[]> {
  const xml = await book.zip.file(/sharedStrings\.xml$/i)[0]?.async('string');
  return xml ? [...xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textOf(m[1] ?? '')) : [];
}

// 칸 서식(cellXfs 의 <xf>)과 그것이 든 styles.xml
async function readStyle(book: Book, style: number): Promise<{ xml: string; xf: string }> {
  const xml = (await book.zip.file(/styles\.xml$/i)[0]?.async('string')) ?? '';
  const xfs = /<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(xml)?.[0] ?? '';
  return { xml, xf: [...xfs.matchAll(/<xf\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/xf>)/g)][style]?.[0] ?? '' };
}

async function wrapsText(book: Book, style: number): Promise<boolean> {
  const { xf } = await readStyle(book, style);
  const wrap = attr(/<alignment\b[^>]*>/.exec(xf)?.[0] ?? '', 'wrapText');
  return wrap === '1' || wrap === 'true';
}

// 칸의 표시 형식. 내장 형식은 번호만 있고, 직접 만든 형식은 글(code)도 있다
type NumberFormat = { id: number; code?: string };

async function numberFormat(book: Book, style: number): Promise<NumberFormat> {
  const { xml, xf } = await readStyle(book, style);
  const id = Number(attr(xf, 'numFmtId') ?? 0);
  const custom = [...xml.matchAll(/<numFmt\b[^>]*?\/?>/g)].find((m) => Number(attr(m[0], 'numFmtId')) === id);
  return { id, code: custom ? attr(custom[0], 'formatCode') : undefined };
}

// 내장 날짜 형식. 27번부터는 한국어, 일본어, 중국어 엑셀에만 있는 것이다
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 57, 58]);

function isDateOnly({ id, code }: NumberFormat): boolean {
  if (code === undefined) return DATE_FORMAT_IDS.has(id);
  // 따옴표 안의 글, 색과 언어 표시([$-412]), \로 적은 글자는 형식 기호가 아니다
  const symbols = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return !/general/i.test(symbols) && /[ymd]/i.test(symbols) && !/[hs]/i.test(symbols);
}

function usesDate1904(book: Book): boolean {
  const flag = attr(/<workbookPr\b[^>]*>/.exec(book.workbookXml)?.[0] ?? '', 'date1904');
  return flag === '1' || flag === 'true';
}

// 표시 형식으로 숫자를 보여 준다. 화면의 표와 같은 모양이다
function formatNumber({ id, code }: NumberFormat, value: number, date1904: boolean): string {
  const dbnum = formatDbNum(value, code);
  if (dbnum !== undefined) return dbnum;
  try {
    return XLSX.SSF.format(code ?? id, value, { date1904 });
  } catch {
    return String(value);
  }
}

// workbook.xml 의 <calcPr> 에 fullCalcOnLoad="1" 을 넣는다. 엑셀이 열 때 모든 수식을 다시 계산한다.
// 없으면 스키마 순서대로 definedNames 뒤, oleSize 등의 앞에 만든다. 자리가 틀리면 엑셀이 복구 경고를 띄운다
export function withFullCalcOnLoad(xml: string): string {
  const calcPr = /<calcPr\b[^>]*?\/?>/.exec(xml);
  if (calcPr) {
    const tag = calcPr[0];
    const next = /\sfullCalcOnLoad=/.test(tag)
      ? tag.replace(/\sfullCalcOnLoad=(?:"[^"]*"|'[^']*')/, ' fullCalcOnLoad="1"')
      : tag.replace(/\s*(\/?>)$/, ' fullCalcOnLoad="1"$1');
    return xml.slice(0, calcPr.index) + next + xml.slice(calcPr.index + tag.length);
  }
  const after = /<(oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\b|<\/workbook>/.exec(xml);
  if (!after) throw new Error('workbook.xml 끝을 찾지 못했어요');
  return `${xml.slice(0, after.index)}<calcPr fullCalcOnLoad="1"/>${xml.slice(after.index)}`;
}

const key = (a: CellAddress) => `${a.sheet.toLowerCase()}!${a.cell.toUpperCase()}`;

// 항상 원본에서 시작해 edits 전체를 다시 적용한다(멱등). 되돌리기는 마지막 edit 을 빼고 다시 부르면 된다.
export async function applyCellEdits(original: Uint8Array, edits: CellEdit[]): Promise<EditResult> {
  if (edits.length === 0) return { bytes: original, changed: [], recalculated: [], kept: [], stale: [] };
  const book = await openBook(original);
  const sheets = new Map<string, SheetXml>(); // zip 경로 -> 고치는 중인 시트
  const sheetAt = async (name: string): Promise<{ path: string; sheet: SheetXml }> => {
    const path = book.sheetPaths.get(name.toLowerCase());
    if (!path) throw new Error(`시트 "${name}" 가 없어요`);
    let sheet = sheets.get(path);
    if (!sheet) {
      sheet = parseSheet(await readPart(book.zip, path));
      sheets.set(path, sheet);
    }
    return { path, sheet };
  };

  // 같은 칸을 여러 번 고쳤으면 마지막 값만 남는다
  const changed = new Map<string, CellAddress>();
  for (const edit of edits) {
    const { sheet } = await sheetAt(edit.at.sheet);
    if ('formula' in edit) writeFormula(sheet, edit.at.cell, edit.formula);
    else writeInput(sheet, edit.at.cell, toXmlInput(edit.input));
    changed.set(key(edit.at), { sheet: edit.at.sheet, cell: edit.at.cell.toUpperCase() });
  }

  const flush = () => {
    for (const [path, sheet] of sheets) if (sheet.dirty) writePart(book.zip, path, serializeSheet(sheet));
  };

  // 사용자 값만 넣은 상태로 한 번 묶어 수식을 다시 계산한다. 이 묶음은 계산용이라 압축하지 않는다
  flush();
  const draft = await book.zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
  const saved = new Map<string, SavedSheet>();
  for (const name of book.sheetPaths.keys()) {
    const { sheet } = await sheetAt(name);
    saved.set(name, { results: formulaResults(sheet), filterRef: activeFilterRef(sheet) });
  }
  const recalc = await recalculate(draft, book.names, saved, [...changed.values()]);
  const stale = new Set(recalc.stale.map(key));
  for (const r of recalc.changed) {
    const { sheet } = await sheetAt(r.sheet);
    writeFormulaResult(sheet, r.cell, r.value);
  }
  flush();
  writePart(book.zip, book.workbookPath, withFullCalcOnLoad(book.workbookXml));

  const bytes = await book.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return {
    bytes,
    changed: [...changed.values()],
    recalculated: recalc.changed.map((r) => ({ sheet: r.sheet, cell: r.cell })).filter((a) => !stale.has(key(a))),
    kept: recalc.kept,
    stale: recalc.stale,
  };
}
