import { renderAsync } from 'docx-preview';
import type { Renderer } from './types';

export const docxRenderer: Renderer = {
  id: 'docx-preview',
  label: 'docx-preview (HTML)',
  formats: ['docx'],
  async render(bytes, container) {
    await renderAsync(bytes, container, undefined, { inWrapper: true, breakPages: true, ignoreWidth: false });
    const pages = [...container.querySelectorAll<HTMLElement>('section.docx')];
    return { pages, unit: 'page', notes: [] };
  },
};
