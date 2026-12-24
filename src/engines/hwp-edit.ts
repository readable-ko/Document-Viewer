// 한글(.hwp) 문단 고치기. 원본을 rhwp 로 열어 문단 글자만 바꾸고 .hwp 로 다시 저장한다.
// 문단 전체의 새 글자를 받아 앞뒤 같은 부분은 두고 가운데만 바꾼다.
// 통째로 지우고 넣으면 서식이 섞인 문단("1지망(지역)", 13pt 굵게 + 11pt)에서 앞 서식이 사라진다.
// rhwp WASM 초기화는 부르는 쪽이 먼저 한다(브라우저는 hwp.ts 의 readyHwp, 시험은 wasm 파일에서 직접).
import { HwpDocument } from '@rhwp/core';
import { readCfbStream } from './cfb.ts';
import { middleChange, type ListedPara, type ParaForEdit } from './para-edit.ts';

export type HwpCellStep = { controlIndex: number; cellIndex: number; cellParaIndex: number };
// 고칠 문단의 자리. 본문 문단이거나 표 칸 안의 문단이다. 표 안의 표는 경로가 길어진다
export type HwpParaRef =
  | { kind: 'body'; section: number; para: number }
  | { kind: 'cell'; section: number; parentPara: number; path: [HwpCellStep, ...HwpCellStep[]] };
// 문단 전체의 새 글자. \n 은 같은 문단 안의 줄 나눔이 되어 문단 번호가 바뀌지 않는다
export type HwpEdit = { at: HwpParaRef; text: string };
// 쪽 위의 사각형. 단위는 rhwp 쪽 좌표(px, A4 폭 793.7)
export type HwpMark = { page: number; x: number; y: number; width: number; height: number };
export type HwpHit = { at: HwpParaRef; para: ParaForEdit; marks: HwpMark[] };
export type HwpEditResult = {
  bytes: Uint8Array;
  changed: HwpParaRef[];
  marks: HwpMark[]; // 고친 문단 자리. 고친 뒤 배치 기준
  pagesBefore: number;
  pagesAfter: number;
};

// 문단 안에 있어도 글자만 바꾸는 데 문제가 없는 컨트롤: 구역 정의, 단 정의, 꼬리말, 새 번호 지정.
// 그 밖의 컨트롤(표, 그림, 수식, 도형 등)이 든 문단은 막는다. 입력 칸에는 개체가 보이지 않아서
// 고친 뒤 개체가 어디로 가는지 사용자가 알 수 없다. 고친 파일을 한컴에서 열어 확인한 것만 이 목록에 넣는다
const HARMLESS_CONTROLS: ReadonlySet<string> = new Set(['secd', 'cold', 'foot', 'nwno']);

type Rect = { pageIndex: number; x: number; y: number; width: number; height: number };
type CursorRect = { pageIndex: number; x: number; y: number; height: number; cellBounds?: { x: number; y: number; w: number; h: number } };
type Control = { ctrlId: string; list: number; para: number };
type CursorList = {
  listId: number; isCell: boolean; hostListId: number; sectionIndex: number; hostPara: number; controlIndex: number; cellIndex: number;
  paraCount: number; row: number; col: number;
};

// rhwp 는 JSON 문자열을 돌려준다
const parse = <T>(json: string): T => JSON.parse(json) as T;

// 편집 함수는 {"ok":false,...} 를 돌려주거나 예외를 던진다
function ok(json: string): void {
  const r = parse<{ ok?: boolean; error?: string; reason?: string }>(json);
  if (r.ok === false) throw new Error(r.error ?? r.reason ?? '글자를 바꾸지 못했어요');
}

// 배포용(읽기 전용) 문서인지. FileHeader 스트림 36바이트째 속성 값의 2번 비트다(HWP 5.0).
// rhwp 는 배포용 문서도 고쳐서 내보내는데, 그러면 잠금이 풀린 일반 문서가 된다. 보낸 쪽이 잠근 문서라 막는다
function isReadOnly(bytes: Uint8Array): boolean {
  const header = readCfbStream(bytes, 'FileHeader');
  if (!header || header.length < 40) return false;
  return (new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(36, true) & 0b100) !== 0;
}

