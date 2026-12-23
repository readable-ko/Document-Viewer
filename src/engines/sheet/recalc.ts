// 고친 통합문서의 수식을 다시 계산한다. ExcelJS 는 읽기만 하고(값과 수식, 공유 수식 풀기) 쓰지 않는다.
// 계산은 fast-formula-parser 가 한다. 첫 화면 번들에 넣지 않으려고 편집할 때만 불러온다.
import ExcelJS from 'exceljs';
import type FormulaParserType from 'fast-formula-parser';
import type { CellRef, FormulaError, FormulaValue, RangeRef } from 'fast-formula-parser';
import { installExcelFunctions, isError, type SubtotalValues } from './excel-functions.ts';
import { decodeRange } from './grid.ts';
import type { XmlValue } from './sheet-xml.ts';

// workbook.xml 의 정의된 이름. localSheetId 가 있으면 그 시트 안에서만 쓰는 이름이다
export type DefinedName = { name: string; localSheetId?: number; ref: string };

export type RecalcResult = {
  // 계산한 값이 파일에 저장된 값과 다른 수식 칸
  changed: { sheet: string; cell: string; value: XmlValue }[];
  // 외부 링크, 휘발 함수, 계산 실패라서 저장된 값을 그대로 두는 수식 칸
  kept: { sheet: string; cell: string }[];
};

type Parser = InstanceType<typeof FormulaParserType>;

