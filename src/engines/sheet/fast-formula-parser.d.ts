// fast-formula-parser 1.0.19 는 타입 선언을 싣지 않는다. 이 앱이 쓰는 부분만 README 기준으로 적는다.
declare module 'fast-formula-parser' {
  export type CellRef = { sheet: string; row: number; col: number }; // 1부터 센다
  export type RangeRef = { sheet: string; from: { row: number; col: number }; to: { row: number; col: number } };
  export type Position = { sheet: string; row: number; col: number };

  export class FormulaError extends Error {
    constructor(error: string, msg?: string, details?: unknown);
    readonly error: string; // '#DIV/0!' 같은 오류 문자열
  }

  export type FormulaValue = number | string | boolean | null | FormulaError | FormulaValue[][];

  export type ParserConfig = {
    onCell?: (ref: CellRef) => FormulaValue;
    onRange?: (ref: RangeRef) => FormulaValue[][];
    // 정의된 이름. 칸이나 범위 참조를 돌려준다. null 이면 #NAME?
    onVariable?: (name: string, sheet: string, position: Position) => CellRef | RangeRef | null;
  };

  // 함수에 넘어오는 인자. 범위면 value 가 2차원 배열이다. ref 는 funsPreserveRef 에 넣은 함수만 받는다
  export type FunctionArg = {
    value: FormulaValue;
    isArray?: boolean;
    isCellRef?: boolean;
    isRangeRef?: boolean;
    ref?: CellRef | RangeRef;
  };
  export type PlainFunction = (...args: FunctionArg[]) => FormulaValue;
  // 참조를 직접 읽는 함수. 첫 인자로 계산기를 받는다
  export type ParserContext = { utils: { extractRefValue(arg: FunctionArg): { val: FormulaValue; isArray: boolean } } };
  export type ContextFunction = (
    context: ParserContext, range: FunctionArg, criteria: FunctionArg, target?: FunctionArg,
  ) => FormulaValue;

  export default class FormulaParser {
    constructor(config?: ParserConfig);
    functions: Record<
      'SUM' | 'AVERAGE' | 'AVERAGEA' | 'PRODUCT' | 'SUMSQ' | 'SUMPRODUCT' | 'MAX' | 'MIN', PlainFunction
    > & {
      SUMIF: ContextFunction;
      AVERAGEIF: ContextFunction;
      SUBTOTAL: (kind: FunctionArg, ...ranges: FunctionArg[]) => FormulaValue;
    };
    funsPreserveRef: string[];
    parse(formula: string, position: Position, allowReturnArray?: boolean): FormulaValue;
    static FormulaError: typeof FormulaError;
    static MAX_ROW: number;
    static MAX_COLUMN: number;
  }
}
