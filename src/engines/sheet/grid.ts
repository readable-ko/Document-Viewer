import * as XLSX from 'xlsx';

// 내장 표시 형식 14번(날짜)은 엑셀 언어 설정을 따른다. 한국어 엑셀과 같게 맞춘다.
XLSX.SSF.load('yyyy-mm-dd', 14);

// 엑셀 계열 렌더러가 공통으로 쓰는 중간 형태. 라이브러리마다 읽는 방식은 달라도 그리는 코드는 하나다.

export type GridCell = {
  text: string;
  address?: string; // "F12". 칸 고치기에서 누른 칸을 찾는 데 쓴다
  style: Record<string, string>; // CSS 속성 이름(kebab-case) -> 값
  number?: boolean; // 숫자나 날짜. 끝이 잘리면 다른 값으로 읽히므로 다 보일 때까지 열을 넓힌다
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
  colWidths: number[]; // px. 숨긴 열은 0
  rowHeights: number[]; // px. 숨긴 줄은 0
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
// 표를 나눠 그리는 묶음의 줄 수. 이보다 짧은 시트는 나누지 않는다
const CHUNK_ROWS = 100;
// 기본 글꼴 한 줄이 차지하는 높이(px). 더 낮은 줄도 화면에서는 이만큼 커진다
const MIN_ROW_HEIGHT = 23.5;

// 묶음마다 첫 줄 번호. 세로로 병합한 칸이 묶음에 걸치면 병합이 끝나는 곳까지 묶음을 늘린다
export function chunkStarts(cells: (GridCell | null)[][], size = CHUNK_ROWS): number[] {
  const starts = [0];
  let mergedTo = 0; // 여기까지 나온 병합 칸이 끝나는 줄
  cells.forEach((row, r) => {
    if (r - starts[starts.length - 1] >= size && mergedTo <= r) starts.push(r);
    for (const cell of row) if (cell && r + cell.rowSpan > mergedTo) mergedTo = r + cell.rowSpan;
  });
  return starts;
}

// 엑셀은 칸보다 긴 글을 오른쪽 빈칸 위로 넘쳐 보여 준다. 그렇게 쓸 수 있는 폭(px)이다. 넘치면 안 되는 칸은 0.
// beyond 는 마지막 열 오른쪽에 더 쓸 수 있는 폭이다. 줄 끝까지 빈칸일 때만 쓴다
export function spillWidth(row: (GridCell | null)[], c: number, colWidths: number[], beyond = 0): number {
  const cell = row[c];
  if (!cell || cell.text === '' || cell.style['white-space'] || cell.style['text-align'] === 'right') return 0;
  let width = 0;
  let i = c + cell.colSpan;
  for (; i < row.length && row[i]?.text === ''; i++) width += colWidths[i];
  return i < row.length ? width : width + beyond;
}

// 글이 잘리지 않게 넓힌 열 폭과, 마지막 열을 넘친 글이 쓰는 종이 오른쪽 폭
export type ColumnLayout = { colWidths: number[]; overhang: number };
export type MeasureText = (text: string, style: GridCell['style']) => number;

const DEFAULT_FONT_PX = 15; // .sheet-table 의 글자 크기
const CELL_EDGE = 6; // 칸 좌우 안쪽 여백과 테두리
const MIN_TEXT_LIMIT = 600;

// 엑셀 열 폭에서 시작해 글이 잘리는 칸이 있는 열만 넓힌다. 글꼴이 엑셀과 달라 조금씩 모자라는 칸도 여기서 맞는다.
// 숫자는 언제나 다 보이게 한다. 글은 한없이 길 수 있어서 시트 폭만큼까지만 넓히고, 줄이 많은 시트에서는 엑셀처럼 자른다.
// 칸이 수만 개일 수 있어서, 한 글자를 글자 크기만큼으로 넉넉히 어림해도 들어가는 칸은 재지 않는다
export function layoutColumns(sheet: GridSheet, measure: MeasureText, widenText: boolean): ColumnLayout {
  const colWidths = [...sheet.colWidths];
  const limit = Math.max(colWidths.reduce((a, b) => a + b, 0), MIN_TEXT_LIMIT);
  // 칸 오른쪽 끝에서 글이 얼마나 더 나가는지(px)
  const missing = (row: (GridCell | null)[], c: number, beyond: number): number => {
    const cell = row[c];
    if (!cell || cell.text === '' || colWidths[c] === 0 || (cell.style['white-space'] && !cell.number)) return 0;
    let room = spillWidth(row, c, colWidths, beyond) - CELL_EDGE;
    for (let i = c; i < c + cell.colSpan; i++) room += colWidths[i];
    if (cell.text.length * (parseFloat(cell.style['font-size']) || DEFAULT_FONT_PX) <= room) return 0;
    return Math.max(0, Math.ceil(measure(cell.text, cell.style) - room));
  };
  const visible = sheet.cells.filter((_, r) => sheet.rowHeights[r] !== 0);
  for (const row of visible) {
    row.forEach((cell, c) => {
      if (!cell || !(cell.number || widenText)) return;
      const more = missing(row, c, Infinity);
      if (more === 0) return;
      let last = c + cell.colSpan - 1;
      while (last > c && colWidths[last] === 0) last--;
      const wanted = colWidths[last] + more;
      colWidths[last] = cell.number ? wanted : Math.max(colWidths[last], Math.min(wanted, limit));
    });
  }
  let overhang = 0;
  for (const row of visible) {
    row.forEach((cell, c) => {
      // 줄 끝까지 빈칸인 칸만 종이 오른쪽으로 넘칠 수 있다
      if (cell && spillWidth(row, c, colWidths, Infinity) === Infinity) overhang = Math.max(overhang, missing(row, c, 0));
    });
  }
  return { colWidths, overhang: Math.min(overhang, limit) };
}

const fontOf = (style: GridCell['style']) =>
  `${style['font-style'] ?? 'normal'} ${style['font-weight'] ?? 400} ${style['font-size'] ?? `${DEFAULT_FONT_PX}px`} ${style['font-family'] ?? '"맑은 고딕", sans-serif'}`;

// 화면에 쓰는 글꼴로 글 폭을 재는 함수. 글꼴을 먼저 불러와야 다른 글꼴의 폭을 재지 않는다.
// 캔버스는 브라우저에 따라 띄어쓰기 앞뒤 간격을 빼고 재서 화면보다 짧게 나온다. 띄어쓰기가 있으면 칸과 같은 글을 화면 밖에 놓고 잰다.
// 숫자처럼 띄어쓰기가 없으면 캔버스로도 맞고 더 빠르다. 숫자가 수만 개인 시트가 많아서 나눠 둔다.
// 확대가 걸리지 않게 문서 영역 바깥(body)에 둔다. 다 재면 remove 로 치운다
async function textMeasurer(sheet: GridSheet): Promise<{ measure: MeasureText; remove: () => void }> {
  const fonts = new Set<string>();
  const styles = new Set<GridCell['style']>();
  for (const row of sheet.cells) for (const cell of row) if (cell && cell.text !== '') styles.add(cell.style);
  for (const style of styles) fonts.add(fontOf(style));
  await Promise.all([...fonts].map((font) => document.fonts.load(font, '가A1')));
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;contain:strict;visibility:hidden';
  const probe = document.createElement('span');
  host.appendChild(probe);
  document.body.appendChild(host);
  const context = document.createElement('canvas').getContext('2d');
  // 기본값은 글자 폭을 반올림해서 화면보다 짧게 나올 때가 있다
  if (context) context.textRendering = 'geometricPrecision';
  let current = '';
  const measure: MeasureText = (text, style) => {
    const font = fontOf(style);
    if (font !== current) {
      probe.style.cssText = `position:absolute;white-space:nowrap;font:${font}`;
      if (context) context.font = font;
      current = font;
    }
    if (context && !/\s/.test(text)) return context.measureText(text).width;
    probe.textContent = text;
    return probe.getBoundingClientRect().width;
  };
  return { measure, remove: () => host.remove() };
}

export async function renderGrid(source: GridSheet, container: HTMLElement): Promise<HTMLElement> {
  // 표를 나눠 그리는 큰 시트에서는 글에 맞춰 열을 넓히지 않는다
  const starts = chunkStarts(source.cells);
  const { measure, remove } = await textMeasurer(source);
  const { colWidths, overhang } = layoutColumns(source, measure, starts.length === 1);
  remove();
  const sheet: GridSheet = { ...source, colWidths };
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
  const tableWidth = `${colWidths.reduce((a, b) => a + b, 0)}px`;

  const cssOf = cssWriter();
  starts.forEach((from, i) => {
    const to = starts[i + 1] ?? sheet.cells.length;
    const table = renderRows(sheet, from, to, cssOf, overhang);
    // 표 폭을 정해 주면 브라우저가 글 길이에 맞춰 열을 바꾸지 않는다. 나눠 그린 표끼리도 열이 맞는다
    table.style.width = tableWidth;
    if (starts.length === 1) {
      table.style.marginRight = `${overhang}px`;
      paper.appendChild(table);
      return;
    }
    // 줄이 수천 개면 표 전체를 배치하는 데 몇 초가 걸린다. 화면 밖 묶음은 브라우저가 배치를 미루게 한다
    const chunk = document.createElement('div');
    chunk.className = 'sheet-chunk';
    const height = sheet.rowHeights.slice(from, to).reduce((sum, h) => sum + (h === 0 ? 0 : Math.max(h, MIN_ROW_HEIGHT)), 0);
    chunk.style.containIntrinsicSize = `auto ${tableWidth} auto ${height}px`;
    // 묶음 밖은 그려지지 않으므로 넘친 글이 쓸 폭을 묶음 안에 둔다
    chunk.style.paddingRight = `${overhang}px`;
    chunk.appendChild(table);
    paper.appendChild(chunk);
  });

  for (const img of sheet.images) {
    const el = document.createElement('img');
    el.src = img.src;
    // 그림 왼쪽에 있는 열이 넓어진 만큼 그림도 옮긴다
    let shift = 0;
    let edge = 0;
    source.colWidths.forEach((w, i) => {
      edge += w;
      if (edge <= img.left) shift += colWidths[i] - w;
    });
    Object.assign(el.style, {
      position: 'absolute', left: `${img.left + shift}px`, top: `${img.top}px`,
      width: `${img.width}px`, height: `${img.height}px`,
    });
    paper.appendChild(el);
  }
  section.appendChild(paper);
  container.appendChild(section);
  return section;
}

// 서식 객체 -> CSS 글. 브라우저가 해석한 글을 같은 서식의 칸에 그대로 다시 쓴다
function cssWriter(): (style: GridCell['style']) => string {
  const known = new Map<GridCell['style'], string>();
  return (style) => {
    let css = known.get(style);
    if (css === undefined) {
      const probe = document.createElement('td');
      for (const [k, v] of Object.entries(style)) probe.style.setProperty(k, v);
      css = probe.style.cssText;
      known.set(style, css);
    }
    return css;
  };
}

// from 부터 to 앞까지의 줄을 표 하나로 그린다
function renderRows(
  sheet: GridSheet, from: number, to: number, cssOf: (style: GridCell['style']) => string, overhang: number,
): HTMLTableElement {
  const table = document.createElement('table');
  table.className = 'sheet-table';
  const colgroup = document.createElement('colgroup');
  for (const w of sheet.colWidths) {
    const col = document.createElement('col');
    col.style.width = `${w}px`;
    colgroup.appendChild(col);
  }
  table.appendChild(colgroup);

  sheet.cells.slice(from, to).forEach((row, i) => {
    const tr = document.createElement('tr');
    tr.style.height = `${sheet.rowHeights[from + i]}px`;
    // 숨긴 줄. 높이만 0으로 주면 글 높이만큼 보인다
    if (sheet.rowHeights[from + i] === 0) tr.style.visibility = 'collapse';
    row.forEach((cell, c) => {
      if (!cell) return;
      const td = document.createElement('td');
      td.textContent = cell.text;
      if (cell.address) td.dataset.cell = cell.address;
      if (cell.rowSpan > 1) td.rowSpan = cell.rowSpan;
      if (cell.colSpan > 1) td.colSpan = cell.colSpan;
      td.style.cssText = cssOf(cell.style);
      const room = sheet.colWidths[c] === 0 ? 0 : spillWidth(row, c, sheet.colWidths, overhang);
      if (room > 0) {
        td.style.overflow = 'clip';
        td.style.setProperty('overflow-clip-margin', `${room}px`);
      }
      tr.appendChild(td);
    });
    table.appendChild(tr);
  });
  return table;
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
