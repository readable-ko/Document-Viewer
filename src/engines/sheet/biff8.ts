// .xls(Excel 97-2003, BIFF8)에서 SheetJS 무료판이 주지 않는 것만 읽는다. 칸 서식, 줄과 열, 화면과 인쇄 설정,
// 그리고 우리가 새 파일로 옮기지 못하는 것(그림, 차트 등)의 수다. 값과 수식은 SheetJS 가 맡는다.
// 서식 번호와 뜻이 xlsx 와 거의 같아서 풀지 않고 번호 그대로 돌려준다.
import { readCfbStream } from '../cfb.ts';

export type XlsFont = {
  pt: number; bold: boolean; italic: boolean; strike: boolean;
  underline: number; // 0 없음, 1 한 줄, 2 두 줄, 0x21, 0x22 회계용
  script: number; // 0 없음, 1 위 첨자, 2 아래 첨자
  color: number; family: number; charset: number; name: string;
};
export type XlsEdge = { line: number; color: number };
export type XlsXf = {
  font: number; // fonts 의 순서
  format: number; // 표시 형식 번호
  locked: boolean; hidden: boolean;
  hAlign: number; vAlign: number; wrap: boolean; shrink: boolean; indent: number; rotation: number;
  left: XlsEdge; right: XlsEdge; top: XlsEdge; bottom: XlsEdge;
  diagonal: XlsEdge & { down: boolean; up: boolean };
  pattern: number; fore: number; back: number;
};
// thickTop, thickBottom 은 굵은 테두리만큼 줄을 높인 표시다
export type XlsRow = {
  pt: number; customHeight: boolean; thickTop: boolean; thickBottom: boolean; hidden: boolean; outline: number; xf?: number;
};
export type XlsCol = { from: number; to: number; width: number; hidden: boolean; outline: number; xf: number }; // width 는 글자 수
export type XlsBreak = { at: number; to: number }; // to 는 쪽을 나누는 선이 끝나는 열이나 줄
export type XlsPage = {
  setup?: { paper: number; scale: number; fitWidth: number; fitHeight: number; landscape: boolean };
  fitToPage: boolean; header: string; footer: string; centerH: boolean; centerV: boolean; gridLines: boolean; headings: boolean;
  rowBreaks: XlsBreak[]; colBreaks: XlsBreak[];
};
export type XlsSheet = {
  richText: Map<string, XlsText>; // "행,열" -> 글자마다 글꼴이 다른 글
  cellXf: Map<string, number>; // "행,열"(0부터) -> XF 번호. 값이 없고 테두리만 있는 칸도 들어 있다
  rows: Map<number, XlsRow>;
  cols: XlsCol[];
  defaultRowPt?: number;
  defaultColWidth?: number; // 사용자가 정한 기본 열 폭
  baseColWidth: number; // 정하지 않았을 때 엑셀이 글꼴에 맞춰 폭을 셈하는 글자 수
  view: { gridLines: boolean; zeros: boolean; frozen: boolean; split: boolean; pane?: { x: number; y: number; top: number; left: number }; zoom?: number };
  page: XlsPage;
  protection?: { password: number };
  filtered: boolean; // 필터로 줄을 숨겨 둔 상태
};
// 한 칸 안에서 글자마다 글꼴이 다른 글. runs 는 at 번째 글자부터 쓰는 글꼴이고, 첫 run 앞은 칸의 글꼴이다
export type XlsText = { text: string; runs: { at: number; font: number }[] };
export type XlsBook = {
  fonts: XlsFont[];
  formats: Map<number, string>;
  xfs: XlsXf[];
  palette: string[]; // 색 번호 -> "RRGGBB"
  sheets: Map<string, XlsSheet>; // 시트 이름 -> 시트. 차트만 있는 시트는 없다
  extras: Map<XlsExtra, number>; // 새 파일로 옮기지 못하는 것의 수
};
export type XlsExtra = '그림' | '차트' | '도형' | '글상자' | '메모' | '조건부 서식' | '입력 목록';

const REC = {
  BOF: 0x0809, EOF: 0x000a, FONT: 0x0031, FORMAT: 0x041e, XF: 0x00e0, PALETTE: 0x0092, SST: 0x00fc, CONTINUE: 0x003c, BOUNDSHEET: 0x0085,
  BLANK: 0x0201, MULBLANK: 0x00be, NUMBER: 0x0203, RK: 0x027e, MULRK: 0x00bd, LABELSST: 0x00fd, RSTRING: 0x00d6,
  LABEL: 0x0204, FORMULA: 0x0006, BOOLERR: 0x0205, ROW: 0x0208, COLINFO: 0x007d,
  DEFAULTROWHEIGHT: 0x0225, DEFCOLWIDTH: 0x0055, STANDARDWIDTH: 0x0099,
  WINDOW2: 0x023e, PANE: 0x0041, SCL: 0x00a0, PROTECT: 0x0012, PASSWORD: 0x0013, FILTERMODE: 0x009b,
  SETUP: 0x00a1, WSBOOL: 0x0081, HEADER: 0x0014, FOOTER: 0x0015, HCENTER: 0x0083, VCENTER: 0x0084,
  PRINTHEADERS: 0x002a, PRINTGRIDLINES: 0x002b, HBREAK: 0x001b, VBREAK: 0x001a,
  OBJ: 0x005d, TXO: 0x01b6, CONDFMT: 0x01b0, DV: 0x01be,
} as const;