const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

// hitTest 결과 -> 문단 자리. 칸이면 cellPath 가 붙어 온다
function parseHit(json: string): HwpParaRef | null {
  const hit: unknown = JSON.parse(json);
  if (!isRecord(hit) || !isIndex(hit.sectionIndex)) return null;
  const section = hit.sectionIndex;
  if (!Array.isArray(hit.cellPath) || hit.cellPath.length === 0) {
    return isIndex(hit.paragraphIndex) ? { kind: 'body', section, para: hit.paragraphIndex } : null;
  }
  if (!isIndex(hit.parentParaIndex)) return null;
  const steps: HwpCellStep[] = [];
  for (const s of hit.cellPath as unknown[]) {
    if (!isRecord(s) || !isIndex(s.controlIndex) || !isIndex(s.cellIndex) || !isIndex(s.cellParaIndex)) return null;
    steps.push({ controlIndex: s.controlIndex, cellIndex: s.cellIndex, cellParaIndex: s.cellParaIndex });
  }
  const [first, ...rest] = steps;
  return { kind: 'cell', section, parentPara: hit.parentParaIndex, path: [first, ...rest] };
}

const refKey = (at: HwpParaRef) =>
  at.kind === 'body'
    ? `b${at.section}:${at.para}`
    : `c${at.section}:${at.parentPara}:${at.path.map((s) => `${s.controlIndex}.${s.cellIndex}.${s.cellParaIndex}`).join('/')}`;

// rhwp 컨트롤 목록은 자리를 (list, para) 로 준다. 본문은 list 0 이고 para 는 구역을 이어 센 번호다.
// 표 칸은 칸마다 list 가 따로 있고, 커서 모델이 그 list 가 어느 문단의 몇 번째 표, 몇 번째 칸인지 알려 준다
function listPlace(doc: HwpDocument, at: HwpParaRef): { list: number; para: number } | null {
  if (at.kind === 'body') {
    const start = parse<number[]>(doc.getSectionStarts())[at.section];
    return start === undefined ? null : { list: 0, para: start + at.para };
  }
  const { lists } = parse<{ lists: CursorList[] }>(doc.getCursorModel());
  let list = 0;
  let para = at.parentPara;
  for (const step of at.path) {
    const cell = lists.find((l) =>
      l.isCell && l.hostListId === list && l.sectionIndex === at.section && l.hostPara === para
      && l.controlIndex === step.controlIndex && l.cellIndex === step.cellIndex);
    if (!cell) return null;
    list = cell.listId;
    para = step.cellParaIndex;
  }
  return { list, para };
}

function hasObject(doc: HwpDocument, at: HwpParaRef): boolean {
  const place = listPlace(doc, at);
  // 자리를 찾지 못하면 개체가 있는지 알 수 없으니 막는다
  return !place || objectPlaces(doc).has(`${place.list}:${place.para}`);
}

// 고치지 못하게 막는 개체가 든 문단의 "list:para"
const objectPlaces = (doc: HwpDocument): Set<string> =>
  new Set(parse<Control[]>(doc.getControls()).filter((c) => !HARMLESS_CONTROLS.has(c.ctrlId)).map((c) => `${c.list}:${c.para}`));

// 줄마다 나온 사각형을 쪽마다 하나로 묶는다
function boxes(json: string): HwpMark[] {
  const byPage = new Map<number, HwpMark>();
  for (const r of parse<Rect[]>(json)) {
    const m = byPage.get(r.pageIndex);
    if (!m) {
      byPage.set(r.pageIndex, { page: r.pageIndex, x: r.x, y: r.y, width: r.width, height: r.height });
      continue;
    }
    const right = Math.max(m.x + m.width, r.x + r.width);
    const bottom = Math.max(m.y + m.height, r.y + r.height);
    m.x = Math.min(m.x, r.x);
    m.y = Math.min(m.y, r.y);
    m.width = right - m.x;
    m.height = bottom - m.y;
  }
  return [...byPage.values()];
}

