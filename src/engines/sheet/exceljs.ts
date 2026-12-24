import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import type { Renderer } from '../types';
import { formatDbNum } from './korean-number';
import {
  applyMerges, colWidthPx, decodeRange, encodeCol, renderGrid, rowHeightPx,
  type GridCell, type GridImage, type GridSheet,
} from './grid';

// 기본 Office 테마 색. 셀 색이 argb 대신 테마 번호로 올 때 쓴다. tint(명암 조정)는 아직 무시한다.
const THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'];

// 엑셀의 tint 규칙: HSL 밝기를 tint 비율만큼 흰색(+) 또는 검은색(-) 쪽으로 옮긴다
function applyTint(hex: string, tint: number): string {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = l - c / 2;
  const [r1, g1, b1] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return [r1, g1, b1].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}

function color(c: (Partial<ExcelJS.Color> & { tint?: number }) | undefined): string | undefined {
  if (!c) return undefined;
  let hex: string | undefined;
  if (c.argb) hex = c.argb.slice(-6);
  else if (typeof c.theme === 'number') hex = THEME[c.theme] ?? '000000';
  if (!hex) return undefined;
  return `#${c.tint ? applyTint(hex, c.tint) : hex}`;
}

const BORDER_WIDTH: Partial<Record<ExcelJS.BorderStyle, string>> = {
  hair: '1px dotted', dotted: '1px dotted', dashed: '1px dashed', thin: '1px solid',
  medium: '2px solid', mediumDashed: '2px dashed', thick: '3px solid', double: '3px double',
};

function border(b: Partial<ExcelJS.Border> | undefined): string | undefined {
  if (!b?.style) return undefined;
  return `${BORDER_WIDTH[b.style] ?? '1px solid'} ${color(b.color) ?? '#000'}`;
}

// 표시 문자열은 SheetJS가 파일에 저장된 계산값과 표시 형식으로 만든 값(w)을 먼저 쓴다.
// ExcelJS는 결과가 0인 수식 칸의 값을 비워 두는 경우가 있어서다.
function cellText(cell: ExcelJS.Cell, formatted: XLSX.WorkSheet | undefined): string {
  const w = formatted?.[cell.address] as XLSX.CellObject | undefined;
  const dbnum = formatDbNum(w?.v, w?.z as string | undefined);
  if (dbnum !== undefined) return dbnum;
  if (w?.w !== undefined) return w.w;
  const v = cell.value;
  if (v === null || v === undefined) return '';
  // 수식 칸은 파일에 저장된 마지막 계산값을 보여 준다
  const raw = typeof v === 'object' && v !== null && 'result' in v ? v.result : v;
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    const fmt = cell.numFmt;
    try {
      return fmt ? XLSX.SSF.format(fmt, raw) : String(raw);
    } catch {
      return String(raw);
    }
  }
  if (raw instanceof Date) return raw.toLocaleDateString('ko-KR');
  if (typeof raw === 'object' && 'richText' in raw) return raw.richText.map((t) => t.text).join('');
  if (typeof raw === 'object' && 'error' in raw) return String(raw.error);
  return String(cell.text ?? raw);
}

const isNumeric = (v: ExcelJS.CellValue) =>
  typeof v === 'number' || (!!v && typeof v === 'object' && 'result' in v && typeof v.result === 'number');

const isDate = (v: ExcelJS.CellValue) =>
  v instanceof Date || (!!v && typeof v === 'object' && 'result' in v && v.result instanceof Date);

// 서식이 같은 칸은 ExcelJS 가 같은 style 객체를 나눠 쓴다. 서식마다 한 번만 바꾸고 결과를 함께 쓴다.
// 그래서 돌려받은 객체를 고치면 안 된다
function styleReader(): (cell: ExcelJS.Cell) => Record<string, string> {
  const cache = { number: new WeakMap<object, Record<string, string>>(), other: new WeakMap<object, Record<string, string>>() };
  return (cell) => {
    const known = isNumeric(cell.value) ? cache.number : cache.other;
    let css = known.get(cell.style);
    if (!css) {
      css = cellStyle(cell);
      known.set(cell.style, css);
    }
    return css;
  };
}

function cellStyle(cell: ExcelJS.Cell): Record<string, string> {
  const s: Record<string, string> = {};
  const { font, fill, border: b, alignment } = cell;
  if (font?.bold) s['font-weight'] = '700';
  if (font?.italic) s['font-style'] = 'italic';
  if (font?.underline) s['text-decoration'] = 'underline';
  if (font?.size) s['font-size'] = `${Math.round((font.size * 96) / 72)}px`;
  if (font?.name) s['font-family'] = `"${font.name}", sans-serif`;
  const fc = color(font?.color);
  if (fc) s.color = fc;
  if (fill?.type === 'pattern' && fill.pattern === 'solid') {
    const bg = color(fill.fgColor);
    if (bg) s['background-color'] = bg;
  }
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const v = border(b?.[side]);
    if (v) s[`border-${side}`] = v;
  }
  if (alignment?.horizontal) {
    s['text-align'] = alignment.horizontal === 'centerContinuous' ? 'center' : alignment.horizontal;
  } else if (isNumeric(cell.value)) {
    s['text-align'] = 'right';
  }
  if (alignment?.vertical) s['vertical-align'] = alignment.vertical === 'middle' ? 'middle' : alignment.vertical;
  if (alignment?.wrapText) s['white-space'] = 'pre-wrap';
  return s;
}

