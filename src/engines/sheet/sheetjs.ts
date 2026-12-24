import * as XLSX from 'xlsx';
import type { Renderer } from '../types';
import { applyMerges, renderGrid, rowHeightPx, type GridCell, type GridSheet } from './grid';
import { formatDbNum } from './korean-number';

// SheetJS 무료판은 테두리와 칸 색을 주지 않아 회색 격자로 대신한다
const GRIDLINE = { border: '1px solid #e5e7eb' };

function sheetToGrid(name: string, ws: XLSX.WorkSheet): GridSheet {
  const ref = ws['!ref'];
  if (!ref) return { name, colWidths: [], rowHeights: [], cells: [], images: [] };
  const range = XLSX.utils.decode_range(ref);
  const cols = ws['!cols'] ?? [];
  const rows = ws['!rows'] ?? [];

  const colWidths: number[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const info = cols[c];
    colWidths.push(info?.hidden ? 0 : Math.round(info?.wpx ?? (info?.wch ? info.wch * 7 + 5 : 64)));
  }
  const rowHeights: number[] = [];
  const cells: (GridCell | null)[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const info = rows[r];
    rowHeights.push(info?.hidden ? 0 : Math.round(info?.hpx ?? rowHeightPx(info?.hpt)));
    const line: (GridCell | null)[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      const number = cell?.t === 'n' || cell?.t === 'd';
      const text = formatDbNum(cell?.v, cell?.z as string | undefined) ?? cell?.w ?? (cell?.v !== undefined ? String(cell.v) : '');
      line.push({ text, style: number ? { ...GRIDLINE, 'text-align': 'right' } : GRIDLINE, rowSpan: 1, colSpan: 1, number });
    }
    cells.push(line);
  }
  applyMerges(cells, ws['!merges'] ?? [], range.s);
  return { name, colWidths, rowHeights, cells, images: [] };
}

// 서식 없이 값만 보여 준다. 개발 화면에서 견줄 때와, xlsx 로 바꾸지 못한 .xls 를 볼 때 쓴다
export const sheetjsRenderer: Renderer = {
  id: 'sheetjs',
  label: 'SheetJS (값만)',
  formats: ['xlsx'],
  async render(bytes, container) {
    const wb = XLSX.read(bytes, { cellStyles: true, cellNF: true });
    const pages: HTMLElement[] = [];
    const labels: string[] = [];
    for (const name of wb.SheetNames) {
      const hidden = wb.Workbook?.Sheets?.find((s) => s.name === name)?.Hidden;
      if (hidden) continue;
      pages.push(await renderGrid(sheetToGrid(name, wb.Sheets[name]), container));
      labels.push(name);
    }
    return { pages, labels, unit: 'sheet', notes: ['테두리와 칸 색 없이 값만 그림'] };
  },
};