// 본문 문단과 칸 문단의 차이는 여기 한 곳에만 둔다. 모두 글자 좌표(개체는 세지 않음)를 쓴다
type Para = { text: () => string; replace: (offset: number, count: number, text: string) => void; marks: () => HwpMark[] };

function paraAt(doc: HwpDocument, at: HwpParaRef): Para {
  if (at.kind === 'body') {
    const { section: s, para: p } = at;
    const length = () => doc.getParagraphLength(s, p);
    return {
      text: () => doc.getTextRange(s, p, 0, length()),
      replace: (offset, count, text) => ok(doc.replaceText(s, p, offset, count, text)),
      marks: () => {
        const len = length();
        if (len > 0) return boxes(doc.getSelectionRects(s, p, 0, p, len));
        // 빈 문단은 그 줄을 본문 오른쪽 끝까지 표시한다
        const c = parse<CursorRect>(doc.getCursorRect(s, p, 0));
        const { bodyRight } = parse<{ bodyRight: number }>(doc.getPageInfo(c.pageIndex));
        return [{ page: c.pageIndex, x: c.x, y: c.y, width: Math.max(bodyRight - c.x, c.height), height: c.height }];
      },
    };
  }
  const { section: s, parentPara: pp } = at;
  const path = JSON.stringify(at.path);
  const cellPara = at.path[at.path.length - 1].cellParaIndex;
  const length = () => doc.getCellParagraphLengthByPath(s, pp, path);
  return {
    text: () => doc.getTextInCellByPath(s, pp, path, 0, length()),
    // replaceTextAtCellCaretByPath 는 글자처럼 취급한 개체를 한 자리로 세는 커서 좌표를 쓴다.
    // 읽을 때와 같은 글자 좌표를 쓰는 지우기와 넣기로 나눠 부른다
    replace: (offset, count, text) => {
      if (count > 0) ok(doc.deleteTextInCellByPath(s, pp, path, offset, count));
      if (text) ok(doc.insertTextInCellByPath(s, pp, path, offset, text));
    },
    marks: () => {
      const len = length();
      if (len > 0) return boxes(doc.getSelectionRectsInCellByPath(s, pp, path, cellPara, 0, cellPara, len));
      // 빈 칸은 칸 전체를 표시한다
      const c = parse<CursorRect>(doc.getCursorRectByPath(s, pp, path, 0));
      const b = c.cellBounds;
      return [b
        ? { page: c.pageIndex, x: b.x, y: b.y, width: b.w, height: b.h }
        : { page: c.pageIndex, x: c.x, y: c.y, width: c.height, height: c.height }];
    },
  };
}

// 누른 자리(쪽 번호, 쪽 좌표)의 문단. 여백을 눌러도 가장 가까운 문단이 잡힌다
export function hitParagraph(bytes: Uint8Array, page: number, x: number, y: number): HwpHit | null {
  const readOnly = isReadOnly(bytes);
  const doc = new HwpDocument(bytes);
  try {
    const at = parseHit(doc.hitTest(page, x, y));
    if (!at) return null;
    const para = paraAt(doc, at);
    const marks = para.marks();
    if (readOnly) return { at, para: { editable: false, reason: 'read-only' }, marks };
    if (hasObject(doc, at)) return { at, para: { editable: false, reason: 'object' }, marks };
    return { at, para: { editable: true, text: para.text() }, marks };
  } finally {
    doc.free();
  }
}

// 자리로 문단을 찾아 고칠 글자를 준다
export function readHwpParagraph(bytes: Uint8Array, at: HwpParaRef): ParaForEdit {
  if (isReadOnly(bytes)) return { editable: false, reason: 'read-only' };
  const doc = new HwpDocument(bytes);
  try {
    return hasObject(doc, at) ? { editable: false, reason: 'object' } : { editable: true, text: paraAt(doc, at).text() };
  } finally {
    doc.free();
  }
}