function sheetToGrid(
  wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, formatted: XLSX.WorkSheet | undefined, notes: string[],
): GridSheet {
  // 인쇄 영역이 있으면 그 범위만 종이처럼 보여 준다. 견적서 같은 양식은 이게 원래 모양이다.
  const printArea = ws.pageSetup.printArea?.split(/,|&&/)[0]; // ExcelJS 는 여러 영역을 && 로 잇는다
  const dim = ws.dimensions;
  const range = printArea
    ? decodeRange(printArea)
    : { s: { r: dim.top - 1, c: dim.left - 1 }, e: { r: dim.bottom - 1, c: dim.right - 1 } };

  const colWidths: number[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const col = ws.getColumn(c + 1);
    colWidths.push(col.hidden ? 0 : colWidthPx(col.width));
  }
  const styleOf = styleReader();
  const rowHeights: number[] = [];
  const cells: (GridCell | null)[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row = ws.getRow(r + 1);
    rowHeights.push(row.hidden ? 0 : rowHeightPx(row.height));
    const line: (GridCell | null)[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = row.getCell(c + 1);
      line.push({
        text: cellText(cell, formatted), style: styleOf(cell), rowSpan: 1, colSpan: 1, address: `${encodeCol(c)}${r + 1}`,
        number: isNumeric(cell.value) || isDate(cell.value),
      });
    }
    cells.push(line);
  }
  applyMerges(cells, ws.model.merges.map((m) => decodeRange(m)), range.s);

  // 병합 칸은 테두리가 마지막 칸에 저장되는 경우가 많아 오른쪽/아래 테두리를 끝 칸에서 가져온다
  for (let r = 0; r < cells.length; r++) {
    for (let c = 0; c < cells[r].length; c++) {
      const head = cells[r][c];
      if (!head || (head.rowSpan === 1 && head.colSpan === 1)) continue;
      const last = ws.getRow(range.s.r + r + head.rowSpan).getCell(range.s.c + c + head.colSpan);
      const right = border(last.border?.right);
      const bottom = border(last.border?.bottom);
      head.style = { ...head.style, ...(right && { 'border-right': right }), ...(bottom && { 'border-bottom': bottom }) };
    }
  }

  const offsetX = (col: number) => {
    const i = Math.floor(col) - range.s.c;
    const whole = colWidths.slice(0, Math.max(0, i)).reduce((a, b) => a + b, 0);
    return whole + (col % 1) * (colWidths[i] ?? 64);
  };
  const offsetY = (row: number) => {
    const i = Math.floor(row) - range.s.r;
    const whole = rowHeights.slice(0, Math.max(0, i)).reduce((a, b) => a + b, 0);
    return whole + (row % 1) * (rowHeights[i] ?? 20);
  };
  const images: GridImage[] = [];
  for (const img of ws.getImages()) {
    const media = wb.getImage(Number(img.imageId));
    if (!media.buffer) {
      notes.push(`그림 ${img.imageId}: 데이터 없음`);
      continue;
    }
    const blob = new Blob([new Uint8Array(media.buffer as ArrayBuffer)], { type: `image/${media.extension}` });
    const left = offsetX(img.range.tl.col);
    const top = offsetY(img.range.tl.row);
    const br = img.range.br;
    images.push({
      src: URL.createObjectURL(blob), left, top,
      width: br ? offsetX(br.col) - left : 100,
      height: br ? offsetY(br.row) - top : 100,
    });
  }
  return {
    name: `${ws.name}${printArea ? ` (인쇄 영역 ${printArea})` : ''}`, sheet: ws.name, colWidths, rowHeights, cells, images,
  };
}

export const exceljsRenderer: Renderer = {
  id: 'exceljs',
  label: 'ExcelJS (서식 포함)',
  formats: ['xlsx'],
  async render(bytes, container) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.slice().buffer);
    const texts = XLSX.read(bytes, { cellNF: true });
    const notes: string[] = [];
    const pages: HTMLElement[] = [];
    const labels: string[] = [];
    for (const ws of wb.worksheets) {
      if (ws.state !== 'visible') continue;
      pages.push(await renderGrid(sheetToGrid(wb, ws, texts.Sheets[ws.name], notes), container));
      labels.push(ws.name);
    }
    return { pages, labels, unit: 'sheet', notes };
  },
};
