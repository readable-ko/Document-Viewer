import * as XLSX from 'xlsx';

// 내장 표시 형식 14번(날짜)은 엑셀 언어 설정을 따른다. 한국어 엑셀과 같게 맞춘다.
XLSX.SSF.load('yyyy-mm-dd', 14);

// 엑셀 계열 렌더러가 공통으로 쓰는 중간 형태. 라이브러리마다 읽는 방식은 달라도 그리는 코드는 하나다.

export type GridCell = {
  text: string;
  address?: string; // "F12". 칸 고치기에서 누른 칸을 찾는 데 쓴다
  style: Record<string, string>; // CSS 속성 이름(kebab-case) -> 값
  rowSpan: number;
  colSpan: number;
};

export type GridImage = {
  src: string; // object URL
  left: number; // px, 표 왼쪽 위 기준
  top: number;
  width: number;
  height: number;
};

export type GridSheet = {
  name: string; // 제목으로 보이는 이름
  sheet?: string; // 파일 안 시트 이름. 칸 고치기에서 쓴다
  colWidths: number[]; // px
  rowHeights: number[]; // px
  // null 은 병합으로 가려진 칸
  cells: (GridCell | null)[][];
  images: GridImage[];
};

// A1 표기 <-> 0부터 세는 행/열 번호
export function decodeCell(ref: string): { r: number; c: number } {
  const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref.toUpperCase());
  if (!m) throw new Error(`셀 주소 해석 실패: ${ref}`);
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]) - 1, c: c - 1 };
}

// 0부터 세는 열 번호 -> "A", "AA"
export function encodeCol(col: number): string {
  let s = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export function decodeRange(range: string): { s: { r: number; c: number }; e: { r: number; c: number } } {
  const clean = range.includes('!') ? range.slice(range.lastIndexOf('!') + 1) : range;
  const [a, b = a] = clean.split(':');
  return { s: decodeCell(a), e: decodeCell(b) };
}

// 엑셀 열 너비(문자 수) -> px. 기본 글꼴의 숫자 폭 7px 기준 근사.
export const colWidthPx = (chars: number | undefined) => Math.round(((chars ?? 8.43) * 7 + 5));
// 엑셀 행 높이(pt) -> px
export const rowHeightPx = (pt: number | undefined) => Math.round(((pt ?? 15) * 96) / 72);

// 시트 하나를 제목과 종이 한 장으로 그리고 그 묶음을 돌려준다. 뷰어는 이 묶음을 한 쪽으로 센다.
export function renderGrid(sheet: GridSheet, container: HTMLElement): HTMLElement {
  const section = document.createElement('section');
  section.className = 'sheet-page';
  if (sheet.sheet !== undefined) section.dataset.sheet = sheet.sheet;
  const title = document.createElement('div');
  title.className = 'sheet-title';
  title.textContent = sheet.name;
  section.appendChild(title);

  const paper = document.createElement('div');
  paper.className = 'doc-page sheet-paper';
  paper.style.position = 'relative';
  paper.style.width = `${sheet.colWidths.reduce((a, b) => a + b, 0)}px`;

  const table = document.createElement('table');
  table.className = 'sheet-table';
  const colgroup = document.createElement('colgroup');
  for (const w of sheet.colWidths) {
    const col = document.createElement('col');
    col.style.width = `${w}px`;
    colgroup.appendChild(col);
  }
  table.appendChild(colgroup);

  sheet.cells.forEach((row, r) => {
    const tr = document.createElement('tr');
    tr.style.height = `${sheet.rowHeights[r]}px`;
    for (const cell of row) {
      if (!cell) continue;
      const td = document.createElement('td');
      td.textContent = cell.text;
      if (cell.address) td.dataset.cell = cell.address;
      if (cell.rowSpan > 1) td.rowSpan = cell.rowSpan;
      if (cell.colSpan > 1) td.colSpan = cell.colSpan;
      for (const [k, v] of Object.entries(cell.style)) td.style.setProperty(k, v);
      tr.appendChild(td);
    }
    table.appendChild(tr);
  });

  paper.appendChild(table);
  for (const img of sheet.images) {
    const el = document.createElement('img');
    el.src = img.src;
    Object.assign(el.style, {
      position: 'absolute', left: `${img.left}px`, top: `${img.top}px`,
      width: `${img.width}px`, height: `${img.height}px`,
    });
    paper.appendChild(el);
  }
  section.appendChild(paper);
  container.appendChild(section);
  return section;
}

// 병합 범위 목록으로 GridCell 배열의 span을 채우고 가려진 칸을 null로 만든다
export function applyMerges(
  cells: (GridCell | null)[][],
  merges: { s: { r: number; c: number }; e: { r: number; c: number } }[],
  origin: { r: number; c: number },
): void {
  for (const m of merges) {
    const r0 = m.s.r - origin.r;
    const c0 = m.s.c - origin.c;
    const r1 = m.e.r - origin.r;
    const c1 = m.e.c - origin.c;
    if (r0 < 0 || c0 < 0 || r0 >= cells.length || c0 >= (cells[0]?.length ?? 0)) continue;
    const head = cells[r0][c0];
    if (!head) continue;
    const lastR = Math.min(r1, cells.length - 1);
    const lastC = Math.min(c1, cells[0].length - 1);
    head.rowSpan = lastR - r0 + 1;
    head.colSpan = lastC - c0 + 1;
    for (let r = r0; r <= lastR; r++) {
      for (let c = c0; c <= lastC; c++) {
        if (r !== r0 || c !== c0) cells[r][c] = null;
      }
    }
  }
}
