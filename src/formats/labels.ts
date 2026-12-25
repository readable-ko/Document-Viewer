import type { DocFormat } from './detect';

// 사용자에게 보이는 형식 이름과 색. 아버지가 아는 이름(한글, 워드, 엑셀)으로 쓴다.
export type FormatLabel = { name: string; className: string };

const LABELS: Record<DocFormat, FormatLabel> = {
  hwp: { name: '한글', className: 'bg-sky-600' },
  hwpx: { name: '한글', className: 'bg-sky-600' },
  doc: { name: '워드', className: 'bg-blue-700' },
  docx: { name: '워드', className: 'bg-blue-700' },
  xls: { name: '엑셀', className: 'bg-green-700' },
  xlsx: { name: '엑셀', className: 'bg-green-700' },
  ppt: { name: 'PPT', className: 'bg-orange-600' },
  pptx: { name: 'PPT', className: 'bg-orange-600' },
  pdf: { name: 'PDF', className: 'bg-red-600' },
  html: { name: 'HTML', className: 'bg-violet-700' },
};

export const formatLabel = (format: DocFormat | null): FormatLabel =>
  format ? LABELS[format] : { name: '?', className: 'bg-neutral-500' };

// 파일 선택 창에서 고를 수 있게 할 확장자. 볼 수 없는 .doc 와 .ppt 는 뺀다
export const ACCEPT = '.hwp,.hwpx,.docx,.xls,.xlsx,.pptx,.pdf,.html,.htm';