// 행, 열, XF 번호가 레코드 앞 6바이트에 같은 모양으로 들어 있는 셀 레코드
const SINGLE_CELL: ReadonlySet<number> = new Set([
  REC.BLANK, REC.NUMBER, REC.RK, REC.LABELSST, REC.RSTRING, REC.LABEL, REC.FORMULA, REC.BOOLERR,
]);

// 개체 종류 번호. 여기 없는 것(필터 화살표 같은 양식 단추)은 세지 않는다. 글상자는 글이 있을 때만 TXO 에서 센다
const OBJECTS: Partial<Record<number, XlsExtra>> = { 1: '도형', 2: '도형', 3: '도형', 4: '도형', 5: '차트', 8: '그림', 9: '도형', 0x19: '메모', 0x1e: '도형' };
const TEXT_BOX = 6;

// BIFF8 기본 팔레트. 0~7은 고정색, 8~63은 PALETTE 레코드로 바뀔 수 있다.
const DEFAULT_PALETTE = [
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080',
  '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF',
  '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696',
  '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333',
];

// 글자 수 다음에 한 글자가 2바이트인지 알려 주는 바이트가 오는 문자열
function readChars(v: DataView, at: number, count: number): string {
  const wide = (v.getUint8(at) & 1) === 1;
  let text = '';
  for (let i = 0; i < count; i++) text += String.fromCharCode(wide ? v.getUint16(at + 1 + i * 2, true) : v.getUint8(at + 1 + i));
  return text;
}

// 통합문서가 함께 쓰는 글 목록(SST). 길면 CONTINUE 레코드로 이어지고, 글 가운데에서 끊기면 이어지는 쪽 맨 앞에 글자 크기 표시가 다시 온다
function readStrings(parts: DataView[]): XlsText[] {
  let part = 0;
  let at = 0;
  const left = () => parts[part].byteLength - at;
  const take = (size: 1 | 2 | 4): number => {
    while (left() === 0) { part++; at = 0; }
    const v = parts[part];
    const value = size === 1 ? v.getUint8(at) : size === 2 ? v.getUint16(at, true) : v.getUint32(at, true);
    at += size;
    return value;
  };
  take(4);
  return Array.from({ length: take(4) }, () => {
    const length = take(2);
    const flags = take(1);
    const runCount = flags & 0x08 ? take(2) : 0;
    let extra = flags & 0x04 ? take(4) : 0;
    let wide = (flags & 1) === 1;
    let text = '';
    while (text.length < length) {
      if (left() === 0) wide = (take(1) & 1) === 1;
      text += String.fromCharCode(take(wide ? 2 : 1));
    }
    const runs = Array.from({ length: runCount }, () => ({ at: take(2), font: fontIndex(take(2)) }));
    for (; extra > 0; extra--) take(1);
    return { text, runs };
  });
}

// 글꼴 번호 4는 BIFF 역사적 이유로 비어 있다
const fontIndex = (n: number) => (n >= 4 ? n - 1 : n);

function readFont(v: DataView, o: number): XlsFont {
  const flags = v.getUint16(o + 2, true);
  return {
    pt: v.getUint16(o, true) / 20,
    italic: (flags & 0x02) !== 0,
    strike: (flags & 0x08) !== 0,
    color: v.getUint16(o + 4, true),
    bold: v.getUint16(o + 6, true) >= 700,
    script: v.getUint16(o + 8, true),
    underline: v.getUint8(o + 10),
    family: v.getUint8(o + 11),
    charset: v.getUint8(o + 12),
    name: readChars(v, o + 15, v.getUint8(o + 14)),
  };
}

