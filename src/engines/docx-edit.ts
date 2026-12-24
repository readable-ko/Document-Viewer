// 워드(.docx) 문단 고치기. 원본 zip 을 열어 document.xml 에서 바뀐 글자 자리만 문자열로 고친다.
// 나머지 파트와 건드리지 않은 XML 은 그대로 둔다. 읽어서 통째로 다시 쓰면 워드만 아는 내용이 사라질 수 있다.
import type JSZip from 'jszip';
import { scanParagraphs, type DocxParagraph, type TextPiece } from './docx-xml.ts';
import { attr, escapeXml, openOoxml, readPart, readRelationships, stripInvalidXmlChars, writePart } from './ooxml.ts';
import { middleChange, type ListedPara, type ParaForEdit } from './para-edit.ts';

export type DocxParaRef = { para: number }; // document.xml 에서 <w:p> 여는 태그가 나온 순서
export type DocxEdit = { at: DocxParaRef; text: string }; // 문단 전체의 새 글자. \t 는 탭, \n 은 문단 안의 줄 나눔이다
export type DocxTarget = { at: DocxParaRef; para: ParaForEdit };
export type DocxEditResult = { bytes: Uint8Array; changed: DocxParaRef[] };

type Splice = { start: number; end: number; xml: string };

const openDocx = (bytes: Uint8Array) => openOoxml(bytes, 'word/document.xml');

// 보낸 쪽이 고치지 못하게 잠근 문서인지. 워드에서는 암호를 알아야 풀 수 있거나 읽기 전용으로만 열린다.
// 글자만 고쳐 보내면 잠근 뜻이 사라지므로 한글 배포용 문서처럼 막는다
async function isLocked(zip: JSZip, documentPath: string): Promise<boolean> {
  const settings = (await readRelationships(zip, documentPath)).find((r) => r.type.endsWith('/settings'));
  if (!settings) return false;
  const xml = await readPart(zip, settings.target);
  const protection = /<w:documentProtection\b[^>]*>/.exec(xml)?.[0] ?? '';
  const write = /<w:writeProtection\b[^>]*>/.exec(xml)?.[0] ?? '';
  return ['1', 'true', 'on'].includes(attr(protection, 'w:enforcement') ?? '')
    || !!(attr(write, 'w:hash') || attr(write, 'w:hashValue'));
}

const textOf = (pieces: TextPiece[]) => pieces.map((piece) => piece.text).join('');
const readText = ({ body }: DocxParagraph) => (body.kind === 'text' ? textOf(body.pieces) : null);

// 번호로 문단을 찾아 고칠 글자를 준다. 없는 번호면 null
export async function readParagraph(bytes: Uint8Array, at: DocxParaRef): Promise<DocxTarget | null> {
  const { zip, path, xml } = await openDocx(bytes);
  const paragraph = scanParagraphs(xml)[at.para];
  if (!paragraph) return null;
  if (await isLocked(zip, path)) return { at, para: { editable: false, reason: 'read-only' } };
  const text = readText(paragraph);
  return { at, para: text === null ? { editable: false, reason: 'object' } : { editable: true, text } };
}

// 본문의 문단 전부. 잠근 문서면 null. 그림이나 링크가 든 문단은 글자를 읽지 않으므로 text 가 비어 있다
export async function listDocxParagraphs(bytes: Uint8Array): Promise<ListedPara<DocxParaRef>[] | null> {
  const { zip, path, xml } = await openDocx(bytes);
  if (await isLocked(zip, path)) return null;
  return scanParagraphs(xml).map((p, para) => {
    const text = readText(p);
    return { at: { para }, text: text ?? '', editable: text !== null, ...(p.cell && { cell: p.cell }) };
  });
}

// 새 글자를 run 안에 넣을 XML 로 바꾼다
function textXml(text: string): string {
  return text.split(/([\t\n])/).map((part) => {
    if (part === '\t') return '<w:tab/>';
    if (part === '\n') return '<w:br/>';
    return part && `<w:t xml:space="preserve">${escapeXml(part)}</w:t>`;
  }).join('');
}

