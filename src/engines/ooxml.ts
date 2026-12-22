// 오피스 파일(xlsx, docx)의 zip 과 XML 을 문자열 그대로 다루는 조각들. 엑셀과 워드 고치기가 같이 쓴다.
import JSZip from 'jszip';

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e === 'amp') return '&';
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  });
}

// XML 1.0 에 넣을 수 없는 제어 문자를 지운다(탭, 줄바꿈은 둔다)
export function stripInvalidXmlChars(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

export function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? unescapeXml(m[1] ?? m[2]) : undefined;
}

export async function readPart(zip: JSZip, path: string): Promise<string> {
  const file = zip.file(path);
  if (!file) throw new Error(`파일 안에 ${path} 가 없어요`);
  return file.async('string');
}

// 날짜를 그대로 두고 다시 묶어야 같은 edits 에서 같은 바이트가 나온다.
// createFolders 를 끄지 않으면 원본에 없던 폴더 항목(xl/ 등)이 zip 에 생긴다
export function writePart(zip: JSZip, path: string, content: string): void {
  zip.file(path, content, { date: zip.file(path)?.date, createFolders: false });
}

export type Relationship = { id: string; type: string; target: string }; // target 은 zip 안 경로

// 파트 하나의 관계 목록. 파트 경로가 '' 이면 파일 전체의 관계(_rels/.rels)다. 관계가 없는 파트에는 관계 파일도 없다
export async function readRelationships(zip: JSZip, part: string): Promise<Relationship[]> {
  const dir = part.slice(0, part.lastIndexOf('/') + 1);
  const xml = await zip.file(`${dir}_rels/${part.slice(dir.length)}.rels`)?.async('string') ?? '';
  return [...xml.matchAll(/<Relationship\b[^>]*?\/?>/g)].map((m) => ({
    id: attr(m[0], 'Id') ?? '',
    type: attr(m[0], 'Type') ?? '',
    target: resolvePath(dir, attr(m[0], 'Target') ?? ''),
  }));
}

export type OoxmlFile = { zip: JSZip; path: string; xml: string }; // path 와 xml 은 본문 파트의 것

// 파일을 열고 본문 파트(xl/workbook.xml, word/document.xml)를 읽는다. word/document2.xml 처럼 이름이 다른 파일도 있다
export async function openOoxml(bytes: Uint8Array, usualPath: string): Promise<OoxmlFile> {
  const zip = await JSZip.loadAsync(bytes);
  const rels = await readRelationships(zip, '');
  const path = rels.find((r) => r.type.endsWith('/officeDocument'))?.target ?? usualPath;
  return { zip, path, xml: await readPart(zip, path) };
}

// 관계 파일의 Target 은 그 파트 폴더 기준 상대 경로이거나 / 로 시작하는 절대 경로다
function resolvePath(dir: string, target: string): string {
  const parts = (target.startsWith('/') ? target.slice(1) : dir + target).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}
