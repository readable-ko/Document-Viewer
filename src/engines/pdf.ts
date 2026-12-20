import * as pdfjs from 'pdfjs-dist';
import type { PDFPageProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { pageFrame, type Renderer } from './types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const VENDOR = '/vendor/pdfjs/';
const CSS_PER_PT = 96 / 72;
// 캔버스 한 장의 최대 픽셀 수. 이보다 크면 해상도를 낮춘다(RGBA 4바이트, 약 64MB)
const MAX_CANVAS_PIXELS = 16_777_216;

type PageSlot = {
  page: PDFPageProxy;
  frame: HTMLDivElement;
  canvas: HTMLCanvasElement;
  cssWidth: number;
  cssHeight: number;
  renderedScale: number; // 0이면 아직 안 그렸거나 메모리를 돌려준 상태
  task: RenderTask | null;
  visible: boolean;
};

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

// 캔버스는 확대하면 흐려진다. 그래서 보이는 쪽만, 지금 배율에 맞는 해상도로 그린다.
// 화면에서 멀어진 쪽은 캔버스를 비워 메모리를 돌려준다.
export const pdfRenderer: Renderer = {
  id: 'pdfjs',
  label: 'pdf.js (canvas)',
  formats: ['pdf'],
  async render(bytes, container, initialScale) {
    const task = pdfjs.getDocument({
      // pdf.js가 버퍼를 워커로 넘기며 비우므로 사본을 준다
      data: bytes.slice(),
      cMapUrl: `${VENDOR}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${VENDOR}standard_fonts/`,
      wasmUrl: `${VENDOR}wasm/`,
      iccUrl: `${VENDOR}iccs/`,
    });
    const doc = await task.promise;
    let scale = initialScale;
    let disposed = false;

    const slots: PageSlot[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: CSS_PER_PT });
      const frame = pageFrame(container);
      const canvas = document.createElement('canvas');
      canvas.style.width = `${base.width}px`;
      canvas.style.height = `${base.height}px`;
      canvas.style.display = 'block';
      frame.appendChild(canvas);
      slots.push({ page, frame, canvas, cssWidth: base.width, cssHeight: base.height, renderedScale: 0, task: null, visible: false });
    }

    const draw = async (slot: PageSlot) => {
      const ratio = Math.min(
        scale * window.devicePixelRatio,
        Math.sqrt(MAX_CANVAS_PIXELS / (slot.cssWidth * slot.cssHeight)),
      );
      // 이미 충분히 선명하면 다시 그리지 않는다
      if (slot.renderedScale >= ratio * 0.95 && slot.renderedScale <= ratio * 1.5) return;
      slot.task?.cancel();
      const viewport = slot.page.getViewport({ scale: CSS_PER_PT * ratio });
      // 새 캔버스에 그린 뒤 바꿔 끼운다. 그리는 동안 이전 그림이 보이게 하려는 것이다
      const next = document.createElement('canvas');
      next.width = Math.floor(viewport.width);
      next.height = Math.floor(viewport.height);
      next.style.cssText = slot.canvas.style.cssText;
      const job = slot.page.render({ canvas: next, viewport });
      slot.task = job;
      try {
        await job.promise;
      } catch {
        return; // 취소됨
      }
      if (disposed || slot.task !== job) return;
      slot.task = null;
      slot.canvas.replaceWith(next);
      slot.canvas.width = 0; // 이전 캔버스 메모리를 바로 돌려준다
      slot.canvas = next;
      slot.renderedScale = ratio;
    };

    const release = (slot: PageSlot) => {
      slot.task?.cancel();
      slot.task = null;
      slot.canvas.width = 0;
      slot.canvas.height = 0;
      slot.renderedScale = 0;
    };

    const byFrame = new Map(slots.map((s) => [s.frame, s]));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const slot = byFrame.get(e.target as HTMLDivElement);
          if (!slot) continue;
          slot.visible = e.isIntersecting;
          if (slot.visible) void draw(slot);
          else release(slot);
        }
      },
      // 화면 위아래로 한 화면씩 미리 그린다. 여유 범위는 스크롤 상자를 기준으로 해야 먹힌다
      { root: scrollParent(container), rootMargin: '100% 0px' },
    );
    for (const s of slots) observer.observe(s.frame);

    // 첫 화면의 쪽이 그려질 때까지 기다린다. 나머지는 스크롤할 때 그린다
    await Promise.all(slots.slice(0, 2).map(draw));

    return {
      pages: slots.map((s) => s.frame),
      unit: 'page',
      notes: [],
      rescale(next) {
        scale = next;
        for (const s of slots) if (s.visible) void draw(s);
      },
      dispose() {
        disposed = true;
        observer.disconnect();
        for (const s of slots) release(s);
        void task.destroy();
      },
    };
  },
};
