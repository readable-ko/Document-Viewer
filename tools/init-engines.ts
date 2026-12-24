// Node 에서 한글 엔진과 수식 계산기를 켠다. 글자 폭은 가짜 값이라 쪽 수는 맞지 않는다.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { initSync } from '@ironcalc/wasm';
import init from '@rhwp/core';

export async function initEngines(): Promise<void> {
  const { resolve } = createRequire(import.meta.url);
  initSync({ module: readFileSync(new URL('../node_modules/@ironcalc/wasm/wasm_bg.wasm', import.meta.url)) });
  (globalThis as { measureTextWidth?: (font: string, text: string) => number }).measureTextWidth = (_, text) => text.length * 8;
  await init({ module_or_path: readFileSync(resolve('@rhwp/core/rhwp_bg.wasm')) });
}
