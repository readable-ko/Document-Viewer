import wasmUrl from '@ironcalc/wasm/wasm_bg.wasm?url';

let ready: Promise<unknown> | null = null;

// 수식 계산기(IronCalc)는 칸을 처음 고칠 때만 불러온다
export function readyCalc(): Promise<unknown> {
  ready ??= import('@ironcalc/wasm').then(({ default: init }) => init({ module_or_path: wasmUrl }));
  return ready;
}
