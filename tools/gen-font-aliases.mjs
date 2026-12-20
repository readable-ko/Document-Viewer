// 안드로이드에 없는 Windows/한컴 글꼴 이름을 공개 글꼴(Noto KR)로 묶는 CSS를 만든다.
// 데스크톱 브라우저에서도 안드로이드와 같은 대체 글꼴로 배치되게 하려는 목적이다.
import { writeFileSync } from 'node:fs';

const SANS = [
  '맑은 고딕', 'Malgun Gothic', '굴림', 'Gulim', '굴림체', 'GulimChe', '돋움', 'Dotum', '돋움체', 'DotumChe',
  'HY헤드라인M', 'HYHeadLine-Medium', '함초롬돋움', 'HCR Dotum', '한컴돋움', '나눔고딕', 'NanumGothic',
];
const SERIF = [
  '함초롬바탕', 'HCR Batang', '바탕', 'Batang', '바탕체', 'BatangChe', '신명조', '한컴바탕', '휴먼명조',
];

const face = (family, pkg, subset, weight) => {
  const file = `/node_modules/@fontsource/${pkg}/files/${pkg}-${subset}-${weight}-normal.woff2`;
  return `@font-face{font-family:"${family}";src:url("${file}") format("woff2");font-weight:${weight};font-display:block}`;
};

const rules = [];
for (const [families, pkg] of [[SANS, 'noto-sans-kr'], [SERIF, 'noto-serif-kr']]) {
  for (const family of families) {
    for (const weight of [400, 700]) {
      rules.push(face(family, pkg, 'korean', weight), face(family, pkg, 'latin', weight));
    }
  }
}

const out = new URL('../src/styles/font-aliases.css', import.meta.url);
writeFileSync(out, `/* tools/gen-font-aliases.mjs 가 생성한 파일. 직접 고치지 않는다. */\n${rules.join('\n')}\n`);
console.log(`${rules.length} rules -> ${out.pathname}`);
