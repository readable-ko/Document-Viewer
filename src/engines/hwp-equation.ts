// 한컴 수식 글꼴로 그린 글자를 앱에 든 수학 글꼴(STIX Two Math)의 표준 글자로 바꾼다.
// rhwp는 수식을 HancomEQN, HYhwpEQ 글꼴의 사설 코드(U+E000~)로 내보낸다. 이 글꼴은 한컴이 깔린 PC에만 있고
// 앱에 넣어 배포할 수 없어서, 휴대폰에서는 글자가 모두 네모로 보였다.
// PC에서도 항상 바꾼다. 개발 화면과 휴대폰 화면이 같아야 하기 때문이다.
//
// 코드표는 rhwp v0.9.2의 src/renderer/equation/hancom_glyphs.rs (MIT, Copyright (c) 2025-2026 Edward Kim)를 옮겼다.

const MATH_FONT = 'STIX Two Math';

const codePoints = (first: number, chars: string): [string, string][] =>
  [...chars].map((ch, i) => [String.fromCodePoint(first + i), ch]);

// 기울어진 소문자. 원래 글리프 자체가 기울어 있어서 수학 이탤릭 글자로 바꾼다. h만 유니코드 자리가 다르다
const ITALIC_LOWER = Array.from({ length: 26 }, (_, i) => (i === 7 ? '\u210e' : String.fromCodePoint(0x1d44e + i))).join('');

const COMMON: [string, string][] = [
  // 대문자는 rhwp가 transform으로 기울인다. 여기서 또 기울이지 않는다
  ...codePoints(0xe000, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
  ...codePoints(0xe034, '1234567890'),
  ...codePoints(0xe0e5, ITALIC_LOWER),
  ['\ue042', '%'],
  ['\ue044', '('],
  ['\ue045', ')'],
  ['\ue046', '\u2212'],
  ['\ue047', '='],
  ['\ue048', '+'],
  ['\ue04f', ':'],
  ['\ue050', '\u2032'],
  ['\ue052', ','],
  ['\ue053', '.'],
  ['\ue055', '<'],
  ['\ue056', '>'],
];

// 수학 이탤릭 그리스 문자는 일반 그리스 문자와 같은 순서로 놓여 있다
const italicGreek = (chars: string) =>
  [...chars].map((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return String.fromCodePoint(code < 0x3b1 ? 0x1d6e2 + code - 0x391 : 0x1d6fc + code - 0x3b1);
  }).join('');

// 그리스 문자와 큰 연산자 코드는 HancomEQN에서만 확인됐다. 원래 글꼴의 그리스 문자는 대문자도 기울어 있다
const HANCOM_ONLY: [string, string][] = [
  ...codePoints(0xe085, italicGreek('ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ')),
  ...codePoints(0xe09d, italicGreek('αβγδεζηθικλμνξοπρστυφχψω')),
  // 원래 글꼴의 엡실론과 파이는 이 모양이다
  ['\ue0a1', '\u{1d716}'],
  ['\ue0b1', '\u{1d719}'],
  // 원래 글리프는 대문자 높이다. ∑, ∏ 기호는 더 커서 위아래 첨자와 겹친다
  ['\ue067', 'Σ'],
  ['\ue068', 'Π'],
];

const GLYPHS = new Map([
  ['hancomeqn', new Map([...COMMON, ...HANCOM_ONLY])],
  ['hyhwpeq', new Map(COMMON)],
]);

const ESCAPES: Record<string, string> = { '<': '&lt;', '>': '&gt;' };
const isPrivate = (ch: string) => ch >= '\ue000' && ch <= '\uf8ff';

export type EquationSvg = {
  svg: string;
  // 표에 없어서 그대로 둔 사설 코드. 휴대폰에서 네모로 보인다
  unknown: string[];
};

export function replaceEquationFonts(svg: string): EquationSvg {
  const unknown = new Set<string>();
  const replaced = svg.replace(
    /font-family="([^"]*)"([^>]*)>([^<]*)<\/text>/g,
    (whole: string, families: string, attrs: string, text: string) => {
      const first = families.split(',')[0].replace(/&apos;|'/g, '').trim().toLowerCase();
      const glyphs = GLYPHS.get(first);
      if (!glyphs) return whole;
      const chars = [...text].map((ch) => {
        const known = glyphs.get(ch);
        if (known === undefined && isPrivate(ch)) unknown.add(ch);
        return known === undefined ? ch : (ESCAPES[known] ?? known);
      });
      return `font-family="'${MATH_FONT}', serif"${attrs}>${chars.join('')}</text>`;
    },
  );
  return { svg: replaced, unknown: [...unknown] };
}
