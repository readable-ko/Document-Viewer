import { inputText, parseCellText } from '../app/cell-input.ts';
import { decodeCell, encodeCol } from '../engines/sheet/grid.ts';
import { listSheets, openCells, type CellEdit, type ListedSheet } from '../engines/sheet/edit.ts';
import { hasAdjustableNumber, mentionsSheet, replaceNumbers } from '../engines/sheet/formula-numbers.ts';
import { EXTERNAL } from '../engines/sheet/recalc.ts';
import { fromLine, NO_SUCH_SPOT, toLine, withinLimit, type Outline, type Spot } from './outline.ts';

const ONE_SHEET = '엑셀 문서다. 한 줄이 시트의 한 줄이고 칸은 탭으로 나뉜다. 자리는 칸 주소로 답한다(예: B2).';
const MANY_SHEETS = `엑셀 문서다. "[1] 이름" 은 시트 번호와 이름이고, 그 아래는 한 줄이 시트의 한 줄이다. 칸은 탭으로 나뉜다.
자리는 "시트번호!칸" 이다(예: 2!B7). 문서에 적힌 자리를 그대로 옮겨 답한다.`;
const CELLS = `글이 없는 칸은 빈 칸이고, 빈 칸에도 넣을 수 있다.
숫자는 쉼표, 단위, % 없이 적는다. 숫자가 있던 칸에도 사용자가 말하면 "협의" 같은 글을 넣을 수 있다. 0.1 처럼 적힌 비율은 10% 를 뜻한다. 날짜는 2026-03-11 처럼 적는다.`;
// 수식이 보이는 문서에만 붙인다. 다른 문서의 설명이 달라지면 정확도를 다시 재야 한다
const FORMULAS = `"=" 로 적힌 칸의 값은 계산되어 나온 것이라 고칠 수 없다. 사용자가 그 값을 바꾸라고 하면 다른 칸을 대신 고치지 말고 되묻는다.
다만 "자리=값 {=수식}" 처럼 수식이 함께 적힌 칸은 그 수식 안의 숫자를 바꿀 수 있다. 이때 text 에는 "=" 로 시작하는 수식 전체를 적는다. 숫자 말고는 그대로 옮긴다.
사용자가 세율이나 할인율처럼 수식 안에 있는 숫자를 말하면 이 수식을 고친다. 10% 는 수식에 10%, 0.1, 1.1 로 적혀 있을 수 있고, 12% 로 바꾸면 12%, 0.12, 1.12 가 된다. "세율 1.2배" 는 10% 를 12% 로 바꾸라는 말이다. 같은 비율이 든 수식은 빠짐없이 모두 바꾼다.`;

// 쓰인 범위 바깥에 새로 적을 수 있는 거리. 표 아래에 줄을 더하는 정도만 받는다
const EXTRA_ROWS = 20;
const EXTRA_COLS = 3;

type Box = { from: { r: number; c: number }; to: { r: number; c: number } };
type Page = { name: string; hiddenRows: Set<number>; hiddenCols: ListedSheet['hiddenCols']; merges: Box[]; printArea?: Box; end: { r: number; c: number }; filled: Set<string>; formulas: Map<string, string>; labels: Map<number, { cell: string; text: string }> };

// 줄의 이름(첫 글자 칸)과 그 줄에서 고칠 수 있는 칸 하나
type Item = { id: string; label: string; before: string; column: string };
// 이름 앞의 "①", "(1)", "2.", "가." 같은 번호와 띄어쓰기를 뺀다. 번호는 줄마다 달라서 같은 이름을 찾는 데 방해가 된다
const nameOf = (text: string) => text.replace(/^(?:\s|[\u2460-\u24ff]|\(?\d+[.)]|[가나다라마바사아자차카타파하][.)](?=\s))+/, '').replace(/\s+/g, '');

const inBox = ({ from, to }: Box, r: number, c: number) => r >= from.r && r <= to.r && c >= from.c && c <= to.c;
const oneCell = (text: string) => toLine(text).replaceAll('\t', ' ');
const isHiddenCol = (cols: ListedSheet['hiddenCols'], c: number) => cols.some((x) => c >= x.from && c <= x.to);

function toBox(ref: string): Box {
  const [a, b = a] = ref.split(':');
  return { from: decodeCell(a), to: decodeCell(b) };
}

