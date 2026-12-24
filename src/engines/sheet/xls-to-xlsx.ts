// .xls 를 xlsx 로 바꾼다. 보기, 칸 고치기, AI 에 보낼 글 뽑기가 모두 이 사본을 쓴다.
// 값, 수식, 병합, 이름은 SheetJS 가 읽은 것을, 서식과 화면, 인쇄 설정은 biff8.ts 가 읽은 것을 쓴다.
// 서식 번호가 두 형식에서 같은 뜻이라 순서까지 그대로 옮긴다. 그래서 칸의 서식 번호를 다시 매기지 않는다.
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { cfbRootNames } from '../cfb.ts';
import { escapeXml, stripInvalidXmlChars, writePart } from '../ooxml.ts';
import { readXls, type XlsBook, type XlsBreak, type XlsEdge, type XlsFont, type XlsPage, type XlsSheet, type XlsText, type XlsXf } from './biff8.ts';
import { encodeCol } from './grid.ts';

export type SheetFile = {
  bytes: Uint8Array;
  lost: string[]; // 사본에 옮기지 못한 것. "그림 2개"
};

const LINES = [
  null, 'thin', 'medium', 'dashed', 'dotted', 'thick', 'double', 'hair', 'mediumDashed', 'dashDot', 'mediumDashDot', 'dashDotDot',
  'mediumDashDotDot', 'slantDashDot',
];
const PATTERNS = [
  'none', 'solid', 'mediumGray', 'darkGray', 'lightGray', 'darkHorizontal', 'darkVertical', 'darkDown', 'darkUp', 'darkGrid', 'darkTrellis',
  'lightHorizontal', 'lightVertical', 'lightDown', 'lightUp', 'lightGrid', 'lightTrellis', 'gray125', 'gray0625',
];
const H_ALIGN = [null, 'left', 'center', 'right', 'fill', 'justify', 'centerContinuous', 'distributed'];
const V_ALIGN = ['top', 'center', null, 'justify', 'distributed']; // 아래쪽이 기본값이다
const UNDERLINE: Record<number, string> = { 1: 'single', 2: 'double', 0x21: 'singleAccounting', 0x22: 'doubleAccounting' };
const ERRORS: Record<number, string> = { 0x00: '#NULL!', 0x07: '#DIV/0!', 0x0f: '#VALUE!', 0x17: '#REF!', 0x1d: '#NAME?', 0x24: '#NUM!', 0x2a: '#N/A' };

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

type Attrs = Record<string, string | number | boolean | null | undefined>;
// 값이 없거나 false 인 속성은 적지 않는다
function tag(name: string, attrs: Attrs, body?: string): string {
  const list = Object.entries(attrs)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([key, value]) => ` ${key}="${value === true ? 1 : escapeXml(String(value))}"`)
    .join('');
  return body === undefined ? `<${name}${list}/>` : `<${name}${list}>${body}</${name}>`;
}
const list = (name: string, items: string[]) => (items.length ? tag(name, { count: items.length }, items.join('')) : '');

// 줄바꿈 문자를 xlsx 에 맞추고, "_x000D_" 처럼 문자 코드로 읽힐 글은 그대로 보이게 막는다
const plain = (text: string) => escapeXml(stripInvalidXmlChars(text.replace(/\r\n?/g, '\n')).replace(/_(?=x[0-9a-fA-F]{4}_)/g, '_x005F_'));

// 64 부터는 "자동"이라는 뜻의 번호다
const colorTag = (palette: string[], name: string, icv: number) => tag(name, palette[icv] ? { rgb: `FF${palette[icv]}` } : { indexed: icv === 65 ? 65 : 64 });

// 글꼴 하나의 속성. 글꼴 목록과 글자마다 다른 글꼴은 이름 태그만 다르다
const fontXml = (f: XlsFont, palette: string[], nameTag: 'name' | 'rFont') => [
  f.bold && '<b/>', f.italic && '<i/>', f.strike && '<strike/>',
  UNDERLINE[f.underline] && tag('u', { val: UNDERLINE[f.underline] }),
  f.script > 0 && tag('vertAlign', { val: f.script === 1 ? 'superscript' : 'subscript' }),
  tag('sz', { val: f.pt }), palette[f.color] && colorTag(palette, 'color', f.color), tag(nameTag, { val: f.name }),
  f.family > 0 && f.family <= 5 && tag('family', { val: f.family }), f.charset > 1 && tag('charset', { val: f.charset }),
].filter(Boolean).join('');