function changeParagraph(xml: string, paragraph: DocxParagraph, text: string): Splice[] {
  if (paragraph.body.kind === 'object') throw new Error('그림이나 링크가 함께 든 문단은 고칠 수 없어요');
  const { pieces, markFormat } = paragraph.body;
  const before = textOf(pieces);
  const change = middleChange(before, text);
  if (change.count === 0 && !change.text) return [];

  // 빈 문단에는 문단 표시 서식을 받은 run 을 새로 만든다. 워드에서 빈 칸에 글자를 칠 때와 같다
  if (!before) {
    const run = `<w:r>${markFormat}${textXml(text)}</w:r>`;
    const { start, openEnd, closeStart, end } = paragraph;
    if (openEnd < end) return [{ start: closeStart, end: closeStart, xml: run }];
    return [{ start, end, xml: `${xml.slice(start, end).replace(/\/>$/, '>')}${run}</w:p>` }];
  }

  // 새 글자는 이 글자의 run 에 들어가 서식을 따른다. 지운 글자가 있으면 그 첫 글자, 없으면 바로 앞 글자(맨 앞이면 첫 글자)다
  const model = change.count > 0 ? change.offset : Math.max(change.offset - 1, 0);
  const splices: Splice[] = [];
  let from = 0;
  for (const piece of pieces) {
    const { length } = piece.text;
    const within = (offset: number) => Math.min(Math.max(offset - from, 0), length);
    const cutStart = within(change.offset);
    const cutEnd = within(change.offset + change.count);
    const added = model >= from && model < from + length ? change.text : '';
    from += length;
    if (cutStart === cutEnd && !added) continue;
    if (piece.kind === 'mark' && cutStart === cutEnd) {
      // 남는 탭과 줄 나눔은 그대로 두고 옆에 넣는다
      const beside = cutStart === 0 ? piece.start : piece.end;
      splices.push({ start: beside, end: beside, xml: textXml(added) });
    } else {
      splices.push({ start: piece.start, end: piece.end, xml: textXml(piece.text.slice(0, cutStart) + added + piece.text.slice(cutEnd)) });
    }
  }
  return splices;
}

function applySplices(xml: string, splices: Splice[]): string {
  let out = '';
  let last = 0;
  for (const s of [...splices].sort((a, b) => a.start - b.start)) {
    out += xml.slice(last, s.start) + s.xml;
    last = s.end;
  }
  return out + xml.slice(last);
}

// 항상 원본에서 시작해 edits 전체를 다시 적용한다(멱등). 되돌리기는 마지막 edit 을 빼고 다시 부르면 된다.
export async function applyDocxEdits(original: Uint8Array, edits: DocxEdit[]): Promise<DocxEditResult> {
  if (edits.length === 0) return { bytes: original, changed: [] };
  const { zip, path, xml } = await openDocx(original);
  if (await isLocked(zip, path)) throw new Error('보낸 곳에서 고치지 못하게 잠근 문서예요');
  const paragraphs = scanParagraphs(xml);

  // 같은 문단을 여러 번 고쳤으면 마지막 글자만 남는다
  const texts = new Map(edits.map((e) => [e.at.para, stripInvalidXmlChars(e.text).replace(/\r\n?/g, '\n')]));
  const splices = [...texts].flatMap(([para, text]) => {
    if (!paragraphs[para]) throw new Error('고칠 문단을 찾지 못했어요');
    return changeParagraph(xml, paragraphs[para], text);
  });
  writePart(zip, path, applySplices(xml, splices));
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });

  // 저장할 바이트를 다시 읽어, 고친 문단은 넣은 글자이고 나머지 문단은 그대로인지 본다
  const saved = scanParagraphs((await openDocx(bytes)).xml);
  const same = saved.length === paragraphs.length
    && saved.every((p, para) => readText(p) === (texts.get(para) ?? readText(paragraphs[para])));
  if (!same) throw new Error('글자를 바꾸지 못했어요');
  return { bytes, changed: [...texts.keys()].map((para) => ({ para })) };
}