// 숨긴 시트, 줄, 열과 인쇄 영역 바깥은 빼고 보낸다. 사용자가 보지 못하는 원가 같은 값이 새어 나가거나 모르게 바뀌면 안 된다
// 시트가 하나면 번호를 쓰지 않고, 여럿이면 칸마다 붙인다. 시트 이름 옆에만 적으면 AI 가 번호를 틀리거나 빼먹는다(2026-12-24 시험)
export async function outlineSheets(bytes: Uint8Array): Promise<Outline<CellEdit>> {
  const listed = await listSheets(bytes);
  const visible = listed.filter((sheet) => !sheet.hidden);
  const hiddenNames = listed.filter((sheet) => sheet.hidden).map((sheet) => sheet.name.toLowerCase());
  const single = visible.length === 1;
  const pages: Page[] = [];
  const lines: string[] = [];
  const items: Item[] = [];
  for (const sheet of visible) {
    const page: Page = {
      name: sheet.name, hiddenRows: new Set(), hiddenCols: sheet.hiddenCols, merges: sheet.merges.map(toBox), printArea: sheet.printArea ? toBox(sheet.printArea) : undefined, end: { r: 0, c: 0 }, filled: new Set(), formulas: new Map(), labels: new Map(),
    };
    pages.push(page);
    const prefix = single ? '' : `${pages.length}!`;
    if (!single) lines.push(`[${pages.length}] ${toLine(sheet.name)}`);
    for (const { row, hidden, cells } of sheet.rows) {
      if (hidden) page.hiddenRows.add(row - 1);
      const shown: string[] = [];
      let label = '';
      for (const { cell, input, date, formula } of cells) {
        const { r, c } = decodeCell(cell);
        page.end = { r: Math.max(page.end.r, r), c: Math.max(page.end.c, c) };
        page.filled.add(cell);
        if (hidden || isHiddenCol(sheet.hiddenCols, c) || (page.printArea && !inBox(page.printArea, r, c))) continue;
        const text = inputText(input, date);
        const rate = formula && hasAdjustableNumber(formula) && !EXTERNAL.test(formula) && !mentionsSheet(formula, hiddenNames) ? formula : undefined;
        if (rate) page.formulas.set(cell, rate);
        shown.push(`${prefix}${cell}${formula === undefined ? ':' : '='}${oneCell(text)}${rate ? ` {${oneCell(rate)}}` : ''}`);
        if (!label && input.kind === 'text') {
          label = nameOf(text);
          if (label) page.labels.set(r, { cell, text: text.trim() });
        }
        else if (label && formula === undefined) items.push({ id: `${prefix}${cell}`, column: `${prefix}${c}`, label, before: text });
      }
      if (shown.length > 0) lines.push(shown.join('\t'));
    }
  }

  const readCell = await openCells(bytes);
  const find = async (id: string): Promise<Spot<CellEdit>> => {
    const m = /^(?:(\d+)!)?([A-Z]{1,3})([1-9]\d*)$/.exec(id.trim().toUpperCase());
    const no = m?.[1] ?? (single ? '1' : undefined);
    const page = pages[Number(no) - 1];
    if (!m || !page) return NO_SUCH_SPOT;
    let cell = `${m[2]}${m[3]}`;
    const { r, c } = decodeCell(cell);
    if (r > page.end.r + EXTRA_ROWS || c > page.end.c + EXTRA_COLS) return NO_SUCH_SPOT;
    if (page.hiddenRows.has(r) || isHiddenCol(page.hiddenCols, c)) return { editable: false, reason: '숨겨진 칸이에요' };
    if (page.printArea && !inBox(page.printArea, r, c)) return { editable: false, reason: '인쇄 영역 밖이라 화면에 보이지 않는 칸이에요' };

    // 합친 칸은 왼쪽 위 칸의 값만 보인다. 그 칸이 비어 있으면 거기에 넣고, 차 있으면 덮어쓰지 않는다
    const merged = page.merges.find((box) => inBox(box, r, c));
    if (merged) {
      const head = `${encodeCol(merged.from.c)}${merged.from.r + 1}`;
      if (head !== cell && page.filled.has(head)) return { editable: false, reason: `${head} 와 합친 칸이에요` };
      cell = head;
    }

    const at = { sheet: page.name, cell };
    const name = page.labels.get(decodeCell(cell).r);
    const spot = {
      editable: true as const,
      id: single ? cell : `${no}!${cell}`,
      place: single ? `${cell} 칸` : `${page.name} ${cell} 칸`,
      label: name && name.cell !== cell ? name.text : '',
    };
    const formula = page.formulas.get(cell);
    if (formula) {
      return {
        ...spot,
        place: `${spot.place}의 수식`,
        before: formula,
        shown: formula,
        change: (text) => {
          const after = replaceNumbers(formula, fromLine(text, formula));
          return after === undefined ? { problem: '수식은 숫자만 바꿀 수 있어요' } : { after, shown: after, edit: { at, formula: after } };
        },
      };
    }
    const { cell: target, show } = await readCell(at);
    if (!target.editable) return { editable: false, reason: target.reason === 'formula' ? '수식이 든 칸이라 고칠 수 없어요' : NO_SUCH_SPOT.reason };
    const { input: current, date } = target;
    const before = inputText(current, date);
    return {
      ...spot,
      before,
      shown: show(current),
      change: (text) => {
        const input = parseCellText(fromLine(text, before), current, date);
        const after = inputText(input, date);
        // "15%" 나 "1500원" 이 글자로 들어가면 합계에서 빠진다. "협의" 같은 말은 받는다
        const numberToText = current.kind === 'number' && input.kind === 'text';
        if (numberToText && /\d/.test(after)) return { problem: `숫자 칸에 "${after}" 를 넣을 수 없어요` };
        return { after, shown: show(input), ...(numberToText && { warning: '숫자 칸에 글자를 넣어요. 합계에서 빠지거나 오류가 나올 수 있어요.' }), edit: { at, input } };
      },
    };
  };
  const similar = (changed: string[]) => {
    const done = new Set(changed);
    const key = (x: Item) => JSON.stringify([x.column, x.label, x.before]);
    const wanted = new Map(items.filter((x) => done.has(x.id)).map((x) => [key(x), x.id]));
    return items.flatMap((x) => {
      const like = wanted.get(key(x));
      return done.has(x.id) || !like ? [] : [{ id: x.id, like }];
    });
  };
  const sameName = (changed: string[]) => {
    const done = new Set(changed);
    const edited = items.filter((x) => done.has(x.id));
    return items.filter((x) => {
      const group = edited.filter((y) => y.column === x.column && y.label === x.label);
      return !done.has(x.id) && group.length > 1 && group.every((y) => y.before !== x.before);
    }).map((x) => x.id);
  };
  const layout = [single ? ONE_SHEET : MANY_SHEETS, CELLS, ...(pages.some((page) => page.formulas.size > 0) ? [FORMULAS] : [])].join('\n');
  return { layout, text: withinLimit(lines.join('\n')), find, similar, sameName };
}
