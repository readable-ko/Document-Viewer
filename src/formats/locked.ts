// 열지 못한 문서가 암호 때문인지 알아본다. 열기에 실패한 뒤에만 부른다.
// 암호 표시가 있어도 암호 없이 열리는 파일이 있어서(편집만 막은 PDF 등), 미리 막지 않는다.
import { cfbRootNames, readCfbStream } from '../engines/cfb.ts';
import { detectFormat } from './detect.ts';

// .xls 맨 앞부분(BOF 부터 첫 EOF 까지)에 FILEPASS 레코드가 있으면 암호가 걸린 파일이다
function xlsHasPassword(book: Uint8Array): boolean {
  const view = new DataView(book.buffer, book.byteOffset, book.byteLength);
  for (let at = 0; at + 4 <= book.length; at += 4 + view.getUint16(at + 2, true)) {
    const type = view.getUint16(at, true);
    if (type === 0x2f) return true;
    if (type === 0x0a) return false;
  }
  return false;
}

export function isLocked(bytes: Uint8Array): boolean {
  switch (detectFormat(bytes)) {
    case null: // 암호를 건 docx, xlsx, pptx 는 zip 이 아니라 OLE 안에 통째로 암호화해서 넣는다
      return bytes[0] === 0xd0 && cfbRootNames(bytes).includes('EncryptedPackage');
    case 'xls': {
      const book = readCfbStream(bytes, '/Workbook', '/Book');
      return !!book && xlsHasPassword(book);
    }
    case 'hwp': {
      // 서명 32바이트, 버전 4바이트 다음이 속성이다. 두 번째 비트가 암호 여부다
      const header = readCfbStream(bytes, '/FileHeader');
      return !!header && (header[36] & 0x02) !== 0;
    }
    case 'pdf':
      return new TextDecoder('latin1').decode(bytes).includes('/Encrypt');
    default:
      return false;
  }
}