// 열 때마다 값이 바뀌는 함수. 앱에서 계산하지 않고 엑셀이 열 때 다시 계산하게 둔다
const VOLATILE = /\b(TODAY|NOW|RAND|RANDBETWEEN|OFFSET|INDIRECT|CELL|INFO)\s*\(/i;
// [1]시트!A1 처럼 다른 통합문서를 가리키는 참조
const EXTERNAL = /\[\d+\]/;

// 계산 실패 표시. 이 칸은 저장된 값을 그대로 쓴다
const KEPT = Symbol('kept');
type Outcome = FormulaValue | typeof KEPT;

// ExcelJS 가 읽어 주지 않아 시트 XML 에서 따로 읽은 것
export type SavedSheet = {
  results: Map<string, XmlValue | null>; // 수식 칸 주소 -> 파일이 저장해 둔 결과
  filterRef: string | undefined; // 조건이 걸린 자동 필터의 범위
};

// saved 의 열쇠는 소문자 시트 이름이다
export async function recalculate(
  bytes: Uint8Array,
  names: DefinedName[],
  saved: Map<string, SavedSheet>,
): Promise<RecalcResult> {
  const { default: FormulaParser } = await import('fast-formula-parser');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.slice().buffer);
  const date1904 = Boolean(wb.properties.date1904);
  const sheets = new Map(wb.worksheets.map((ws) => [ws.name.toLowerCase(), ws]));
  const sheetIndex = new Map(wb.worksheets.map((ws, i) => [ws.name.toLowerCase(), i]));

  const toSerial = (d: Date) => d.getTime() / 86400000 + 25569 - (date1904 ? 1462 : 0);
  const errorOf = (code: string): FormulaError => new FormulaParser.FormulaError(code);

  // 수식이 아닌 칸의 값을 계산기가 쓰는 값으로 바꾼다
  const plain = (v: ExcelJS.CellValue): FormulaValue => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
    if (v instanceof Date) return toSerial(v);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('error' in v) return errorOf(String(v.error));
    if ('text' in v && typeof v.text === 'string') return v.text;
    return null;
  };
  // 파일에 저장된 수식 결과
  const cached = (ws: ExcelJS.Worksheet, cell: ExcelJS.Cell): FormulaValue => {
    const v = saved.get(ws.name.toLowerCase())?.results.get(cell.address);
    if (!v) return null;
    if (v.kind === 'error') return errorOf(v.value);
    return v.value;
  };

  // 계산기는 한글 이름(예: 합계)을 읽지 못한다. 수식 안에서 영문 별칭으로 바꿔 넘기고 여기서 되돌린다
  const aliases = new Map(names.map((n, i) => [aliasOf(i), n.name]));

  const memo = new Map<string, Outcome>();
  const inProgress = new Set<string>();
  const kept: RecalcResult['kept'] = [];
  // 수식 안에서 다른 수식 칸을 계산할 때 같은 계산기를 다시 쓰면 위치 정보가 섞인다. 깊이마다 하나씩 둔다
  const parsers: Parser[] = [];
  let depth = 0;

  const formulaOf = (cell: ExcelJS.Cell): string | undefined => {
    const v = cell.value;
    if (cell.type !== ExcelJS.ValueType.Formula || !v || typeof v !== 'object') return undefined;
    return cell.formula || undefined;
  };

  const valueAt = (ws: ExcelJS.Worksheet, row: number, col: number): FormulaValue => {
    const cell = ws.findCell(row, col);
    if (!cell) return null;
    // 병합으로 가려진 칸. ExcelJS 는 대표 칸 값을 돌려주지만 엑셀 수식에서는 빈 칸이다
    if (cell.type === ExcelJS.ValueType.Merge) return null;
    if (formulaOf(cell) === undefined) return plain(cell.value);
    const outcome = evaluate(ws, cell);
    return outcome === KEPT ? cached(ws, cell) : outcome;
  };

  // 엑셀 규칙: 범위 안의 다른 SUBTOTAL 칸은 빼고 센다. 필터로 숨긴 행은 늘 빼고, 손으로 숨긴 행은 101~111 일 때만 뺀다
  const subtotalValues: SubtotalValues = (ref, skipHiddenRows) => {
    const ws = sheets.get(ref.sheet.toLowerCase());
    if (!ws) throw errorOf('#REF!');
    const { from, to } = 'from' in ref ? ref : { from: ref, to: ref };
    const filterRef = saved.get(ws.name.toLowerCase())?.filterRef;
    const filter = filterRef ? decodeRange(filterRef) : undefined;
    const out: FormulaValue[] = [];
    for (let r = from.row; r <= Math.min(to.row, ws.rowCount); r++) {
      const filtered = filter !== undefined && r > filter.s.r + 1 && r <= filter.e.r + 1;
      if (ws.findRow(r)?.hidden && (skipHiddenRows || filtered)) continue;
      for (let c = from.col; c <= Math.min(to.col, ws.columnCount); c++) {
        const cell = ws.findCell(r, c);
        if (cell && /\b(SUBTOTAL|AGGREGATE)\s*\(/i.test(formulaOf(cell) ?? '')) continue;
        out.push(valueAt(ws, r, c));
      }
    }
    return out;
  };

  const config = {
    onCell: (ref: CellRef) => {
      const ws = sheets.get(ref.sheet.toLowerCase());
      if (!ws) throw errorOf('#REF!');
      return valueAt(ws, ref.row, ref.col);
    },
    onRange: (ref: RangeRef) => {
      const ws = sheets.get(ref.sheet.toLowerCase());
      if (!ws) throw errorOf('#REF!');
      // A:A 같은 열 전체 참조는 시트에 쓰인 범위까지만 돈다
      const lastRow = Math.min(ref.to.row, ws.rowCount);
      const lastCol = Math.min(ref.to.col, ws.columnCount);
      const out: FormulaValue[][] = [];
      for (let r = ref.from.row; r <= lastRow; r++) {
        const line: FormulaValue[] = [];
        for (let c = ref.from.col; c <= lastCol; c++) line.push(valueAt(ws, r, c));
        out.push(line);
      }
      return out;
    },
    onVariable: (name: string, sheet: string) => {
      const local = sheetIndex.get(sheet.toLowerCase());
      const lower = (aliases.get(name.toLowerCase()) ?? name).toLowerCase();
      const hit =
        names.find((n) => n.name.toLowerCase() === lower && n.localSheetId === local) ??
        names.find((n) => n.name.toLowerCase() === lower && n.localSheetId === undefined);
      return hit ? nameRef(hit.ref) : null;
    },
  };

  function evaluate(ws: ExcelJS.Worksheet, cell: ExcelJS.Cell): Outcome {
    const key = `${ws.name}!${cell.address}`;
    const done = memo.get(key);
    if (done !== undefined) return done;
    // 순환 참조. 고리에 든 칸이 모두 저장된 값을 쓰도록 고리 시작 칸까지 예외를 올려 보낸다
    if (inProgress.has(key)) throw new CycleError(key);
    const formula = formulaOf(cell) ?? '';
    let outcome: Outcome;
    if (EXTERNAL.test(formula) || VOLATILE.test(formula) || cell.value && typeof cell.value === 'object' && 'shareType' in cell.value && cell.value.shareType === 'array') {
      outcome = KEPT;
    } else {
      inProgress.add(key);
      const parser = (parsers[depth] ??= installExcelFunctions(new FormulaParser(config), errorOf, subtotalValues));
      depth++;
      try {
        const source = withAsciiNames(formula.replace(/_xlfn\.|_xlws\./g, ''), names);
        const result = parser.parse(source, { sheet: ws.name, row: Number(cell.row), col: Number(cell.col) });
        // #NAME? 는 대개 계산기가 모르는 함수나 이름이다. 엑셀에게 맡긴다
        outcome = isError(result) && result.error === '#NAME?' ? KEPT : result;
      } catch (e) {
        outcome = KEPT;
        const cycle = cycleIn(e);
        if (cycle && cycle.origin !== key) {
          memo.set(key, KEPT);
          throw cycle;
        }
      } finally {
        depth--;
        inProgress.delete(key);
      }
    }
    memo.set(key, outcome);
    return outcome;
  }

  const changed: RecalcResult['changed'] = [];
  for (const ws of wb.worksheets) {
    ws.eachRow((row) => {
      row.eachCell((cell) => {
        if (formulaOf(cell) === undefined) return;
        const outcome = evaluate(ws, cell);
        if (outcome === KEPT) {
          kept.push({ sheet: ws.name, cell: cell.address });
          return;
        }
        const next = toXmlValue(outcome);
        if (!next) {
          kept.push({ sheet: ws.name, cell: cell.address });
          return;
        }
        if (!sameValue(next, cached(ws, cell))) {
          changed.push({ sheet: ws.name, cell: cell.address, value: next });
        }
      });
    });
  }
  return { changed, kept };
}

