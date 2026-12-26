// 파일 형식은 확장자나 MIME이 아니라 파일 앞부분 시그니처와 내부 구조로 판별한다.
// 안드로이드 앱들이 HWP 등에 MIME을 제각각 붙여 보내기 때문이다.
import { cfbRootNames } from '../engines/cfb.ts';

export type DocFormat = 'hwp' | 'hwpx' | 'pdf' | 'docx' | 'doc' | 'xlsx' | 'xls' | 'pptx' | 'ppt' | 'html';

const startsWith = (bytes: Uint8Array, sig: number[]) => sig.every((b, i) => bytes[i] === b);

// latin1로 풀면 바이트가 그대로 한 글자씩 대응해서 ASCII 이름 검색에 쓸 수 있다
const asLatin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

// zip 맨 끝의 목록(central directory)에 적힌 파일 이름들. 목록을 찾지 못하면 빈 배열이다.
// 파일 전체에서 이름을 찾으면 안 된다. PPT 안의 표와 차트는 엑셀 파일을 통째로 품고 있어서 엑셀로 보인다
function zipEntryNames(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return [];
  const names: string[] = [];
  let at = end - view.getUint32(end + 12, true); // 목록은 끝 표시 바로 앞에 있다
  while (at >= 0 && at + 46 <= end && view.getUint32(at, true) === 0x02014b50) {
    const nameLength = view.getUint16(at + 28, true);
    names.push(asLatin1(bytes.subarray(at + 46, at + 46 + nameLength)));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return names;
}

function detectZip(bytes: Uint8Array): DocFormat | null {
  const names = zipEntryNames(bytes);
  // 본문 이름이 word/document2.xml 인 파일도 있다
  if (names.some((n) => /^\/?word\/document\d*\.xml$/.test(n))) return 'docx';
  if (names.some((n) => /^\/?xl\/workbook\.xml$/.test(n))) return 'xlsx';
  if (names.some((n) => /^\/?ppt\/presentation\.xml$/.test(n))) return 'pptx';
  // hwpx 는 압축하지 않은 mimetype 을 맨 앞에 둔다
  if (names.includes('Contents/section0.xml') || asLatin1(bytes.subarray(0, 128)).includes('application/hwp+zip')) return 'hwpx';
  return null;
}

// 안드로이드 앱 설치 파일. 문서인 척 이름을 바꿔 보내는 일이 있어 내용으로 알아본다
export const isAppInstaller = (bytes: Uint8Array) =>
  startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && zipEntryNames(bytes).includes('AndroidManifest.xml');

function detectOle(bytes: Uint8Array): DocFormat | null {
  if (asLatin1(bytes).includes('HWP Document File')) return 'hwp';
  // 안에 든 문서의 스트림은 하위 폴더에 있다. 맨 위에 있는 이름만 본다
  const names = cfbRootNames(bytes);
  if (names.includes('Workbook') || names.includes('Book')) return 'xls';
  if (names.includes('WordDocument')) return 'doc';
  if (names.includes('PowerPoint Document')) return 'ppt';
  return null;
}

// 브라우저가 HTML 로 알아보는 첫 태그들(WHATWG MIME Sniffing). meta 는 거기 없지만 국내 ERP 가 엑셀이라며 내보내는 표가 그렇게 시작한다
const HTML_START = /^<(?:!doctype html|html|head|script|iframe|h1|div|font|table|a|style|title|b|body|br|p|meta)[\s>]/i;

function isHtml(bytes: Uint8Array): boolean {
  const utf16 = startsWith(bytes, [0xff, 0xfe]) ? 'utf-16le' : startsWith(bytes, [0xfe, 0xff]) ? 'utf-16be' : null;
  // 태그는 ASCII 라서 EUC-KR 문서도 UTF-8 로 풀어 찾을 수 있다. BOM 은 TextDecoder 가 뺀다
  let text = new TextDecoder(utf16 ?? 'utf-8').decode(bytes.subarray(0, 64 * 1024));
  for (let before = ''; before !== text;) {
    before = text;
    text = text.trimStart().replace(/^(?:<!--[^]*?-->|<\?xml\s[^]*?\?>)/i, '');
  }
  return HTML_START.test(text);
}

export function detectFormat(bytes: Uint8Array): DocFormat | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return detectZip(bytes);
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) return detectOle(bytes);
  if (isHtml(bytes)) return 'html';
  return null;
}
