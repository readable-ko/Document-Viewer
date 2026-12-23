// fast-formula-parser 에 없거나 엑셀과 다르게 계산하는 함수를 채운다.
import type FormulaParserType from 'fast-formula-parser';
import type { ContextFunction, FormulaError, FormulaValue, FunctionArg, RangeRef, CellRef } from 'fast-formula-parser';

type Parser = InstanceType<typeof FormulaParserType>;
type ErrorOf = (code: string) => FormulaError;

// SUBTOTAL 이 볼 칸 값. 다른 SUBTOTAL 칸과 숨긴 행을 뺀 것이다
export type SubtotalValues = (ref: CellRef | RangeRef, skipHiddenRows: boolean) => FormulaValue[];

// 계산기는 이 함수들에서 오류 칸을 빼고 계산한다. 엑셀은 오류를 그대로 돌려준다
const ERROR_PASSING = ['SUM', 'AVERAGE', 'AVERAGEA', 'PRODUCT', 'SUMSQ', 'SUMPRODUCT'] as const;

export function installExcelFunctions(parser: Parser, errorOf: ErrorOf, subtotalValues: SubtotalValues): Parser {
  const { functions } = parser;
  for (const name of ERROR_PASSING) {
    const original = functions[name];
    functions[name] = (...args) => args.flatMap(valuesOf).find(isError) ?? original(...args);
  }
  functions.SUMIF = passMatchedError(functions.SUMIF);
  functions.AVERAGEIF = passMatchedError(functions.AVERAGEIF);
  functions.MAX = (...args) => extreme(args.flatMap((a) => numericValues(a, errorOf)), Math.max);
  functions.MIN = (...args) => extreme(args.flatMap((a) => numericValues(a, errorOf)), Math.min);

  parser.funsPreserveRef.push('SUBTOTAL');
  functions.SUBTOTAL = (kind, ...ranges) => {
    const code = Number(kind.value);
    const values = ranges.flatMap(({ ref }) => {
      if (!ref) throw new Error('SUBTOTAL 은 칸 범위만 받는다');
      return subtotalValues(ref, code > 100);
    });
    return subtotal(code % 100, values, errorOf);
  };
  return parser;
}

function subtotal(kind: number, values: FormulaValue[], errorOf: ErrorOf): FormulaValue {
  const numbers = values.filter((v) => typeof v === 'number');
  if (kind === 2) return numbers.length;
  if (kind === 3) return values.filter((v) => v !== null).length;
  const error = values.find(isError);
  if (error) return error;
  const sum = numbers.reduce((a, b) => a + b, 0);
  switch (kind) {
    case 1: return numbers.length ? sum / numbers.length : errorOf('#DIV/0!');
    case 4: return extreme(numbers, Math.max);
    case 5: return extreme(numbers, Math.min);
    case 6: return numbers.length ? numbers.reduce((a, b) => a * b, 1) : 0;
    case 9: return sum;
    case 7: case 8: case 10: case 11: {
      const count = numbers.length - (kind === 7 || kind === 10 ? 1 : 0); // 표본이면 1을 뺀다
      if (count <= 0) return errorOf('#DIV/0!');
      const mean = sum / numbers.length;
      const variance = numbers.reduce((a, b) => a + (b - mean) ** 2, 0) / count;
      return kind < 9 ? Math.sqrt(variance) : variance;
    }
    default: throw new Error(`SUBTOTAL ${kind} 은 계산하지 않는다`);
  }
}

// MAX, MIN 인자. 칸과 범위에서는 숫자만 보고, 직접 적은 값은 숫자로 바꿔 본다
function numericValues(arg: FunctionArg, errorOf: ErrorOf): (number | FormulaError)[] {
  const isLiteral = !arg.isCellRef && !arg.isRangeRef && !arg.isArray;
  if (!isLiteral) return valuesOf(arg).filter((v) => typeof v === 'number' || isError(v));
  if (isError(arg.value)) return [arg.value];
  const number = Number(arg.value);
  return [arg.value === '' || Number.isNaN(number) ? errorOf('#VALUE!') : number];
}

function extreme(values: (number | FormulaError)[], pick: (a: number, b: number) => number): FormulaValue {
  const error = values.find(isError);
  if (error) return error;
  const numbers = values.filter((v) => typeof v === 'number');
  return numbers.length ? numbers.reduce((a, b) => pick(a, b)) : 0;
}

// 계산기의 SUMIF 는 조건에 맞는 오류 칸을 건너뛴다. 더할 칸을 오류는 1, 나머지는 0 으로 바꿔
// 한 번 더 계산해서 0 보다 크면 맞는 오류가 있는 것이다
function passMatchedError(original: ContextFunction): ContextFunction {
  return (context, range, criteria, target) => {
    let error: FormulaError | undefined;
    const probe = {
      utils: {
        extractRefValue: (arg: FunctionArg) => {
          const res = context.utils.extractRefValue(arg);
          if (arg === range || arg === criteria) return res;
          const mark = (v: FormulaValue): number => {
            if (!isError(v)) return 0;
            error ??= v;
            return 1;
          };
          return { ...res, val: Array.isArray(res.val) ? res.val.map((row) => row.map(mark)) : mark(res.val) };
        },
      },
    };
    const hits = target ? original(probe, range, criteria, target) : 0;
    return error && typeof hits === 'number' && hits > 0 ? error : original(context, range, criteria, target);
  };
}

const valuesOf = ({ value }: FunctionArg): FormulaValue[] => (Array.isArray(value) ? value.flat() : [value]);

export function isError(v: FormulaValue): v is FormulaError {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'error' in v;
}
