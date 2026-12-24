import JSZip from 'jszip';
import { init } from 'pptx-preview';
import { replaceMetafileImages } from './metafile';
import { fillChartTitle, fillDefaultTextStyle, markBackgroundShapes, oleToPictures, slidePaths } from './pptx-xml';
import type { Renderer } from './types';

const EMU_PER_PX = 9525; // 914400 EMU = 1인치 = 96px

// 슬라이드 크기는 파일마다 다르다(4:3, 16:9, A4 등). presentation.xml의 sldSz에서 읽는다.
async function slideSize(zip: JSZip): Promise<{ width: number; height: number }> {
  const xml = (await zip.file('ppt/presentation.xml')?.async('string')) ?? '';
  const m = /<p:sldSz\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(xml);
  if (!m) return { width: 960, height: 720 };
  return { width: Math.round(Number(m[1]) / EMU_PER_PX), height: Math.round(Number(m[2]) / EMU_PER_PX) };
}

// 라이브러리가 잘못 그리는 곳을 바로잡은 사본. 바꿀 것이 없으면 원본을 그대로 쓴다
async function fixedCopy(bytes: Uint8Array, zip: JSZip): Promise<ArrayBuffer> {
  let changed = false;
  const fix = async (path: RegExp, edit: (xml: string) => string) => {
    for (const file of zip.file(path)) {
      const xml = await file.async('string');
      const next = edit(xml);
      if (next === xml) continue;
      zip.file(file.name, next);
      changed = true;
    }
  };
  await fix(/^ppt\/presentation\.xml$/, fillDefaultTextStyle);
  await fix(/^ppt\/slide(Master|Layout)s\/[^/]+\.xml$/, markBackgroundShapes);
  await fix(/^ppt\/slides\/slide\d+\.xml$/, oleToPictures);
  await fix(/^ppt\/charts\/chart\d*\.xml$/, fillChartTitle);
  return changed ? zip.generateAsync({ type: 'arraybuffer' }) : bytes.slice().buffer;
}

// 슬라이드를 발표 순서로 놓고, 목록에서 지웠는데 파일에만 남은 슬라이드는 뺀다.
// 목록에 있는 슬라이드를 하나라도 찾지 못하면 빠뜨리지 않도록 원래대로 모두 둔다
async function inShowOrder<T extends { name: string }>(slides: T[], zip: JSZip): Promise<T[]> {
  const read = async (path: string) => (await zip.file(path)?.async('string')) ?? '';
  const paths = slidePaths(await read('ppt/presentation.xml'), await read('ppt/_rels/presentation.xml.rels'));
  const ordered = paths.flatMap((path) => slides.find((slide) => slide.name === path) ?? []);
  return ordered.length > 0 && ordered.length === paths.length ? ordered : slides;
}

// "배경 그래픽 숨기기"를 켠 슬라이드에서 마스터의 도형을 지운다. pptx-preview 는 이 설정을 보지 않는다.
// 슬라이드에서 켜면 레이아웃과 마스터가, 레이아웃에서 켜면 마스터만 숨는다
function hideBackground(page: HTMLElement, slide: { source: unknown; slideLayout: { source: unknown } }): void {
  const hides = (source: unknown, root: string) => ['0', 'false'].includes(String(get(source, [root, 'attrs', 'showMasterSp'])));
  const bySlide = hides(slide.source, 'p:sld');
  if (bySlide) page.querySelector('.slide-layout-wrapper')?.remove();
  if (bySlide || hides(slide.slideLayout.source, 'p:sldLayout')) page.querySelector('.slide-master-wrapper')?.remove();
}

const get = (value: unknown, path: string[]): unknown =>
  path.reduce<unknown>((v, key) => (typeof v === 'object' && v !== null ? Reflect.get(v, key) : undefined), value);

export const pptxRenderer: Renderer = {
  id: 'pptx-preview',
  label: 'pptx-preview (HTML)',
  formats: ['pptx'],
  async render(bytes, container) {
    const zip = await JSZip.loadAsync(bytes);
    const size = await slideSize(zip);
    const previewer = init(container, { ...size, mode: 'list' });
    const pptx = await previewer.load(await fixedCopy(bytes, zip));
    pptx.slides = await inShowOrder(pptx.slides, zip);
    pptx.slides.forEach((_, i) => previewer.htmlRender.renderSlide(i));
    const pages = [...container.querySelectorAll<HTMLElement>('.pptx-preview-slide-wrapper')];
    pages.forEach((page, i) => hideBackground(page, pptx.slides[i]));
    const meta = await replaceMetafileImages(container, 'stretch');
    // pptx-preview는 그림 틀(overflow:hidden 상자) 안에 그림을 놓는다. 메타파일은 그 틀을 채운다.
    for (const img of meta.converted) {
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.top = '0';
    }
    const total = meta.converted.length + meta.failed;
    const notes = total > 0 ? [`EMF/WMF 그림 ${meta.converted.length}개 변환, ${meta.failed}개 실패`] : [];
    return { pages, unit: 'slide', notes };
  },
};