function readXf(v: DataView, o: number): XlsXf {
  const protect = v.getUint16(o + 4, true);
  const align = v.getUint8(o + 6);
  const more = v.getUint8(o + 8);
  const b1 = v.getUint32(o + 10, true);
  const b2 = v.getUint32(o + 14, true);
  const fill = v.getUint16(o + 18, true);
  return {
    font: fontIndex(v.getUint16(o, true)),
    format: v.getUint16(o + 2, true),
    locked: (protect & 1) !== 0,
    hidden: (protect & 2) !== 0,
    hAlign: align & 0x07,
    wrap: (align & 0x08) !== 0,
    vAlign: (align >> 4) & 0x07,
    rotation: v.getUint8(o + 7),
    indent: more & 0x0f,
    shrink: (more & 0x10) !== 0,
    left: { line: b1 & 0xf, color: (b1 >> 16) & 0x7f },
    right: { line: (b1 >> 4) & 0xf, color: (b1 >> 23) & 0x7f },
    top: { line: (b1 >> 8) & 0xf, color: b2 & 0x7f },
    bottom: { line: (b1 >> 12) & 0xf, color: (b2 >> 7) & 0x7f },
    diagonal: { line: (b2 >> 21) & 0xf, color: (b2 >> 14) & 0x7f, down: (b1 & 0x40000000) !== 0, up: (b1 & 0x80000000) !== 0 },
    pattern: (b2 >>> 26) & 0x3f,
    fore: fill & 0x7f,
    back: (fill >> 7) & 0x7f,
  };
}

function newSheet(): XlsSheet {
  return {
    richText: new Map(), cellXf: new Map(), rows: new Map(), cols: [], filtered: false, baseColWidth: 8,
    view: { gridLines: true, zeros: true, frozen: false, split: false },
    page: {
      fitToPage: false, header: '', footer: '', centerH: false, centerV: false, gridLines: false, headings: false, rowBreaks: [], colBreaks: [],
    },
  };
}

// 시트 하나에 딸린 레코드
function readSheetRecord(sheet: XlsSheet, strings: XlsText[], type: number, v: DataView, o: number, len: number): void {
  const u16 = (at: number) => v.getUint16(o + at, true);
  // 나눌 번호, 선의 시작, 선의 끝이 되풀이된다
  const breaks = () => Array.from({ length: u16(0) }, (_, i) => ({ at: u16(2 + i * 6), to: u16(6 + i * 6) }));
  if (SINGLE_CELL.has(type)) {
    const at = `${u16(0)},${u16(2)}`;
    sheet.cellXf.set(at, u16(4));
    const text = type === REC.LABELSST ? strings[v.getUint32(o + 6, true)] : undefined;
    if (text?.runs.length) sheet.richText.set(at, text);
    return;
  }
  switch (type) {
    case REC.MULBLANK:
    case REC.MULRK: {
      // 행, 첫 열, (XF | XF+RK) 반복, 마지막 열
      const step = type === REC.MULBLANK ? 2 : 6;
      for (let i = 0; i < (len - 6) / step; i++) sheet.cellXf.set(`${u16(0)},${u16(2) + i}`, u16(4 + i * step));
      return;
    }
    case REC.ROW: {
      const flags = u16(12);
      sheet.rows.set(u16(0), {
        pt: (u16(6) & 0x7fff) / 20, customHeight: (flags & 0x40) !== 0, hidden: (flags & 0x20) !== 0, outline: flags & 0x07,
        thickTop: (u16(14) & 0x1000) !== 0, thickBottom: (u16(14) & 0x2000) !== 0,
        ...((flags & 0x80) !== 0 && { xf: u16(14) & 0x0fff }),
      });
      return;
    }
    case REC.COLINFO: {
      const flags = u16(8);
      sheet.cols.push({
        from: u16(0), to: Math.min(u16(2), 255), width: u16(4) / 256, xf: u16(6), hidden: (flags & 1) !== 0, outline: (flags >> 8) & 0x07,
      });
      return;
    }
    case REC.DEFAULTROWHEIGHT:
      sheet.defaultRowPt = u16(2) / 20;
      return;
    case REC.DEFCOLWIDTH:
      sheet.baseColWidth = u16(0);
      return;
    case REC.STANDARDWIDTH:
      sheet.defaultColWidth = u16(0) / 256;
      return;
    case REC.WINDOW2:
      Object.assign(sheet.view, {
        gridLines: (u16(0) & 0x02) !== 0, zeros: (u16(0) & 0x10) !== 0, frozen: (u16(0) & 0x08) !== 0, split: (u16(0) & 0x100) === 0,
      });
      return;
    case REC.PANE:
      sheet.view.pane = { x: u16(0), y: u16(2), top: u16(4), left: u16(6) };
      return;
    case REC.SCL:
      sheet.view.zoom = Math.round((u16(0) / u16(2)) * 100);
      return;
    case REC.PROTECT:
      if (u16(0) === 1) sheet.protection = { password: 0 };
      return;
    case REC.PASSWORD:
      if (sheet.protection) sheet.protection.password = u16(0);
      return;
    case REC.FILTERMODE:
      sheet.filtered = true;
      return;
    case REC.WSBOOL:
      sheet.page.fitToPage = (u16(0) & 0x100) !== 0;
      return;
    case REC.SETUP:
      // 0x04 는 프린터를 정하지 않아 값이 비었다는 표시다
      if ((u16(10) & 0x04) === 0) {
        sheet.page.setup = { paper: u16(0), scale: u16(2), fitWidth: u16(6), fitHeight: u16(8), landscape: (u16(10) & 0x02) === 0 };
      }
      return;
    case REC.HEADER:
      if (len > 2) sheet.page.header = readChars(v, o + 2, u16(0));
      return;
    case REC.FOOTER:
      if (len > 2) sheet.page.footer = readChars(v, o + 2, u16(0));
      return;
    case REC.HCENTER: sheet.page.centerH = u16(0) === 1; return;
    case REC.VCENTER: sheet.page.centerV = u16(0) === 1; return;
    case REC.PRINTHEADERS: sheet.page.headings = u16(0) === 1; return;
    case REC.PRINTGRIDLINES: sheet.page.gridLines = u16(0) === 1; return;
    case REC.HBREAK: sheet.page.rowBreaks = breaks(); return;
    case REC.VBREAK: sheet.page.colBreaks = breaks();
  }
}

