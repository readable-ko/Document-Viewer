// .xls(Excel 97-2003, BIFF8)의 셀 서식만 읽는 최소 파서.
// SheetJS 무료판은 .xls의 테두리, 칠, 글꼴을 주지 않으므로 Workbook 스트림의 레코드를 직접 읽는다.
// 값과 표시 문자열은 SheetJS가 맡고, 여기서는 셀마다 CSS만 만든다.
import * as XLSX from 'xlsx';

export type CssStyle = Record<string, string>;

export type XlsSheetStyles = {
  // "행,열"(0부터) -> XF 번호
  cellXf: Map<string, number>;
  rowXf: Map<number, number>;
  colXf: Map<number, number>;
  rowHeightPx: Map<number, number>;
};

export type XlsStyles = {
  xfCss: CssStyle[];
  sheets: Map<string, XlsSheetStyles>; // 시트 이름 -> 서식
};

// SheetJS에 들어 있는 CFB(OLE 컨테이너) 읽기. 타입 선언이 없어 필요한 모양만 적는다.
type CfbEntry = { name: string; content: Uint8Array };
type CfbApi = {
  read: (data: Uint8Array, opts: { type: 'array' }) => unknown;
  find: (cfb: unknown, path: string) => CfbEntry | null;
};
const CFB = XLSX.CFB as CfbApi;

const REC = {
  BOF: 0x0809, EOF: 0x000a, FONT: 0x0031, XF: 0x00e0, PALETTE: 0x0092, BOUNDSHEET: 0x0085,
  BLANK: 0x0201, MULBLANK: 0x00be, NUMBER: 0x0203, RK: 0x027e, MULRK: 0x00bd, LABELSST: 0x00fd,
  LABEL: 0x0204, FORMULA: 0x0006, BOOLERR: 0x0205, ROW: 0x0208, COLINFO: 0x007d,
} as const;

// 행, 열, XF 번호가 레코드 앞 6바이트에 같은 모양으로 들어 있는 셀 레코드
const SINGLE_CELL: ReadonlySet<number> = new Set([
  REC.BLANK, REC.NUMBER, REC.RK, REC.LABELSST, REC.LABEL, REC.FORMULA, REC.BOOLERR,
]);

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

// 테두리 선 종류 번호 -> CSS
const BORDER = [
  null, '1px solid', '2px solid', '1px dashed', '1px dotted', '3px solid', '3px double', '1px dotted',
  '2px dashed', '1px dashed', '2px dashed', '1px dotted', '2px dotted', '2px dashed',
];

const H_ALIGN = [null, 'left', 'center', 'right', 'left', 'justify', 'center', 'center'];
const V_ALIGN = ['top', 'middle', 'bottom', 'middle', 'middle'];

type Font = { pt: number; bold: boolean; italic: boolean; underline: boolean; strike: boolean; color: number; name: string };

function readFont(v: DataView, o: number): Font {
  const grbit = v.getUint16(o + 2, true);
  const cch = v.getUint8(o + 14);
  const highByte = (v.getUint8(o + 15) & 1) === 1;
  let name = '';
  for (let i = 0; i < cch; i++) {
    name += String.fromCharCode(highByte ? v.getUint16(o + 16 + i * 2, true) : v.getUint8(o + 16 + i));
  }
  return {
    pt: v.getUint16(o, true) / 20,
    italic: (grbit & 0x02) !== 0,
    strike: (grbit & 0x08) !== 0,
    color: v.getUint16(o + 4, true),
    bold: v.getUint16(o + 6, true) >= 700,
    underline: v.getUint8(o + 10) !== 0,
    name,
  };
}

type Xf = {
  font: number; hAlign: number; vAlign: number; wrap: boolean;
  border: { left: number; right: number; top: number; bottom: number };
  borderColor: { left: number; right: number; top: number; bottom: number };
  pattern: number; fore: number;
};

function readXf(v: DataView, o: number): Xf {
  const align = v.getUint8(o + 6);
  const b1 = v.getUint32(o + 10, true);
  const b2 = v.getUint32(o + 14, true);
  const fill = v.getUint16(o + 18, true);
  return {
    font: v.getUint16(o, true),
    hAlign: align & 0x07,
    wrap: (align & 0x08) !== 0,
    vAlign: (align >> 4) & 0x07,
    border: { left: b1 & 0xf, right: (b1 >> 4) & 0xf, top: (b1 >> 8) & 0xf, bottom: (b1 >> 12) & 0xf },
    borderColor: { left: (b1 >> 16) & 0x7f, right: (b1 >> 23) & 0x7f, top: b2 & 0x7f, bottom: (b2 >> 7) & 0x7f },
    pattern: (b2 >>> 26) & 0x3f,
    fore: fill & 0x7f,
  };
}

function colorOf(palette: string[], icv: number, fallback: string): string {
  if (icv === 64 || icv === 0x7f) return fallback; // 시스템 전경색, 자동
  if (icv === 65) return '#FFFFFF';
  const hex = palette[icv];
  return hex ? `#${hex}` : fallback;
}

