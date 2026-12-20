// pdf.js가 실행 중에 URL로 불러오는 자원(CMap, 표준 글꼴, wasm, ICC)을 public 아래로 복사한다.
import { cpSync, rmSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const dest = new URL('public/vendor/pdfjs/', root);
rmSync(dest, { recursive: true, force: true });
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(new URL(`node_modules/pdfjs-dist/${dir}/`, root), new URL(`${dir}/`, dest), { recursive: true });
}
console.log('pdf.js 자원 복사 완료');