// 본문과 표 칸의 문단 전부를 읽는 순서로 준다. 잠근 문서면 null. 글상자, 머리말, 각주 안의 글은 없다.
// 표는 그 표가 든 본문 문단 바로 뒤에 줄, 칸 순서로 나온다
export function listHwpParagraphs(bytes: Uint8Array): ListedPara<HwpParaRef>[] | null {
  if (isReadOnly(bytes)) return null;
  const doc = new HwpDocument(bytes);
  try {
    const cells = parse<{ lists: CursorList[] }>(doc.getCursorModel()).lists.filter((l) => l.isCell);
    const sectionStarts = parse<number[]>(doc.getSectionStarts());
    const objects = objectPlaces(doc);
    const found: ListedPara<HwpParaRef>[] = [];
    let rowCount = 0;

    // list 의 para 번째 문단에 든 표의 칸들
    const walkTables = (section: number, parentPara: number, list: number, para: number, path: HwpCellStep[]) => {
      const inside = cells
        .filter((c) => c.sectionIndex === section && c.hostListId === list && c.hostPara === para)
        .sort((a, b) => a.controlIndex - b.controlIndex || a.row - b.row || a.col - b.col);
      let last = '';
      let row = -1;
      for (const c of inside) {
        const line = `${c.controlIndex}:${c.row}`;
        if (line !== last) row = rowCount++;
        last = line;
        for (let i = 0; i < c.paraCount; i++) {
          const step = { controlIndex: c.controlIndex, cellIndex: c.cellIndex, cellParaIndex: i };
          const full: [HwpCellStep, ...HwpCellStep[]] = path.length ? [path[0], ...path.slice(1), step] : [step];
          const at: HwpParaRef = { kind: 'cell', section, parentPara, path: full };
          found.push({ at, text: paraAt(doc, at).text(), editable: !objects.has(`${c.listId}:${i}`), cell: { row, col: c.col } });
          walkTables(section, parentPara, c.listId, i, full);
        }
      }
    };

    sectionStarts.forEach((start, section) => {
      for (let para = 0; para < doc.getParagraphCount(section); para++) {
        const at: HwpParaRef = { kind: 'body', section, para };
        found.push({ at, text: paraAt(doc, at).text(), editable: !objects.has(`0:${start + para}`) });
        walkTables(section, para, 0, para, []);
      }
    });
    return found;
  } finally {
    doc.free();
  }
}

// 항상 원본에서 시작해 edits 전체를 다시 적용한다(멱등). 되돌리기는 마지막 edit 을 빼고 다시 부르면 된다.
export function applyHwpEdits(original: Uint8Array, edits: HwpEdit[]): HwpEditResult {
  if (isReadOnly(original)) throw new Error('보낸 곳에서 고치지 못하게 잠근 문서예요');
  const doc = new HwpDocument(original);
  try {
    const pagesBefore = doc.pageCount();
    // 같은 문단을 여러 번 고쳤으면 마지막 글자만 남는다
    const last = new Map<string, HwpEdit>();
    for (const edit of edits) last.set(refKey(edit.at), edit);
    for (const { at, text } of last.values()) {
      if (hasObject(doc, at)) throw new Error('표나 그림이 함께 든 문단은 고칠 수 없어요');
      const para = paraAt(doc, at);
      const change = middleChange(para.text(), text);
      if (change.count > 0 || change.text) para.replace(change.offset, change.count, change.text);
      // 엉뚱한 자리를 바꿔도 손실 보고는 0일 수 있다. 다시 읽어 맞는지 본다
      if (para.text() !== text) throw new Error('글자를 바꾸지 못했어요');
    }
    const changed = [...last.values()].map((e) => e.at);
    const pagesAfter = doc.pageCount();
    const marks = changed.flatMap((at) => paraAt(doc, at).marks());
    const saved = doc.exportHwpWithReport();
    try {
      const loss = parse<{ count: number }>(saved.contentLoss());
      if (loss.count > 0) throw new Error(`저장하면 내용 ${loss.count}곳이 빠져서 저장하지 않았어요`);
      return { bytes: saved.takeBytes(), changed, marks, pagesBefore, pagesAfter };
    } finally {
      saved.free();
    }
  } finally {
    doc.free();
  }
}
