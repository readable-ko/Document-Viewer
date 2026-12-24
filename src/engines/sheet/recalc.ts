// 고친 통합문서의 수식을 다시 계산한다. ExcelJS 는 읽기만 하고(값과 수식, 공유 수식 풀기) 쓰지 않는다.
// 계산은 IronCalc(WASM)가 한다. WASM 초기화는 부르는 쪽이 먼저 한다(브라우저는 calc-ready.ts, 시험은 wasm 파일에서 직접).
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import type { Model } from '@ironcalc/wasm';
import {
  addressOf, areaOfToken, identOf, isFunctionName, rewriteFormula, usesRangesPlainly, WEEKDAY, type Area, type HostFunction, type RewriteEnv,
} from './formula-rewrite.ts';
import { decodeRange, encodeCol } from './grid.ts';
import { formatDbNum, numberString } from './korean-number.ts';
import type { XmlValue } from './sheet-xml.ts';
import { findStale, type PlacedArea } from './stale.ts';

// workbook.xml 의 정의된 이름. localSheetId 가 있으면 그 시트 안에서만 쓰는 이름이다
export type DefinedName = { name: string; localSheetId?: number; ref: string };

export type RecalcResult = {
  // 계산한 값이 파일에 저장된 값과 다른 수식 칸
  changed: { sheet: string; cell: string; value: XmlValue }[];
  // 외부 링크, 휘발 함수, 계산 실패라서 저장된 값을 그대로 두는 수식 칸
  kept: { sheet: string; cell: string }[];
  // 고친 값이 반영되지 않아 예전 값일 수 있는 수식 칸
  stale: { sheet: string; cell: string }[];
};

// ExcelJS 가 읽어 주지 않아 시트 XML 에서 따로 읽은 것
export type SavedSheet = {
  results: Map<string, XmlValue | null>; // 수식 칸 주소 -> 파일이 저장해 둔 결과
  filterRef: string | undefined; // 조건이 걸린 자동 필터의 범위
};