const textXml = (text: string) => `<t xml:space="preserve">${plain(text)}</t>`;
// 공유 문자열 한 개의 속
function richXml({ text, runs }: XlsText, { fonts, palette }: XlsBook): string {
  const cuts = [{ at: 0, font: -1 }, ...runs];
  return cuts.map(({ at, font }, i) => {
    const piece = text.slice(at, cuts[i + 1]?.at);
    return piece && tag('r', {}, (fonts[font] ? tag('rPr', {}, fontXml(fonts[font], palette, 'rFont')) : '') + textXml(piece));
  }).join('');
}

function stylesXml({ fonts, formats, xfs, palette }: XlsBook): string {
  const color = (name: string, icv: number) => colorTag(palette, name, icv);
  const edge = (name: string, { line, color: icv }: XlsEdge) => (LINES[line] ? tag(name, { style: LINES[line] }, color('color', icv)) : tag(name, {}));

  // 채우기의 앞 두 자리는 엑셀이 정해 둔 것이다
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders: string[] = [];
  const indexIn = (items: string[], xml: string) => {
    const known = items.indexOf(xml);
    return known >= 0 ? known : items.push(xml) - 1;
  };
  const fillOf = (xf: XlsXf) => indexIn(fills, tag('fill', {}, xf.pattern === 0 || !PATTERNS[xf.pattern]
    ? '<patternFill patternType="none"/>'
    : tag('patternFill', { patternType: PATTERNS[xf.pattern] }, color('fgColor', xf.fore) + color('bgColor', xf.back))));
  const borderOf = (xf: XlsXf) => indexIn(borders, tag('border', { diagonalUp: xf.diagonal.up, diagonalDown: xf.diagonal.down },
    edge('left', xf.left) + edge('right', xf.right) + edge('top', xf.top) + edge('bottom', xf.bottom) + edge('diagonal', xf.diagonal)));

  const xfXml = xfs.map((xf) => {
    const alignment: Attrs = {
      horizontal: H_ALIGN[xf.hAlign], vertical: V_ALIGN[xf.vAlign], textRotation: xf.rotation || null,
      wrapText: xf.wrap, indent: xf.indent || null, shrinkToFit: xf.shrink,
    };
    const aligned = Object.values(alignment).some(Boolean);
    const guarded = !xf.locked || xf.hidden;
    const inner = (aligned ? tag('alignment', alignment) : '') + (guarded ? tag('protection', { locked: xf.locked ? 1 : 0, hidden: xf.hidden }) : '');
    return tag('xf', {
      numFmtId: xf.format, fontId: xf.font, fillId: fillOf(xf), borderId: borderOf(xf), xfId: 0,
      applyNumberFormat: true, applyFont: true, applyFill: true, applyBorder: true, applyAlignment: aligned, applyProtection: guarded,
    }, inner || undefined);
  });

  return `${HEAD}<styleSheet ${MAIN}>${
    list('numFmts', [...formats].map(([numFmtId, formatCode]) => tag('numFmt', { numFmtId, formatCode })))}${
    list('fonts', fonts.map((f) => tag('font', {}, fontXml(f, palette, 'name'))))}${list('fills', fills)}${list('borders', borders)}${
    // 첫 서식이 "표준" 스타일이다. 열 폭의 단위가 이 글꼴에서 나온다
    list('cellStyleXfs', [xfXml[0].replace(' xfId="0"', '')])}${
    list('cellXfs', xfXml)}${list('cellStyles', [tag('cellStyle', { name: 'Normal', xfId: 0, builtinId: 0 })])}</styleSheet>`;
}

