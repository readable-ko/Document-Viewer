// xlsx 칸 값 고치기. 원본 zip 을 열어 바뀐 시트 XML 과 workbook.xml 만 문자열로 고친다.
// 나머지 파트(외부 링크, 인쇄 설정, calcChain 등)는 원래 바이트 그대로 둔다.
// ExcelJS 로 통째로 다시 쓰면 외부 링크와 정의된 이름이 사라져서 그 방식은 쓰지 않는다.
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { formatDbNum } from './korean-number.ts';
import { recalculate, type DefinedName } from './recalc.ts';
import {
  attr, formulaResults, parseSheet, readCell, serializeSheet, textOf, unescapeXml, writeFormulaResult, writeInput,
  type SheetXml, type XmlValue,
} from './sheet-xml.ts';

export type CellAddress = { sheet: string; cell: string }; // 시트 이름, "F12"
export type CellInput =
  | { kind: 'number'; value: number }
  | { kind: 'text'; value: string }
  | { kind: 'empty' };
export type CellEdit = { at: CellAddress; input: CellInput };
export type CellForEdit =
  | { editable: true; input: CellInput; display: string }
  | { editable: false; reason: 'formula' | 'missing-sheet' };
export type EditResult = {
  bytes: Uint8Array;
  changed: CellAddress[]; // 사용자가 바꾼 칸
  recalculated: CellAddress[]; // 값이 바뀐 수식 칸
  kept: CellAddress[]; // 외부 링크, TODAY 같은 휘발 함수, 계산 실패로 캐시값을 그대로 둔 수식 칸
};

// 열어 둔 통합문서. 시트 이름으로 시트 XML 경로를 찾는다
type Book = {
  zip: JSZip;
  workbookPath: string;
  workbookXml: string;
  sheetPaths: Map<string, string>; // 소문자 시트 이름 -> zip 안 경로
  names: DefinedName[];
};

async function openBook(bytes: Uint8Array): Promise<Book> {
  const zip = await JSZip.loadAsync(bytes);
  const rootRels = await text(zip, '_rels/.rels');
  const workbookTarget = relationships(rootRels).find((r) => r.type.endsWith('/officeDocument'))?.target ?? 'xl/workbook.xml';
  const workbookPath = resolvePath('', workbookTarget);
  const workbookXml = await text(zip, workbookPath);
  const dir = workbookPath.slice(0, workbookPath.lastIndexOf('/') + 1);
  const relsPath = `${dir}_rels/${workbookPath.slice(dir.length)}.rels`;
  const rels = new Map(relationships(await text(zip, relsPath)).map((r) => [r.id, r]));

  const sheetPaths = new Map<string, string>();
  for (const m of workbookXml.matchAll(/<sheet\b[^>]*?\/?>/g)) {
    const name = attr(m[0], 'name');
    const rid = /\s[\w]+:id="([^"]*)"/.exec(m[0])?.[1];
    const rel = rid ? rels.get(rid) : undefined;
    if (!name || !rel || !rel.type.endsWith('/worksheet')) continue;
    sheetPaths.set(name.toLowerCase(), resolvePath(dir, rel.target));
  }
  const names: DefinedName[] = [];
  for (const m of workbookXml.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g)) {
    const name = attr(m[1], 'name');
    const local = attr(m[1], 'localSheetId');
    if (name) names.push({ name, localSheetId: local === undefined ? undefined : Number(local), ref: unescapeXml(m[2]) });
  }
  return { zip, workbookPath, workbookXml, sheetPaths, names };
}

async function text(zip: JSZip, path: string): Promise<string> {
  const file = zip.file(path);
  if (!file) throw new Error(`엑셀 파일 안에 ${path} 가 없어요`);
  return file.async('string');
}

function relationships(xml: string): { id: string; type: string; target: string }[] {
  return [...xml.matchAll(/<Relationship\b[^>]*?\/?>/g)].map((m) => ({
    id: attr(m[0], 'Id') ?? '',
    type: attr(m[0], 'Type') ?? '',
    target: attr(m[0], 'Target') ?? '',
  }));
}

