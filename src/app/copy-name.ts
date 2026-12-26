// 문서 이름 규칙. 확장자는 파일 형식을 나타내므로 이름을 바꿀 때도 그대로 둔다

// "견적서.xlsx" -> { base: "견적서", extension: ".xlsx" }. "계획 v1.2" 처럼 점 뒤가 숫자면 확장자로 보지 않는다
export function splitName(name: string): { base: string; extension: string } {
  const extension = /\.[a-z][a-z0-9]{1,4}$/i.exec(name)?.[0] ?? '';
  return { base: name.slice(0, name.length - extension.length), extension };
}

// 사본 확장자를 붙일 이름. 옛 엑셀(.xls)은 xlsx 사본이 되므로 .xls 도 뗀다
const withoutExtension = (name: string, extension: string) => name.replace(new RegExp(`\\.${extension === 'xlsx' ? 'xlsx?' : extension}$`, 'i'), '');

// 고친 사본 이름. ("견적서.xlsx", "xlsx") -> "견적서_수정.xlsx". _수정은 한 번만 붙인다
export function copyName(name: string, extension: string): string {
  const base = withoutExtension(name, extension);
  return `${base.endsWith('_수정') ? base : `${base}_수정`}.${extension}`;
}

// 고친 문서를 보낼 때의 이름. 사용자가 직접 지은 이름이면 _수정을 붙이지 않고 그대로 쓴다
export function sendName(doc: { name: string; renamed?: boolean }, extension: string): string {
  if (!doc.renamed) return copyName(doc.name, extension);
  return `${withoutExtension(doc.name, extension)}.${extension}`;
}

// PDF 로 만들 때의 이름. 고친 문서는 고친 사본과 같은 이름을 쓴다
export function pdfName(doc: { name: string; renamed?: boolean }, edited: boolean): string {
  const { base, extension } = splitName(doc.name);
  return `${edited ? splitName(sendName(doc, extension.slice(1))).base : base}.pdf`;
}

// 안드로이드 파일 이름은 255바이트까지다. 한글은 한 글자가 3바이트라서 확장자와 _수정 자리를 남긴다
const MAX_BASE_BYTES = 200;

export type Rename = { kind: 'ok'; name: string } | { kind: 'error'; message: string };

// 입력칸에 적은 글로 새 이름을 만든다. 확장자는 원래 이름의 것을 붙인다
export function renameTo(name: string, typed: string): Rename {
  const { extension } = splitName(name);
  // 파일 이름에 쓸 수 없는 글자는 Outgoing.java 의 safe 와 같게 바꾼다
  let base = typed.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[\\/:*?"<>|]/g, '_').trim();
  if (extension && base.toLowerCase().endsWith(extension.toLowerCase())) base = base.slice(0, -extension.length);
  // 앞의 점은 숨긴 파일로 만들고, 끝의 점은 윈도우에서 쓸 수 없다
  base = base.replace(/^[.\s]+|[.\s]+$/g, '');
  if (base === '') return { kind: 'error', message: '이름을 적어 주세요' };
  if (new TextEncoder().encode(base).length > MAX_BASE_BYTES) return { kind: 'error', message: '이름이 너무 길어요. 조금 줄여 주세요' };
  return { kind: 'ok', name: base + extension };
}
