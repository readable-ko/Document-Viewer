import * as XLSX from 'xlsx';
import { detectFormat } from '../../formats/detect';
import type { Renderer } from '../types';
import { readXlsStyles, xfAt, type CssStyle, type XlsSheetStyles, type XlsStyles } from './biff8';
import { applyMerges, renderGrid, rowHeightPx, type GridCell, type GridSheet } from './grid';
import { formatDbNum } from './korean-number';

// 서식 정보가 없을 때(xlsx를 SheetJS로 볼 때) 쓰는 회색 격자
const GRIDLINE: CssStyle = { border: '1px solid #e5e7eb' };

function sheetToGrid(name: string, ws: XLSX.WorkSheet, styles: XlsSheetStyles | undefined, xfCss: CssStyle[]): GridSheet {
  const ref = ws['!ref'];
  if (!ref) return { name, colWidths: [], rowHeights: [], cells: [], images: [] };
  const range = XLSX.utils.decode_range(ref);
  const cols = ws['!cols'] ?? [];
  const rows = ws['!rows'] ?? [];
  const cssAt = (r: number, c: number): CssStyle | undefined => {
    if (!styles) return undefined;
    const xf = xfAt(styles, r, c);
    return xf === undefined ? undefined : xfCss[xf];
  };

  const colWidths: number[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const info = cols[c];
    colWidths.push(info?.hidden ? 0 : Math.round(info?.wpx ?? (info?.wch ? info.wch * 7 + 5 : 64)));
  }
  const rowHeights: number[] = [];
  const cells: (GridCell | null)[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const info = rows[r];
    const fromBiff = styles?.rowHeightPx.get(r);
    rowHeights.push(info?.hidden ? 0 : Math.round(info?.hpx ?? fromBiff ?? rowHeightPx(info?.hpt)));
    const line: (GridCell | null)[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      const style: CssStyle = { ...(cssAt(r, c) ?? (styles ? {} : GRIDLINE)) };
      if (cell?.t === 'n' && !style['text-align']) style['text-align'] = 'right';
      const text = formatDbNum(cell?.v, cell?.z as string | undefined) ?? cell?.w ?? (cell?.v !== undefined ? String(cell.v) : '');
      line.push({ text, style, rowSpan: 1, colSpan: 1, number: cell?.t === 'n' || cell?.t === 'd' });
    }
    cells.push(line);
  }
  const merges = ws['!merges'] ?? [];
  applyMerges(cells, merges, range.s);

  // 병합 칸의 오른쪽/아래 테두리는 범위 끝 칸의 서식에 들어 있다
  for (const m of merges) {
    const head = cells[m.s.r - range.s.r]?.[m.s.c - range.s.c];
    if (!head) continue;
    const right = cssAt(m.s.r, m.e.c)?.['border-right'];
    const bottom = cssAt(m.e.r, m.s.c)?.['border-bottom'];
    if (right) head.style['border-right'] = right;
    if (bottom) head.style['border-bottom'] = bottom;
  }
  return { name, colWidths, rowHeights, cells, images: [] };
}

export const sheetjsRenderer: Renderer = {
  id: 'sheetjs',
  label: 'SheetJS (+.xls 서식)',
  formats: ['xls', 'xlsx'],
  async render(bytes, container) {
    const wb = XLSX.read(bytes, { cellStyles: true, cellNF: true });
    const notes: string[] = [];
    let styles: XlsStyles | null = null;
    if (detectFormat(bytes) === 'xls') {
      try {
        styles = readXlsStyles(bytes);
      } catch (e) {
        notes.push(`.xls 서식 읽기 실패: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else {
      notes.push('xlsx 테두리와 칸 색은 SheetJS 무료판이 읽지 않아 회색 선으로 대신 그림');
    }
    const pages: HTMLElement[] = [];
    const labels: string[] = [];
    for (const name of wb.SheetNames) {
      const hidden = wb.Workbook?.Sheets?.find((s) => s.name === name)?.Hidden;
      if (hidden) continue;
      pages.push(await renderGrid(sheetToGrid(name, wb.Sheets[name], styles?.sheets.get(name), styles?.xfCss ?? []), container));
      labels.push(name);
    }
    return { pages, labels, unit: 'sheet', notes };
  },
};
