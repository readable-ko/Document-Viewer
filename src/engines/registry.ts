import type { DocFormat } from '../formats/detect';
import { docxRenderer } from './docx';
import { hwpRenderer } from './hwp';
import { pdfRenderer } from './pdf';
import { pptxRenderer } from './pptx';
import { exceljsRenderer } from './sheet/exceljs';
import { sheetjsRenderer } from './sheet/sheetjs';
import { xlsRenderer } from './sheet/xls';
import type { Renderer } from './types';

// 포맷별 분기는 이 표 한 곳에만 둔다. 앞에 있는 렌더러가 기본값이다.
const RENDERERS: Renderer[] = [
  hwpRenderer,
  pdfRenderer,
  docxRenderer,
  exceljsRenderer,
  sheetjsRenderer,
  xlsRenderer,
  pptxRenderer,
];

export const renderersFor = (format: DocFormat) => RENDERERS.filter((r) => r.formats.includes(format));
