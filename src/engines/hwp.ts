import init, { HwpDocument } from '@rhwp/core';
import wasmUrl from '@rhwp/core/rhwp_bg.wasm?url';
import { replaceEquationFonts } from './hwp-equation';
import { pageFrame, type Renderer } from './types';

let ready: Promise<unknown> | null = null;

// rhwp는 글자 폭을 호스트에게 묻고 그 값으로 줄바꿈을 정한다. 그래서 글꼴이 다 받아진 뒤에 재야 한다.
function ensureInit() {
  ready ??= (async () => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) throw new Error('canvas 2d 컨텍스트를 만들 수 없음');
    let lastFont = '';
    (globalThis as { measureTextWidth?: (font: string, text: string) => number }).measureTextWidth = (font, text) => {
      if (font !== lastFont) {
        ctx.font = font;
        lastFont = font;
      }
      return ctx.measureText(text).width;
    };
    await init({ module_or_path: wasmUrl });
  })();
  return ready;
}

// 그리기와 고치기(hwp-edit.ts)가 같이 쓴다. 글꼴이 다 받아진 뒤라야 쪽 나눔이 화면과 같다
export async function readyHwp(): Promise<void> {
  await ensureInit();
  await document.fonts.ready;
}

export const hwpRenderer: Renderer = {
  id: 'rhwp',
  label: 'rhwp (SVG)',
  formats: ['hwp', 'hwpx'],
  async render(bytes, container) {
    await readyHwp();
    const doc = new HwpDocument(bytes);
    try {
      const pages: HTMLElement[] = [];
      const unknown = new Set<string>();
      for (let i = 0; i < doc.pageCount(); i++) {
        const frame = pageFrame(container);
        const page = replaceEquationFonts(doc.renderPageSvg(i));
        for (const ch of page.unknown) unknown.add(ch);
        frame.innerHTML = page.svg;
        pages.push(frame);
      }
      // SVG라서 확대해도 선명하다. 다시 그릴 필요가 없다
      const codes = [...unknown].map((ch) => `U+${ch.codePointAt(0)?.toString(16).toUpperCase()}`);
      return { pages, unit: 'page', notes: codes.length > 0 ? [`바꾸지 못한 수식 글자 ${codes.join(', ')}`] : [] };
    } finally {
      doc.free();
    }
  },
};
