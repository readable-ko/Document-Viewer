import JSZip from 'jszip';
import { init } from 'pptx-preview';
import { replaceMetafileImages } from './metafile';
import type { Renderer } from './types';

const EMU_PER_PX = 9525; // 914400 EMU = 1인치 = 96px

// 슬라이드 크기는 파일마다 다르다(4:3, 16:9, A4 등). presentation.xml의 sldSz에서 읽는다.
async function slideSize(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  const zip = await JSZip.loadAsync(bytes);
  const xml = (await zip.file('ppt/presentation.xml')?.async('string')) ?? '';
  const m = /<p:sldSz\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(xml);
  if (!m) return { width: 960, height: 720 };
  return { width: Math.round(Number(m[1]) / EMU_PER_PX), height: Math.round(Number(m[2]) / EMU_PER_PX) };
}

export const pptxRenderer: Renderer = {
  id: 'pptx-preview',
  label: 'pptx-preview (HTML)',
  formats: ['pptx'],
  async render(bytes, container) {
    const size = await slideSize(bytes);
    const previewer = init(container, { ...size, mode: 'list' });
    await previewer.preview(bytes.slice().buffer);
    const pages = [...container.querySelectorAll<HTMLElement>('.pptx-preview-slide-wrapper')];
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