class CycleError extends Error {
  readonly origin: string;
  constructor(origin: string) {
    super(`순환 참조: ${origin}`);
    this.origin = origin;
  }
}

// 계산기는 onCell 에서 난 예외를 FormulaError 로 감싸 details 에 넣는다
function cycleIn(e: unknown): CycleError | undefined {
  for (let cur = e, i = 0; cur && i < 8; i++) {
    if (cur instanceof CycleError) return cur;
    cur = typeof cur === 'object' && 'details' in cur ? (cur as { details: unknown }).details : undefined;
  }
  return undefined;
}

const aliasOf = (i: number) => `__dn${i}`;
const NAME_CHAR = '[\\w.\\u0080-\\uFFFF]';

// 따옴표 밖에 있는 ASCII 아닌 정의된 이름을 별칭으로 바꾼다. 문자열("…")과 시트 이름('…')은 건드리지 않는다
function withAsciiNames(formula: string, names: DefinedName[]): string {
  const targets = names.map((n, i) => ({ name: n.name, alias: aliasOf(i) })).filter((n) => /[^\x00-\x7F]/.test(n.name));
  if (targets.length === 0) return formula;
  return formula
    .split(/("(?:[^"]|"")*"|'(?:[^']|'')*')/)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return targets.reduce((s, t) => {
        const escaped = t.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return s.replace(new RegExp(`(?<!${NAME_CHAR})${escaped}(?!${NAME_CHAR}|[!(])`, 'gi'), t.alias);
      }, part);
    })
    .join('');
}

// 계산 결과를 칸에 쓸 값으로. 배열 같은 것은 null(저장된 값 유지)
function toXmlValue(v: FormulaValue): XmlValue | null {
  if (typeof v === 'number') return { kind: 'number', value: Number(v.toPrecision(15)) };
  if (typeof v === 'string') return { kind: 'text', value: v };
  if (typeof v === 'boolean') return { kind: 'bool', value: v };
  if (v === null) return { kind: 'number', value: 0 };
  if (isError(v)) return { kind: 'error', value: v.error };
  return null;
}

function sameValue(next: XmlValue, old: FormulaValue): boolean {
  if (next.kind === 'number') {
    return typeof old === 'number' && Math.abs(next.value - old) <= 1e-9 * Math.max(1, Math.abs(old));
  }
  if (next.kind === 'error') return isError(old) && old.error === next.value;
  if (next.kind === 'text') return typeof old === 'string' && old === next.value;
  return old === next.value;
}

// 정의된 이름의 참조 문자열('시트 1'!$A$1:$B$2)을 계산기 참조로. 외부 통합문서나 식이면 null
function nameRef(ref: string): CellRef | RangeRef | null {
  if (/[[(,]/.test(ref)) return null;
  const bang = ref.lastIndexOf('!');
  if (bang < 0) return null;
  const rawSheet = ref.slice(0, bang);
  const sheet = rawSheet.startsWith("'") ? rawSheet.slice(1, -1).replace(/''/g, "'") : rawSheet;
  try {
    const { s, e } = decodeRange(ref.slice(bang + 1));
    if (s.r === e.r && s.c === e.c) return { sheet, row: s.r + 1, col: s.c + 1 };
    return { sheet, from: { row: s.r + 1, col: s.c + 1 }, to: { row: e.r + 1, col: e.c + 1 } };
  } catch {
    return null;
  }
}