function xfToCss(xf: Xf, fonts: Font[], palette: string[]): CssStyle {
  const css: CssStyle = {};
  // 글꼴 번호 4는 BIFF 역사적 이유로 비어 있어서 4 이상은 하나씩 당긴다
  const font = fonts[xf.font >= 4 ? xf.font - 1 : xf.font];
  if (font) {
    css['font-size'] = `${Math.round((font.pt * 96) / 72)}px`;
    css['font-family'] = `"${font.name}", sans-serif`;
    if (font.bold) css['font-weight'] = '700';
    if (font.italic) css['font-style'] = 'italic';
    const deco = [font.underline && 'underline', font.strike && 'line-through'].filter(Boolean).join(' ');
    if (deco) css['text-decoration'] = deco;
    const fc = colorOf(palette, font.color, '');
    if (fc && fc !== '#000000') css.color = fc;
  }
  const h = H_ALIGN[xf.hAlign];
  if (h) css['text-align'] = h;
  css['vertical-align'] = V_ALIGN[xf.vAlign] ?? 'bottom';
  if (xf.wrap) css['white-space'] = 'pre-wrap';
  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    const line = BORDER[xf.border[side]];
    if (line) css[`border-${side}`] = `${line} ${colorOf(palette, xf.borderColor[side], '#000000')}`;
  }
  if (xf.pattern === 1) css['background-color'] = colorOf(palette, xf.fore, '#FFFFFF');
  return css;
}

function newSheet(): XlsSheetStyles {
  return { cellXf: new Map(), rowXf: new Map(), colXf: new Map(), rowHeightPx: new Map() };
}

export function readXlsStyles(bytes: Uint8Array): XlsStyles | null {
  const cfb = CFB.read(bytes, { type: 'array' });
  const entry = CFB.find(cfb, 'Workbook') ?? CFB.find(cfb, 'Book');
  if (!entry) return null;
  // 환경에 따라 CFB가 일반 배열을 돌려줄 수 있어 Uint8Array로 맞춘다
  const s = entry.content instanceof Uint8Array ? entry.content : Uint8Array.from(entry.content);
  const v = new DataView(s.buffer, s.byteOffset, s.byteLength);

  const fonts: Font[] = [];
  const xfs: Xf[] = [];
  const palette = [...DEFAULT_PALETTE];
  // BOF 위치 -> 시트 이름
  const sheetAt = new Map<number, string>();
  const sheets = new Map<string, XlsSheetStyles>();
  let current: XlsSheetStyles | null = null;

  for (let p = 0; p + 4 <= s.length;) {
    const type = v.getUint16(p, true);
    const len = v.getUint16(p + 2, true);
    const o = p + 4;
    if (o + len > s.length) break;

    if (type === REC.BOF) {
      const name = sheetAt.get(p);
      current = name ? newSheet() : null;
      if (name && current) sheets.set(name, current);
    } else if (type === REC.EOF) {
      current = null;
    } else if (type === REC.FONT) {
      fonts.push(readFont(v, o));
    } else if (type === REC.XF) {
      xfs.push(readXf(v, o));
    } else if (type === REC.PALETTE) {
      const n = v.getUint16(o, true);
      for (let i = 0; i < n && 8 + i < palette.length; i++) {
        const c = o + 2 + i * 4;
        palette[8 + i] = [s[c], s[c + 1], s[c + 2]].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      }
    } else if (type === REC.BOUNDSHEET) {
      const pos = v.getUint32(o, true);
      const cch = v.getUint8(o + 6);
      const highByte = (v.getUint8(o + 7) & 1) === 1;
      let name = '';
      for (let i = 0; i < cch; i++) {
        name += String.fromCharCode(highByte ? v.getUint16(o + 8 + i * 2, true) : v.getUint8(o + 8 + i));
      }
      sheetAt.set(pos, name);
    } else if (current) {
      if (SINGLE_CELL.has(type)) {
        current.cellXf.set(`${v.getUint16(o, true)},${v.getUint16(o + 2, true)}`, v.getUint16(o + 4, true));
      } else if (type === REC.MULBLANK || type === REC.MULRK) {
        // 행, 첫 열, (XF | RK+XF) 반복, 마지막 열
        const row = v.getUint16(o, true);
        const first = v.getUint16(o + 2, true);
        const step = type === REC.MULBLANK ? 2 : 6;
        const count = (len - 6) / step;
        for (let i = 0; i < count; i++) {
          const xfAt = type === REC.MULBLANK ? o + 4 + i * 2 : o + 4 + i * 6;
          current.cellXf.set(`${row},${first + i}`, v.getUint16(xfAt, true));
        }
      } else if (type === REC.ROW) {
        const row = v.getUint16(o, true);
        const height = v.getUint16(o + 6, true) & 0x7fff;
        current.rowHeightPx.set(row, Math.round((height / 20) * (96 / 72)));
        const grbit = v.getUint16(o + 12, true);
        if (grbit & 0x80) current.rowXf.set(row, v.getUint16(o + 14, true) & 0x0fff);
      } else if (type === REC.COLINFO) {
        const firstCol = v.getUint16(o, true);
        const lastCol = v.getUint16(o + 2, true);
        const ixfe = v.getUint16(o + 6, true);
        for (let c = firstCol; c <= Math.min(lastCol, 255); c++) current.colXf.set(c, ixfe);
      }
    }
    p = o + len;
  }

  return { xfCss: xfs.map((xf) => xfToCss(xf, fonts, palette)), sheets };
}

// 셀의 XF를 찾는다. 셀 레코드가 없으면 행 기본값, 그다음 열 기본값을 쓴다.
export function xfAt(sheet: XlsSheetStyles, r: number, c: number): number | undefined {
  return sheet.cellXf.get(`${r},${c}`) ?? sheet.rowXf.get(r) ?? sheet.colXf.get(c);
}