// 열 때마다 값이 바뀌는 함수. 앱에서 계산하지 않고 엑셀이 열 때 다시 계산하게 둔다
const VOLATILE = /\b(TODAY|NOW|RAND|RANDBETWEEN|RANDARRAY|OFFSET|INDIRECT|CELL|INFO)\s*\(/i;
// 어느 칸을 읽는지 수식만 보고는 알 수 없는 함수
const INDIRECT = /\b(OFFSET|INDIRECT)\s*\(/i;
// [1]시트!A1 처럼 다른 통합문서를 가리키는 참조
export const EXTERNAL = /\[\d+\]/;
// 한글판 엑셀에서 결과가 달라지는 함수(한글을 2바이트로 세거나 ₩ 를 붙인다)
const KOREAN_ONLY = new Set(['DOLLAR', 'LENB', 'LEFTB', 'RIGHTB', 'MIDB', 'FINDB', 'SEARCHB', 'REPLACEB']);
// 다른 소계에 다시 더하지 않는 칸
const SUBTOTAL = /\b(SUBTOTAL|AGGREGATE)\s*\(/i;
// IronCalc 가 계산하지 못했다는 표시. #NAME? 도 대개 IronCalc 가 모르는 함수나 이름이다
const FAILURES = new Set(['#ERROR!', '#N/IMPL!', '#CIRC!', '#NAME?', '#SPILL!', '#CALC!']);

const CELL_TYPE = { number: 1, boolean: 4, error: 16 };
const LAST_COLUMN = 16384;

type FormulaCell = {
  sheet: string;
  index: number; // 시트 번호
  row: number;
  col: number;
  address: string;
  formula: string;
  saved: XmlValue | null;
  kept: boolean;
  guards: number[]; // 이 칸이 계산되려면 오류가 없어야 하는 도우미 칸의 행
};

// 엔진에 없는 함수 하나. 엔진이 input 칸에 인자를 계산하면 앱이 결과를 output 칸에 넣는다
type HostCall = { index: number; row: number; name: HostFunction; option: string; output: string | undefined };

// saved 의 열쇠는 소문자 시트 이름이다
export async function recalculate(
  bytes: Uint8Array,
  names: DefinedName[],
  saved: Map<string, SavedSheet>,
  edited: { sheet: string; cell: string }[],
): Promise<RecalcResult> {
  const { Model, getTokens } = await import('@ironcalc/wasm');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.slice().buffer);
  const model = new Model('doc', 'en', 'UTC', 'en');
  const probe = new Model('probe', 'en', 'UTC', 'en');
  try {
    model.pauseEvaluation();
    wb.worksheets.forEach((ws, i) => {
      if (i > 0) model.newSheet();
      model.renameSheet(i, ws.name);
    });
    const known = defineNames(model, names);
    const isKnownFunction = functionProbe();
    const tokenize = (formula: string) => getTokens(formula);

    const hosts: HostCall[] = [];
    const helperRows = wb.worksheets.map((ws) => ws.rowCount + 1); // 시트마다 마지막으로 쓴 도우미 행. 첫 행은 늘 비워 둔다
    const cells: FormulaCell[] = [];
    wb.worksheets.forEach((ws, index) => {
      ws.eachRow((row) => row.eachCell((cell) => {
        // 병합으로 가려진 칸은 엑셀 수식에서 빈 칸이다
        if (cell.type === ExcelJS.ValueType.Merge) return;
        const at = { index, row: Number(cell.row), col: Number(cell.col) };
        const formula = formulaOf(cell);
        if (formula === undefined) {
          const input = plainInput(cell.value);
          if (input !== undefined) model.setUserInput(index, at.row, at.col, input);
          return;
        }
        const savedValue = saved.get(ws.name.toLowerCase())?.results.get(cell.address) ?? null;
        cells.push({ ...at, sheet: ws.name, address: cell.address, formula, saved: savedValue, kept: false, guards: [] });
      }));
    });

    const keep = (cell: FormulaCell) => {
      cell.kept = true;
      model.setUserInput(cell.index, cell.row, cell.col, savedInput(cell.saved));
    };
    for (const cell of cells) {
      const source = withAsciiNames(cell.formula.replace(/_xlfn\.|_xlws\./g, ''), names);
      const usable = !EXTERNAL.test(source) && !VOLATILE.test(source) && arrayRefOf(wb.worksheets[cell.index], cell) === undefined &&
        isSupported(source);
      const rewritten = usable ? rewriteFormula(source, envFor(cell)) : undefined;
      if (rewritten === undefined) keep(cell);
      else model.setUserInput(cell.index, cell.row, cell.col, `=${rewritten}`);
    }

    evaluateWithHosts(model, hosts);
    // 계산하지 못한 칸은 저장된 값으로 두고, 그 값을 쓰는 칸은 다시 계산한다
    for (;;) {
      const failed = cells.filter((c) => !c.kept && hasFailed(model, c));
      if (failed.length === 0) break;
      const roots = failed.filter((c) => {
        const areas = sourcesOf(c.formula, c);
        return areas === 'unknown' || !failed.some((other) => areas.some((area) => contains(area, other)));
      });
      // 원인이 하나도 없으면 서로 물린 순환 참조다
      (roots.length > 0 ? roots : failed).forEach(keep);
      evaluateWithHosts(model, hosts);
    }

    const nodes = cells.map((cell) => ({
      cell,
      kept: cell.kept,
      output: outputOf(cell),
      sources: sourcesOf(cell.formula, cell),
    }));
    const stale = findStale(nodes, edited.map((e) => placed(areaOfRef(e.cell), e.sheet)));
    return { ...collect(model, cells), stale: [...stale].flatMap(({ cell, output }) => cellsIn(output, cell.sheet)) };

    function outputOf(cell: FormulaCell): PlacedArea {
      return placed(areaOfRef(arrayRefOf(wb.worksheets[cell.index], cell) ?? cell.address), cell.sheet);
    }

    // 수식이 읽는 칸. 정의된 이름은 가리키는 곳까지 따라간다
    function sourcesOf(formula: string, at: { index: number; sheet: string }, depth = 0): PlacedArea[] | 'unknown' {
      if (depth > 5 || INDIRECT.test(formula)) return 'unknown';
      const tokens = tokenize(withAsciiNames(formula.replace(/_xlfn\.|_xlws\./g, ''), names));
      const areas: PlacedArea[] = [];
      for (const [i, t] of tokens.entries()) {
        if (t.token === 'Colon' || t.token === 'Spill') return 'unknown';
        if (typeof t.token === 'object' && ('Illegal' in t.token || 'StructuredReference' in t.token)) return 'unknown';
        const area = areaOfToken(t);
        if (area) areas.push(placed(area, area.sheet ?? at.sheet));
        const ident = identOf(t);
        if (ident === undefined || isFunctionName(tokens, i) || ident === 'TRUE' || ident === 'FALSE') continue;
        const named = names.filter((n, k) => (isAscii(n.name) ? n.name : aliasOf(k)).toUpperCase() === ident);
        const name = named.find((n) => n.localSheetId === at.index) ?? named.find((n) => n.localSheetId === undefined);
        const inner = name ? sourcesOf(name.ref, at, depth + 1) : 'unknown';
        if (inner === 'unknown') return 'unknown';
        areas.push(...inner);
      }
      return areas;
    }

    // 모르는 함수나 이름이 IFERROR 안에 있으면 틀린 값이 조용히 나온다. 그래서 계산하기 전에 거른다
    function isSupported(source: string): boolean {
      const tokens = tokenize(source);
      if (!usesRangesPlainly(tokens, (name) => known.get(name) ?? false)) return false;
      return tokens.every((t, i) => {
        if (t.token === 'Illegal' || (typeof t.token === 'object' && 'Illegal' in t.token)) return false;
        const ident = identOf(t);
        if (ident === undefined) return true;
        return isFunctionName(tokens, i) ? ident === 'NUMBERSTRING' || (!KOREAN_ONLY.has(ident) && isKnownFunction(ident)) : known.has(ident);
      });
    }

    function functionProbe(): (name: string) => boolean {
      const seen = new Map<string, boolean>();
      return (name) => {
        let ok = seen.get(name);
        if (ok === undefined) {
          probe.setUserInput(0, 1, 1, `=${name}()`);
          ok = !['#NAME?', '#N/IMPL!'].includes(probe.getFormattedCellValue(0, 1, 1));
          seen.set(name, ok);
        }
        return ok;
      };
    }

    // 도우미 칸은 쓰는 행 아래, 맨 오른쪽 열에 둔다
    function envFor({ index, guards }: FormulaCell): RewriteEnv {
      const ws = wb.worksheets[index];
      const emptyRow = ws.rowCount + 1;
      return {
        tokenize,
        subtotalAreas: (area, skipHiddenRows) => {
          const target = area.sheet === null ? ws : wb.worksheets.find((w) => w.name.toLowerCase() === area.sheet?.toLowerCase());
          const areas = target ? visibleAreas(target, area, saved.get(target.name.toLowerCase())?.filterRef, skipHiddenRows) : [area];
          return areas.length > 0 ? areas.map(addressOf) : [addressOf(cellArea(emptyRow, LAST_COLUMN))];
        },
        hostCall: (name, value, option) => {
          const row = addHelper(value);
          hosts.push({ index, row, name, option, output: undefined });
          return addressOf(cellArea(row, LAST_COLUMN - 1));
        },
        guard: (value) => guards.push(addHelper(value)),
      };
      function addHelper(value: string): number {
        const row = ++helperRows[index];
        model.setUserInput(index, row, LAST_COLUMN, `=${value}`);
        return row;
      }
    }
  } finally {
    model.free();
    probe.free();
  }
}

const placed = (area: Area, sheet: string): PlacedArea => ({ ...area, sheet: sheet.toLowerCase() });

function areaOfRef(ref: string): Area {
  const { s, e } = decodeRange(ref);
  return { sheet: null, top: s.r + 1, left: s.c + 1, bottom: e.r + 1, right: e.c + 1 };
}

function cellsIn(area: Area, sheet: string): { sheet: string; cell: string }[] {
  const cells: { sheet: string; cell: string }[] = [];
  for (let r = area.top; r <= area.bottom; r++) {
    for (let c = area.left; c <= area.right; c++) cells.push({ sheet, cell: `${encodeCol(c - 1)}${r}` });
  }
  return cells;
}

function contains(area: PlacedArea, { sheet, row, col }: FormulaCell): boolean {
  return area.sheet === sheet.toLowerCase() && row >= area.top && row <= area.bottom && col >= area.left && col <= area.right;
}

const cellArea = (row: number, col: number): Area => ({ sheet: null, top: row, left: col, bottom: row, right: col });

// 엑셀 규칙: 범위 안의 다른 SUBTOTAL 칸은 빼고 센다. 필터로 숨긴 행은 늘 빼고, 손으로 숨긴 행은 101~111 일 때만 뺀다
function visibleAreas(ws: ExcelJS.Worksheet, area: Area, filterRef: string | undefined, skipHiddenRows: boolean): Area[] {
  const filter = filterRef ? decodeRange(filterRef) : undefined;
  const bottom = Math.min(area.bottom, ws.rowCount);
  const right = Math.min(area.right, ws.columnCount);
  const isSkipped = (r: number, c: number): boolean => {
    const filtered = filter !== undefined && r > filter.s.r + 1 && r <= filter.e.r + 1;
    if (ws.findRow(r)?.hidden && (skipHiddenRows || filtered)) return true;
    const cell = ws.findCell(r, c);
    return cell !== undefined && SUBTOTAL.test(formulaOf(cell) ?? '');
  };
  const out: Area[] = [];
  for (let c = area.left; c <= right; c++) {
    let top: number | undefined;
    for (let r = area.top; r <= bottom + 1; r++) {
      const open = r <= bottom && !isSkipped(r, c);
      if (open) top ??= r;
      else if (top !== undefined) {
        out.push({ ...area, left: c, right: c, top, bottom: r - 1 });
        top = undefined;
      }
    }
  }
  return out;
}

// 정의된 이름을 넣고, 쓸 수 있는 이름(대문자)과 여러 칸을 가리키는지를 돌려준다. 외부 통합문서나 식을 가리키는 이름은 IronCalc 가 거부한다
function defineNames(model: Model, names: DefinedName[]): Map<string, boolean> {
  const known = new Map([['TRUE', false], ['FALSE', false]]);
  names.forEach((n, i) => {
    const name = isAscii(n.name) ? n.name : aliasOf(i);
    try {
      model.newDefinedName(name, n.localSheetId, n.ref);
      known.set(name.toUpperCase(), /[:,(]/.test(n.ref.replace(/'(?:[^']|'')*'/g, '')));
    } catch {
      // 이 이름을 쓰는 수식은 저장된 값을 그대로 둔다
    }
  });
  return known;
}

function evaluateWithHosts(model: Model, hosts: HostCall[]): void {
  model.evaluate();
  // 결과를 넣으면 다른 인자가 바뀔 수 있어서 더 바뀌지 않을 때까지 돈다
  for (let round = 0; round < 10; round++) {
    let moved = false;
    for (const host of hosts) {
      const output = hostOutput(model, host);
      if (output === host.output) continue;
      host.output = output;
      model.setUserInput(host.index, host.row, LAST_COLUMN - 1, output);
      moved = true;
    }
    if (!moved) return;
    model.evaluate();
  }
}

function hostOutput(model: Model, { index, row, name, option }: HostCall): string {
  const type = model.getCellType(index, row, LAST_COLUMN);
  // 오류나 글자는 엑셀처럼 그대로 넘긴다
  if (type !== CELL_TYPE.number) return `=${addressOf(cellArea(row, LAST_COLUMN))}`;
  const value = readNumber(model, index, row, LAST_COLUMN);
  const text = name === 'NUMBERSTRING' ? numberString(value, Number(option)) : koreanText(value, option);
  return text === undefined ? '#VALUE!' : `'${text}`;
}

function koreanText(value: number, format: string): string {
  // 엑셀 날짜 1 은 일요일이다
  const day = '토일월화수목금'[Math.floor(value) % 7];
  const code = format.replace(WEEKDAY, (a) => `"${day}${a.length === 4 ? '요일' : ''}"`);
  return formatDbNum(value, code) ?? String(XLSX.SSF.format(code, value));
}

function collect(model: Model, cells: FormulaCell[]): Pick<RecalcResult, 'changed' | 'kept'> {
  const result: Pick<RecalcResult, 'changed' | 'kept'> = { changed: [], kept: [] };
  for (const cell of cells) {
    const at = { sheet: cell.sheet, cell: cell.address };
    if (cell.kept) {
      result.kept.push(at);
      continue;
    }
    const value = readValue(model, cell);
    if (!sameValue(value, cell.saved)) result.changed.push({ ...at, value });
  }
  return result;
}

function hasFailed(model: Model, { index, row, col, guards }: FormulaCell): boolean {
  const failedAt = (r: number, c: number) =>
    model.getCellType(index, r, c) === CELL_TYPE.error && FAILURES.has(model.getFormattedCellValue(index, r, c));
  return failedAt(row, col) || guards.some((r) => failedAt(r, LAST_COLUMN));
}

function readValue(model: Model, { index, row, col }: FormulaCell): XmlValue {
  const type = model.getCellType(index, row, col);
  if (type === CELL_TYPE.number) return { kind: 'number', value: readNumber(model, index, row, col) };
  const text = model.getFormattedCellValue(index, row, col);
  if (type === CELL_TYPE.boolean) return { kind: 'bool', value: text === 'TRUE' };
  return type === CELL_TYPE.error ? { kind: 'error', value: text } : { kind: 'text', value: text };
}

// IronCalc 는 화면에 보일 글자만 준다. 엑셀과 같은 유효 숫자 15자리로 보이게 해서 읽는다
function readNumber(model: Model, index: number, row: number, col: number): number {
  model.updateRangeStyle({ sheet: index, row, column: col, width: 1, height: 1 }, 'num_fmt', '0.00000000000000E+00');
  return Number(model.getFormattedCellValue(index, row, col));
}

function formulaOf(cell: ExcelJS.Cell): string | undefined {
  return cell.type === ExcelJS.ValueType.Formula ? cell.formula || undefined : undefined;
}

// 배열 수식이면 결과가 놓이는 범위
function arrayRefOf(ws: ExcelJS.Worksheet, { row, col, address }: FormulaCell): string | undefined {
  const value = ws.getCell(row, col).value;
  if (typeof value !== 'object' || value === null || !('shareType' in value) || value.shareType !== 'array') return undefined;
  return 'ref' in value && typeof value.ref === 'string' ? value.ref : address;
}

// 수식이 아닌 칸의 값을 IronCalc 입력으로. 앞에 ' 를 붙이면 숫자나 수식처럼 보여도 글자로 받는다
function plainInput(v: ExcelJS.CellValue): string | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return `'${v}`;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return String(v.getTime() / 86400000 + 25569);
  if ('richText' in v) return `'${v.richText.map((t) => t.text).join('')}`;
  if ('error' in v) return String(v.error);
  if ('text' in v && typeof v.text === 'string') return `'${v.text}`;
  return undefined;
}

function savedInput(v: XmlValue | null): string {
  if (!v) return '';
  if (v.kind === 'text') return `'${v.value}`;
  if (v.kind === 'bool') return v.value ? 'TRUE' : 'FALSE';
  return String(v.value);
}

function sameValue(next: XmlValue, old: XmlValue | null): boolean {
  if (!old || old.kind !== next.kind) return false;
  if (next.kind === 'number' && old.kind === 'number') {
    return Math.abs(next.value - old.value) <= 1e-9 * Math.max(1, Math.abs(old.value));
  }
  return next.value === old.value;
}

const isAscii = (text: string) => /^[\x00-\x7F]*$/.test(text);
const aliasOf = (i: number) => `__dn${i}`;
const NAME_CHAR = '[\\w.\\u0080-\\uFFFF]';

// IronCalc 는 한글 이름(예: 합계)을 받지 않는다. 따옴표 밖에 있는 이름만 영문 별칭으로 바꾼다.
// 문자열("…")과 시트 이름('…')은 건드리지 않는다
function withAsciiNames(formula: string, names: DefinedName[]): string {
  const targets = names.map((n, i) => ({ name: n.name, alias: aliasOf(i) })).filter((n) => !isAscii(n.name));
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
