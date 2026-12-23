// pdf.js가 실행 중에 URL로 불러오는 자원(CMap, 표준 글꼴, wasm, ICC)을 public 아래로 복사한다.
import { cpSync, rmSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const dest = new URL('public/vendor/pdfjs/', root);
rmSync(dest, { recursive: true, force: true });
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(new URL(`node_modules/pdfjs-dist/${dir}/`, root), new URL(`${dir}/`, dest), { recursive: true });
}
console.log('pdf.js 자원 복사 완료');

// 앱에 넣어 배포하는 글꼴(OFL)과 코드표를 옮겨 온 rhwp(MIT)의 라이선스 원문을 앱에 함께 넣는다.
const licenses = new URL('public/vendor/licenses/', root);
rmSync(licenses, { recursive: true, force: true });
for (const pkg of ['@fontsource/noto-sans-kr', '@fontsource/noto-serif-kr', '@fontsource/stix-two-math', '@rhwp/core']) {
  cpSync(new URL(`node_modules/${pkg}/LICENSE`, root), new URL(`${pkg.split('/').join('-')}.txt`, licenses));
}
for (const file of ['LICENSE-MIT', 'THIRD-PARTY-NOTICES.md']) {
  cpSync(new URL(`node_modules/@ironcalc/wasm/${file}`, root), new URL(`@ironcalc-wasm-${file.replace(/\.md$/, '')}.txt`, licenses));
}
console.log('라이선스 복사 완료');
