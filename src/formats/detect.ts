// 파일 형식은 확장자나 MIME이 아니라 파일 앞부분 시그니처와 내부 구조로 판별한다.
// 안드로이드 앱들이 HWP 등에 MIME을 제각각 붙여 보내기 때문이다.

export type DocFormat = 'hwp' | 'hwpx' | 'pdf' | 'docx' | 'doc' | 'xlsx' | 'xls' | 'pptx' | 'ppt';

const startsWith = (bytes: Uint8Array, sig: number[]) => sig.every((b, i) => bytes[i] === b);

// latin1로 풀면 바이트가 그대로 한 글자씩 대응해서 ASCII 이름 검색에 쓸 수 있다
const asLatin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
const utf16le = (s: string) => [...s].map((c) => `${c}\0`).join('');

function detectZip(text: string): DocFormat | null {
  // 본문 이름이 word/document2.xml 인 파일도 있다
  if (/word\/document\d*\.xml/.test(text)) return 'docx';
  if (text.includes('xl/workbook.xml')) return 'xlsx';
  if (text.includes('ppt/presentation.xml')) return 'pptx';
  if (text.includes('application/hwp+zip') || text.includes('Contents/section0.xml')) return 'hwpx';
  return null;
}

function detectOle(text: string): DocFormat | null {
  if (text.includes('HWP Document File')) return 'hwp';
  if (text.includes(utf16le('Workbook')) || text.includes(utf16le('Book'))) return 'xls';
  if (text.includes(utf16le('WordDocument'))) return 'doc';
  if (text.includes(utf16le('PowerPoint Document'))) return 'ppt';
  return null;
}

export function detectFormat(bytes: Uint8Array): DocFormat | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return detectZip(asLatin1(bytes));
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) return detectOle(asLatin1(bytes));
  return null;
}
