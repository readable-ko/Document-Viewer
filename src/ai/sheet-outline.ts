import { inputText, parseCellText } from '../app/cell-input.ts';
import { decodeCell, encodeCol } from '../engines/sheet/grid.ts';
import { listSheets, readCellForEdit, type CellEdit, type ListedSheet } from '../engines/sheet/edit.ts';
import { fromLine, NO_SUCH_SPOT, toLine, withinLimit, type Outline, type Spot } from './outline.ts';

const ONE_SHEET = '엑셀 문서다. 한 줄이 시트의 한 줄이고 칸은 탭으로 나뉜다. 자리는 칸 주소로 답한다(예: B2).';
const MANY_SHEETS = `엑셀 문서다. "[1] 이름" 은 시트 번호와 이름이고, 그 아래는 한 줄이 시트의 한 줄이다. 칸은 탭으로 나뉜다.
자리는 "시트번호!칸" 으로 답한다(예: 1!B2).`;
const CELLS = `글이 없는 칸은 빈 칸이고, 빈 칸에도 넣을 수 있다.
숫자는 쉼표, 단위, % 없이 적는다. 숫자가 있던 칸에도 사용자가 말하면 "협의" 같은 글을 넣을 수 있다. 0.1 처럼 적힌 비율은 10% 를 뜻한다. 날짜는 2026-03-11 처럼 적는다.`;

// 쓰인 범위 바깥에 새로 적을 수 있는 거리. 표 아래에 줄을 더하는 정도만 받는다
const EXTRA_ROWS = 20;
const EXTRA_COLS = 3;

type Box = { from: { r: number; c: number }; to: { r: number; c: number } };
type Page = { name: string; hiddenRows: Set<number>; hiddenCols: ListedSheet['hiddenCols']; merges: Box[]; end: { r: number; c: number }; filled: Set<string> };

const isHiddenCol = (cols: ListedSheet['hiddenCols'], c: number) => cols.some((x) => c >= x.from && c <= x.to);

function toBox(ref: string): Box {
  const [a, b = a] = ref.split(':');
  return { from: decodeCell(a), to: decodeCell(b) };
}

// 숨긴 시트, 줄, 열은 빼고 보낸다. 사용자가 보지 못하는 원가 같은 값이 새어 나가거나 모르게 바뀌면 안 된다
// 시트가 하나면 번호를 쓰지 않는다. 쓰게 하면 AI 가 표의 번호와 헷갈리거나 빼먹는다(2026-12-24 시험)
export async function outlineSheets(bytes: Uint8Array): Promise<Outline<CellEdit>> {
  const pages: Page[] = [];
  const lines: string[] = [];
  for (const sheet of await listSheets(bytes)) {
    if (sheet.hidden) continue;
    const page: Page = {
      name: sheet.name, hiddenRows: new Set(), hiddenCols: sheet.hiddenCols, merges: sheet.merges.map(toBox), end: { r: 0, c: 0 }, filled: new Set(),
    };
    pages.push(page);
    lines.push(`[${pages.length}] ${toLine(sheet.name)}`);
    for (const { row, hidden, cells } of sheet.rows) {
      if (hidden) page.hiddenRows.add(row - 1);
      const shown: string[] = [];
      for (const { cell, input, date, formula } of cells) {
        const { r, c } = decodeCell(cell);
        page.end = { r: Math.max(page.end.r, r), c: Math.max(page.end.c, c) };
        page.filled.add(cell);
        if (hidden || isHiddenCol(sheet.hiddenCols, c)) continue;
        shown.push(`${cell}${formula ? '=' : ':'}${toLine(inputText(input, date)).replaceAll('\t', ' ')}`);
      }
      if (shown.length > 0) lines.push(shown.join('\t'));
    }
  }

  const single = pages.length === 1;
  if (single) lines.shift();

  const find = async (id: string): Promise<Spot<CellEdit>> => {
    const m = /^(?:(\d+)!)?([A-Z]{1,3})([1-9]\d*)$/.exec(id.trim().toUpperCase());
    const no = m?.[1] ?? (single ? '1' : undefined);
    const page = pages[Number(no) - 1];
    if (!m || !page) return NO_SUCH_SPOT;
    let cell = `${m[2]}${m[3]}`;
    const { r, c } = decodeCell(cell);
    if (r > page.end.r + EXTRA_ROWS || c > page.end.c + EXTRA_COLS) return NO_SUCH_SPOT;
    if (page.hiddenRows.has(r) || isHiddenCol(page.hiddenCols, c)) return { editable: false, reason: '숨겨진 칸이에요' };

    // 합친 칸은 왼쪽 위 칸의 값만 보인다. 그 칸이 비어 있으면 거기에 넣고, 차 있으면 덮어쓰지 않는다
    const merged = page.merges.find(({ from, to }) => r >= from.r && r <= to.r && c >= from.c && c <= to.c);
    if (merged) {
      const head = `${encodeCol(merged.from.c)}${merged.from.r + 1}`;
      if (head !== cell && page.filled.has(head)) return { editable: false, reason: `${head} 와 합친 칸이에요` };
      cell = head;
    }

    const at = { sheet: page.name, cell };
    const target = await readCellForEdit(bytes, at);
    if (!target.editable) return { editable: false, reason: target.reason === 'formula' ? '수식이 든 칸이라 고칠 수 없어요' : NO_SUCH_SPOT.reason };
    const { input: current, date } = target;
    const before = inputText(current, date);
    return {
      editable: true,
      id: single ? cell : `${no}!${cell}`,
      before,
      change: (text) => {
        const input = parseCellText(fromLine(text, before), current, date);
        const after = inputText(input, date);
        // "15%" 나 "1500원" 이 글자로 들어가면 합계에서 빠진다. "협의" 같은 말은 받는다
        if (current.kind === 'number' && input.kind === 'text' && /\d/.test(after)) return { problem: `숫자 칸에 "${after}" 를 넣을 수 없어요` };
        return { after, edit: { at, input } };
      },
    };
  };
  return { layout: `${single ? ONE_SHEET : MANY_SHEETS}\n${CELLS}`, text: withinLimit(lines.join('\n')), find };
}
