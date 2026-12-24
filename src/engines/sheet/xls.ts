import type { Renderer } from '../types';
import { exceljsRenderer } from './exceljs';
import { sheetjsRenderer } from './sheetjs';
import { asXlsx } from './xls-to-xlsx';

// 옛 엑셀(.xls)은 xlsx 로 바꾼 사본을 그린다. 보는 화면과 고쳐서 보내는 파일이 같아진다
export const xlsRenderer: Renderer = {
  id: 'xls',
  label: 'xlsx 사본 (서식 포함)',
  formats: ['xls'],
  async render(bytes, container, initialScale) {
    try {
      const { bytes: xlsx, lost } = await asXlsx(bytes);
      const result = await exceljsRenderer.render(xlsx, container, initialScale);
      return { ...result, notes: [...result.notes, ...lost.map((what) => `사본에 없는 것: ${what}`)] };
    } catch (e) {
      container.replaceChildren();
      const result = await sheetjsRenderer.render(bytes, container, initialScale);
      return { ...result, viewOnly: true, notes: [...result.notes, `xlsx 로 바꾸지 못함: ${e instanceof Error ? e.message : String(e)}`] };
    }
  },
};