// 관계 파일의 Target 은 그 파트 폴더 기준 상대 경로이거나 / 로 시작하는 절대 경로다
function resolvePath(dir: string, target: string): string {
  const parts = (target.startsWith('/') ? target.slice(1) : dir + target).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

function toXmlInput(input: CellInput): XmlValue | null {
  if (input.kind === 'empty') return null;
  if (input.kind === 'number' && !Number.isFinite(input.value)) throw new Error('숫자가 아니에요');
  return input;
}

export async function readCellForEdit(bytes: Uint8Array, at: CellAddress): Promise<CellForEdit> {
  const book = await openBook(bytes);
  const path = book.sheetPaths.get(at.sheet.toLowerCase());
  if (!path) return { editable: false, reason: 'missing-sheet' };
  const cell = readCell(parseSheet(await text(book.zip, path)), at.cell);
  if (cell.formula) return { editable: false, reason: 'formula' };
  const v = cell.value;
  if (!v) return { editable: true, input: { kind: 'empty' }, display: '' };
  if (v.kind === 'number') {
    return { editable: true, input: v, display: await formatNumber(book, cell.style, v.value) };
  }
  let value: string;
  if (v.kind === 'shared') value = await sharedString(book, v.index);
  else if (v.kind === 'bool') value = v.value ? 'TRUE' : 'FALSE';
  else value = v.value;
  return { editable: true, input: { kind: 'text', value }, display: value };
}

async function sharedString(book: Book, index: number): Promise<string> {
  const file = book.zip.file(/sharedStrings\.xml$/i)[0];
  if (!file) return '';
  const xml = await file.async('string');
  const si = [...xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)][index];
  return si ? textOf(si[1] ?? '') : '';
}

// 칸의 표시 형식으로 숫자를 보여 준다. 화면의 표와 같은 모양이다
async function formatNumber(book: Book, style: number, value: number): Promise<string> {
  const file = book.zip.file(/styles\.xml$/i)[0];
  if (!file) return String(value);
  const xml = await file.async('string');
  const xfs = /<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(xml)?.[0] ?? '';
  const xf = [...xfs.matchAll(/<xf\b[^>]*?(?:\/>|>)/g)][style]?.[0];
  const id = Number(attr(xf ?? '', 'numFmtId') ?? 0);
  const custom = [...xml.matchAll(/<numFmt\b[^>]*?\/?>/g)].find((m) => Number(attr(m[0], 'numFmtId')) === id);
  const code = custom ? attr(custom[0], 'formatCode') : undefined;
  const dbnum = formatDbNum(value, code);
  if (dbnum !== undefined) return dbnum;
  try {
    return XLSX.SSF.format(code ?? id, value);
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
  if (edits.length === 0) return { bytes: original, changed: [], recalculated: [], kept: [] };
  const book = await openBook(original);
  const sheets = new Map<string, SheetXml>(); // zip 경로 -> 고치는 중인 시트
  const sheetAt = async (name: string): Promise<{ path: string; sheet: SheetXml }> => {
    const path = book.sheetPaths.get(name.toLowerCase());
    if (!path) throw new Error(`시트 "${name}" 가 없어요`);
    let sheet = sheets.get(path);
    if (!sheet) {
      sheet = parseSheet(await text(book.zip, path));
      sheets.set(path, sheet);
    }
    return { path, sheet };
  };

  // 같은 칸을 여러 번 고쳤으면 마지막 값만 남는다
  const changed = new Map<string, CellAddress>();
  for (const edit of edits) {
    const { sheet } = await sheetAt(edit.at.sheet);
    writeInput(sheet, edit.at.cell, toXmlInput(edit.input));
    changed.set(key(edit.at), { sheet: edit.at.sheet, cell: edit.at.cell.toUpperCase() });
  }

  // 날짜를 그대로 두고 다시 묶어야 같은 edits 에서 같은 바이트가 나온다.
  // createFolders 를 끄지 않으면 원본에 없던 폴더 항목(xl/ 등)이 zip 에 생긴다
  const put = (path: string, content: string) => {
    book.zip.file(path, content, { date: book.zip.file(path)?.date, createFolders: false });
  };
  const flush = () => {
    for (const [path, sheet] of sheets) if (sheet.dirty) put(path, serializeSheet(sheet));
  };

  // 사용자 값만 넣은 상태로 한 번 묶어 수식을 다시 계산한다. 이 묶음은 계산용이라 압축하지 않는다
  flush();
  const draft = await book.zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
  const saved = new Map<string, Map<string, XmlValue | null>>();
  for (const name of book.sheetPaths.keys()) saved.set(name, formulaResults((await sheetAt(name)).sheet));
  const recalc = await recalculate(draft, book.names, (sheet, cell) => saved.get(sheet.toLowerCase())?.get(cell) ?? null);
  for (const r of recalc.changed) {
    const { sheet } = await sheetAt(r.sheet);
    writeFormulaResult(sheet, r.cell, r.value);
  }
  flush();
  put(book.workbookPath, withFullCalcOnLoad(book.workbookXml));

  const bytes = await book.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return {
    bytes,
    changed: [...changed.values()],
    recalculated: recalc.changed.map((r) => ({ sheet: r.sheet, cell: r.cell })),
    kept: recalc.kept,
  };
}