export function readXls(bytes: Uint8Array): XlsBook {
  const s = readCfbStream(bytes, 'Workbook', 'Book');
  if (!s) throw new Error('엑셀 내용을 찾지 못했어요');
  const v = new DataView(s.buffer, s.byteOffset, s.byteLength);
  // Excel 95 이전 파일은 서식의 자리가 다르다
  if (v.getUint16(0, true) !== REC.BOF || v.getUint16(4, true) !== 0x0600) throw new Error('Excel 97보다 오래된 형식이에요');

  const book: XlsBook = { fonts: [], formats: new Map(), xfs: [], palette: [...DEFAULT_PALETTE], sheets: new Map(), extras: new Map() };
  const count = (what: XlsExtra) => book.extras.set(what, (book.extras.get(what) ?? 0) + 1);
  const sheetAt = new Map<number, string>(); // BOF 위치 -> 시트 이름
  const open: (XlsSheet | null)[] = []; // 시트 안에 든 차트도 BOF 로 시작해 EOF 로 끝난다
  let strings: XlsText[] = [];
  let textBox = false;

  for (let p = 0; p + 4 <= s.length;) {
    const type = v.getUint16(p, true);
    const len = v.getUint16(p + 2, true);
    const o = p + 4;
    if (o + len > s.length) break;
    const sheet = open.at(-1);

    if (type === REC.BOF) {
      const name = sheetAt.get(p);
      const next = name === undefined ? null : newSheet();
      if (name !== undefined && next) book.sheets.set(name, next);
      open.push(next);
    } else if (type === REC.EOF) {
      open.pop();
    } else if (type === REC.FONT) {
      // 시트 안 차트에도 글꼴이 있다. 칸이 쓰는 것은 맨 앞에 모여 있는 것뿐이다
      if (open.length === 1) book.fonts.push(readFont(v, o));
    } else if (type === REC.FORMAT) {
      if (open.length === 1) book.formats.set(v.getUint16(o, true), readChars(v, o + 4, v.getUint16(o + 2, true)));
    } else if (type === REC.XF) {
      book.xfs.push(readXf(v, o));
    } else if (type === REC.PALETTE) {
      for (let i = 0; i < v.getUint16(o, true) && 8 + i < book.palette.length; i++) {
        const c = o + 2 + i * 4;
        book.palette[8 + i] = [s[c], s[c + 1], s[c + 2]].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      }
    } else if (type === REC.SST) {
      const parts = [new DataView(s.buffer, s.byteOffset + o, len)];
      for (let q = o + len; q + 4 <= s.length && v.getUint16(q, true) === REC.CONTINUE; q += 4 + v.getUint16(q + 2, true)) {
        parts.push(new DataView(s.buffer, s.byteOffset + q + 4, v.getUint16(q + 2, true)));
      }
      strings = readStrings(parts);
    } else if (type === REC.BOUNDSHEET) {
      const kind = v.getUint8(o + 5);
      if (kind === 0) sheetAt.set(v.getUint32(o, true), readChars(v, o + 7, v.getUint8(o + 6)));
      else if (kind === 2) count('차트');
    } else if (type === REC.OBJ) {
      const kind = v.getUint16(o + 4, true);
      const what = OBJECTS[kind];
      if (what) count(what);
      textBox = kind === TEXT_BOX;
    } else if (type === REC.TXO) {
      if (textBox && v.getUint16(o + 10, true) > 0) count('글상자');
      textBox = false;
    } else if (type === REC.CONDFMT) {
      count('조건부 서식');
    } else if (type === REC.DV) {
      count('입력 목록');
    } else if (sheet) {
      readSheetRecord(sheet, strings, type, v, o, len);
    }
    p = o + len;
  }
  return book;
}