// 다른 파일의 칸을 보는 수식. 그 파일의 자리까지 옮기지 않으면 엑셀이 사본을 깨진 파일로 본다
const readsOtherFile = (formula: string) => /\[/.test(formula.replace(/"[^"]*"/g, ''));

type Strings = { index: (itemXml: string) => number; xml: () => string };
function sharedStrings(): Strings {
  const known = new Map<string, number>();
  return {
    index: (item) => known.get(item) ?? (known.set(item, known.size), known.size - 1),
    xml: () => `${HEAD}<sst ${MAIN} uniqueCount="${known.size}">${
      [...known.keys()].map((item) => `<si>${item}</si>`).join('')}</sst>`,
  };
}

function cellXml(ref: string, xf: number | undefined, cell: XLSX.CellObject | undefined, strings: Strings, isArrayHead: boolean, rich?: string): string {
  const formula = cell?.f && !readsOtherFile(cell.f) && (!cell.F || isArrayHead)
    ? tag('f', cell.F ? { t: 'array', ref: cell.F } : {}, plain(cell.f)) : '';
  const write = (t: string | null, value: string) => tag('c', { r: ref, s: xf, t }, `${formula}<v>${value}</v>`);
  switch (cell?.t) {
    case 'n': return write(null, String(cell.v));
    case 'b': return write('b', cell.v ? '1' : '0');
    case 'e': return write('e', escapeXml(ERRORS[Number(cell.v)] ?? '#VALUE!'));
    case 's': return formula ? write('str', plain(String(cell.v))) : write('s', String(strings.index(rich ?? textXml(String(cell.v ?? '')))));
    default: return formula ? tag('c', { r: ref, s: xf }, formula) : tag('c', { r: ref, s: xf });
  }
}

function rowsXml(ws: XLSX.WorkSheet, sheet: XlsSheet, book: XlsBook, strings: Strings): string {
  const rows = new Map<number, Set<number>>(sheet.rows.size ? [...sheet.rows.keys()].map((r) => [r, new Set<number>()]) : []);
  const place = (r: number, c: number) => rows.set(r, (rows.get(r) ?? new Set()).add(c));
  for (const at of sheet.cellXf.keys()) {
    const [r, c] = at.split(',').map(Number);
    place(r, c);
  }
  for (const [ref, cell] of Object.entries(ws)) {
    if (ref.startsWith('!') || (cell as XLSX.CellObject).t === 'z') continue;
    const { r, c } = XLSX.utils.decode_cell(ref);
    place(r, c);
  }
  return [...rows].sort(([a], [b]) => a - b).map(([r, cols]) => {
    const row = sheet.rows.get(r);
    const cells = [...cols].sort((a, b) => a - b).map((c) => {
      const ref = `${encodeCol(c)}${r + 1}`;
      const cell = ws[ref] as XLSX.CellObject | undefined;
      const rich = sheet.richText.get(`${r},${c}`);
      return cellXml(ref, sheet.cellXf.get(`${r},${c}`), cell, strings, cell?.F?.split(':')[0] === ref, rich && richXml(rich, book));
    });
    return tag('row', {
      r: r + 1, s: row?.xf, customFormat: row?.xf !== undefined, ht: row?.pt, customHeight: row?.customHeight,
      thickTop: row?.thickTop, thickBot: row?.thickBottom, hidden: row?.hidden,
      outlineLevel: row?.outline || null,
    }, cells.join(''));
  }).join('');
}

function viewXml({ view }: XlsSheet, selected: boolean): string {
  const { pane } = view;
  const frozen = view.frozen && pane && (pane.x > 0 || pane.y > 0)
    ? tag('pane', {
      xSplit: pane.x || null, ySplit: pane.y || null, topLeftCell: `${encodeCol(pane.left)}${pane.top + 1}`,
      activePane: pane.x && pane.y ? 'bottomRight' : pane.x ? 'topRight' : 'bottomLeft', state: view.split ? 'frozenSplit' : 'frozen',
    }) : '';
  return tag('sheetViews', {}, tag('sheetView', {
    showGridLines: view.gridLines ? null : 0, showZeros: view.zeros ? null : 0, tabSelected: selected,
    zoomScale: view.zoom && view.zoom >= 10 && view.zoom <= 400 ? view.zoom : null, workbookViewId: 0,
  }, frozen));
}

function pageXml(page: XlsPage, margins: XLSX.MarginInfo | undefined): string {
  const { setup } = page;
  // 끝까지 가는 선은 옛 형식의 마지막 번호로 적혀 있다. 새 형식의 마지막 번호로 바꾼다
  const breaks = (name: string, items: XlsBreak[], oldEnd: number, end: number) =>
    items.length ? tag(name, { count: items.length, manualBreakCount: items.length }, items.map(({ at, to }) =>
      tag('brk', { id: at, max: to >= oldEnd ? end : to, man: true })).join('')) : '';
  const text = (name: string, value: string) => (value ? tag(name, {}, plain(value)) : '');
  const options = { horizontalCentered: page.centerH, verticalCentered: page.centerV, headings: page.headings, gridLines: page.gridLines };
  return [
    Object.values(options).some(Boolean) ? tag('printOptions', options) : '',
    tag('pageMargins', { left: 0.75, right: 0.75, top: 1, bottom: 1, header: 0.5, footer: 0.5, ...margins }),
    setup ? tag('pageSetup', {
      paperSize: setup.paper || null, scale: setup.scale >= 10 && setup.scale <= 400 ? setup.scale : null,
      fitToWidth: setup.fitWidth, fitToHeight: setup.fitHeight, orientation: setup.landscape ? 'landscape' : 'portrait',
    }) : '',
    page.header || page.footer ? tag('headerFooter', {}, text('oddHeader', page.header) + text('oddFooter', page.footer)) : '',
    breaks('rowBreaks', page.rowBreaks, 255, 16383), breaks('colBreaks', page.colBreaks, 65535, 1048575),
  ].join('');
}

function sheetXml(ws: XLSX.WorkSheet, sheet: XlsSheet, book: XlsBook, strings: Strings, selected: boolean): string {
  // 옛 형식의 마지막 열(256번째)까지 가는 서식은 새 형식의 마지막 열까지 늘린다. 나머지 열에 표준 글꼴이 남으면
  // 엑셀이 빈 줄의 높이를 그 글꼴로 다시 재서 표가 아래로 밀린다
  const cols = sheet.cols.map((c) => tag('col', {
    min: c.from + 1, max: c.to >= 255 ? 16384 : c.to + 1, width: c.width, style: c.xf || null, hidden: c.hidden, customWidth: true, outlineLevel: c.outline || null,
  })).join('');
  const merges = (ws['!merges'] ?? []).map((m) => tag('mergeCell', { ref: XLSX.utils.encode_range(m) }));
  const { protection } = sheet;
  // 요소의 순서가 정해져 있다. 바뀌면 엑셀이 깨진 파일로 본다
  return `${HEAD}<worksheet ${MAIN}>${[
    sheet.page.fitToPage ? tag('sheetPr', {}, tag('pageSetUpPr', { fitToPage: true })) : '',
    viewXml(sheet, selected),
    tag('sheetFormatPr', { baseColWidth: sheet.baseColWidth, defaultColWidth: sheet.defaultColWidth, defaultRowHeight: sheet.defaultRowPt ?? 15 }),
    cols && tag('cols', {}, cols),
    tag('sheetData', {}, rowsXml(ws, sheet, book, strings)),
    protection ? tag('sheetProtection', {
      password: protection.password ? protection.password.toString(16).toUpperCase().padStart(4, '0') : null, sheet: true, objects: true, scenarios: true,
    }) : '',
    list('mergeCells', merges),
    pageXml(sheet.page, ws['!margins']),
  ].join('')}</worksheet>`;
}

function workbookXml(wb: XLSX.WorkBook, names: string[]): string {
  const hidden = (name: string) => wb.Workbook?.Sheets?.[wb.SheetNames.indexOf(name)]?.Hidden ?? 0;
  const sheets = names.map((name, i) =>
    tag('sheet', { name, sheetId: i + 1, state: [null, 'hidden', 'veryHidden'][hidden(name)], 'r:id': `rId${i + 1}` })).join('');
  const defined = (wb.Workbook?.Names ?? []).flatMap(({ Name, Ref, Sheet }) => {
    // 필터 자리는 필터와 함께 두고 간다. 걸러 둔 시트는 convert 에서 막는다
    if (!Ref || readsOtherFile(Ref) || Ref.includes('#REF!') || Name === '_xlnm._FilterDatabase') return [];
    // xls 에서는 이름이었지만 열이 늘어난 xlsx 에서는 칸 주소로 읽힌다
    if (/^[a-z]{1,3}\d+$/i.test(Name)) throw new Error(`이름 "${Name}" 을 새 형식에서 쓸 수 없어요`);
    const localSheetId = Sheet === undefined || Sheet === null ? null : names.indexOf(wb.SheetNames[Sheet]);
    return localSheetId === -1 ? [] : [tag('definedName', { name: Name, localSheetId }, plain(Ref))];
  }).join('');
  const active = Math.max(0, names.findIndex((name) => hidden(name) === 0));
  return `${HEAD}<workbook ${MAIN} xmlns:r="${REL}">${tag('workbookPr', { date1904: wb.Workbook?.WBProps?.date1904 })}${
    tag('bookViews', {}, tag('workbookView', { activeTab: active || null }))}${tag('sheets', {}, sheets)}${
    defined && tag('definedNames', {}, defined)}</workbook>`;
}

async function convert(bytes: Uint8Array): Promise<SheetFile> {
  const book = readXls(bytes);
  const wb = XLSX.read(bytes, { cellFormula: true });
  const names = wb.SheetNames.filter((name) => book.sheets.has(name));
  if (names.length === 0) throw new Error('칸이 있는 시트가 없어요');
  // 거른 조건을 옮기지 않으면 보이는 줄만 더하는 합계(SUBTOTAL)가 달라진다
  if ([...book.sheets.values()].some((sheet) => sheet.filtered)) throw new Error('필터로 줄을 숨긴 문서예요');

  const strings = sharedStrings();
  const selected = names.findIndex((name) => !wb.Workbook?.Sheets?.[wb.SheetNames.indexOf(name)]?.Hidden);
  const parts = new Map(names.map((name, i) =>
    [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(wb.Sheets[name], book.sheets.get(name)!, book, strings, i === selected)]));
  parts.set('xl/workbook.xml', workbookXml(wb, names));
  parts.set('xl/styles.xml', stylesXml(book));
  parts.set('xl/sharedStrings.xml', strings.xml());

  const type = (kind: string) => `application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml`;
  const kindOf = (path: string) =>
    path.startsWith('xl/worksheets/') ? 'worksheet' : path === 'xl/workbook.xml' ? 'sheet.main' : path === 'xl/styles.xml' ? 'styles' : 'sharedStrings';
  const related = [...names.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml'], ['sharedStrings', 'sharedStrings.xml']];
  const relationships = (items: string[][]) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
    items.map(([kind, Target], i) => tag('Relationship', { Id: `rId${i + 1}`, Type: `${REL}/${kind}`, Target })).join('')}</Relationships>`;

  const zip = new JSZip();
  writePart(zip, '[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${
    tag('Default', { Extension: 'rels', ContentType: 'application/vnd.openxmlformats-package.relationships+xml' })}${
    [...parts.keys()].map((path) => tag('Override', { PartName: `/${path}`, ContentType: type(kindOf(path)) })).join('')}</Types>`);
  writePart(zip, '_rels/.rels', relationships([['officeDocument', 'xl/workbook.xml']]));
  writePart(zip, 'xl/_rels/workbook.xml.rels', relationships(related));
  for (const [path, xml] of parts) writePart(zip, path, xml);

  const linked = Object.values(wb.Sheets).flatMap((ws) => Object.values(ws) as XLSX.CellObject[]).filter((c) => c?.f && readsOtherFile(c.f)).length;
  return {
    bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    lost: [
      ...[...book.extras].map(([what, n]) => `${what} ${n}개`),
      ...(linked ? [`다른 파일을 보는 수식 ${linked}개(지금 값만 남아요)`] : []),
      ...(cfbRootNames(bytes).includes('_VBA_PROJECT_CUR') ? ['매크로'] : []),
    ],
  };
}

const converted = new WeakMap<Uint8Array, Promise<SheetFile>>();

// 엑셀 파일을 xlsx 로 맞춘다. xlsx 는 그대로 돌려준다. 같은 바이트는 한 번만 바꾼다
export function asXlsx(bytes: Uint8Array): Promise<SheetFile> {
  if (bytes[0] !== 0xd0 || bytes[1] !== 0xcf) return Promise.resolve({ bytes, lost: [] });
  let file = converted.get(bytes);
  if (!file) converted.set(bytes, (file = convert(bytes)));
  return file;
}
