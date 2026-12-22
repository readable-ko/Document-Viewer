// 시험 파일은 tools/make-hwp-fixture.ps1 이 PC 한컴으로 만든 합성 문서다. 거래처 문서는 쓰지 않는다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import init, { HwpDocument } from '@rhwp/core';
import { replaceEquationFonts } from './hwp-equation.ts';

(globalThis as { measureTextWidth?: (font: string, text: string) => number }).measureTextWidth = (_font, text) => text.length * 8;
await init({ module_or_path: readFileSync(createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')) });

const form = new Uint8Array(readFileSync(new URL('./testdata/hwp-form.hwp', import.meta.url)));
const HANCOM_FONT = /font-family="[^"]*(?:HancomEQN|HYhwpEQ)/i;
const PRIVATE_CODE = /[\ue000-\uf8ff]/;

// 수식을 마지막 문단 앞에 넣고 첫 쪽을 그린다. 글꼴을 주지 않으면 rhwp 기본값(HYhwpEQ)이다
function drawWith(script?: string, fontName?: string): string {
  const doc = new HwpDocument(form);
  try {
    if (script !== undefined) {
      const at = JSON.parse(doc.insertEquation(0, 4, 0, script, 1000, 0)) as { paraIdx: number; controlIdx: number };
      // 칸 번호 0xffffffff 는 표 밖의 본문이라는 뜻이다
      if (fontName) doc.setEquationProperties(0, at.paraIdx, at.controlIdx, 0xffffffff, 0, JSON.stringify({ fontName }));
    }
    return doc.renderPageSvg(0);
  } finally {
    doc.free();
  }
}

// 수학 글꼴로 그린 글자만 이어 붙인다. rhwp가 처음부터 표준 글자로 내보내는 것도 같은 글꼴을 쓴다.
// 수학 이탤릭은 보통 글자로 돌려 비교한다
const mathText = (svg: string) =>
  [...svg.matchAll(/font-family="[^"]*STIX Two Math[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1].normalize('NFKC')).join('');

test('한컴이 저장한 수식을 한컴 글꼴 없이 읽을 수 있는 글자로 바꾼다', () => {
  const before = drawWith();
  assert.match(before, HANCOM_FONT);
  const { svg, unknown } = replaceEquationFonts(before);
  assert.doesNotMatch(svg, HANCOM_FONT);
  assert.doesNotMatch(svg, PRIVATE_CODE);
  assert.deepEqual(unknown, []);
  assert.equal(mathText(svg), 'a+ba+b'); // 표 칸과 본문에 하나씩
});

for (const font of ['HYhwpEQ', 'HancomEQN']) {
  test(`${font} 수식의 변수, 숫자, 기호가 그대로 읽힌다`, () => {
    const { svg, unknown } = replaceEquationFonts(drawWith('V = h + 1234567890 - 25.5 , (x) < Z', font));
    assert.deepEqual(unknown, []);
    assert.doesNotMatch(svg, PRIVATE_CODE);
    assert.ok(mathText(svg).includes('V=h+1234567890\u221225.5,(x)&lt;Z'), mathText(svg));
  });
}

test('HancomEQN 그리스 문자가 그대로 읽힌다', () => {
  const { svg, unknown } = replaceEquationFonts(drawWith('alpha beta theta pi OMEGA', 'HancomEQN'));
  assert.deepEqual(unknown, []);
  assert.ok(mathText(svg).includes('αβθπΩ'), mathText(svg));
});

test('수식이 아닌 글자와 글자 자리는 건드리지 않는다', () => {
  const before = drawWith('x over 2');
  const { svg } = replaceEquationFonts(before);
  const outside = (s: string) => s.replace(/font-family="[^"]*(?:EQN?|STIX Two Math)[^"]*"([^>]*)>[^<]*</gi, '$1><');
  assert.equal(outside(svg), outside(before));
  const plain = '<text x="1" font-family="바탕, serif">\ue0e5 가</text>';
  assert.deepEqual(replaceEquationFonts(plain), { svg: plain, unknown: [] });
});

test('표에 없는 코드는 바꾸지 않고 알려 준다', () => {
  const { svg, unknown } = replaceEquationFonts('<text font-family="HyhwpEQ">\ue058</text>');
  assert.deepEqual(unknown, ['\ue058']);
  assert.match(svg, /\ue058/);
});
