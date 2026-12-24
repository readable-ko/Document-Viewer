// word/document.xml 을 문자열 그대로 읽는 스캐너. 문단 번호는 <w:p> 여는 태그가 나온 순서다.
// 렌더러(문단에 번호 붙이기)와 고치기 엔진이 모두 scanParagraphs 하나로 세어서 번호가 어긋나지 않는다.
import { attr, unescapeXml } from './ooxml.ts';

// 글자가 나온 자리 하나. 자리(start, end)는 요소 전체의 위치다
export type TextPiece = {
  kind: 'text' | 'mark'; // <w:t> 이거나, 한 글자로 읽는 <w:tab/>(\t)과 <w:br/>(\n)
  start: number;
  end: number;
  text: string;
};

// 문단 하나. 위치는 모두 document.xml 문자열 안의 자리다. 빈 태그(<w:p/>)는 세 끝이 모두 같다
export type DocxParagraph = {
  start: number;
  openEnd: number; // 여는 태그의 > 다음
  closeStart: number; // </w:p> 자리
  end: number;
  body:
    | { kind: 'text'; pieces: TextPiece[]; markFormat: string } // markFormat 은 문단 표시 서식(<w:rPr>). 빈 문단에 글자를 넣을 때 쓴다
    | { kind: 'object' }; // 글자만 바꾸면 안 되는 문단
  cell?: { row: number; col: number }; // 표 안이면 가장 안쪽 줄의 번호(문서 전체에서 나온 순서)와 그 줄의 몇 번째 칸인지
};

type XmlElement = { name: string; start: number; openEnd: number; closeStart: number; end: number; children: XmlElement[] };

// 이 안의 문단만 고친다. 글상자는 같은 글이 Choice 와 Fallback 에 두 번 있어서 한쪽만 바뀐다. sdt 는 값이 따로 연결될 수 있다
const PARA_PARENTS: ReadonlySet<string> = new Set(['w:document', 'w:body', 'w:tbl', 'w:tr', 'w:tc']);
// 있어도 글자를 바꾸는 데 문제가 없는 것. 여기에 없는 것(링크, 필드, 변경 추적, 그림, 각주 등)이 있으면 그 문단은 막는다
const HARMLESS_IN_PARA: ReadonlySet<string> = new Set(['w:pPr', 'w:bookmarkStart', 'w:bookmarkEnd', 'w:proofErr']);
const HARMLESS_IN_RUN: ReadonlySet<string> = new Set(['w:rPr', 'w:lastRenderedPageBreak']);
// 문단 표시 서식에 든 변경 추적. 글자 서식으로 옮기면 안 된다
const TRACKED_MARK: ReadonlySet<string> = new Set(['w:ins', 'w:del', 'w:moveFrom', 'w:moveTo', 'w:rPrChange']);

export function scanParagraphs(xml: string): DocxParagraph[] {
  const found: DocxParagraph[] = [];
  const openTag = (el: XmlElement) => xml.slice(el.start, el.openEnd);
  const keepsSpace = (el: XmlElement, inherited: boolean) => {
    const space = attr(openTag(el), 'xml:space');
    return space === undefined ? inherited : space === 'preserve';
  };

  // 워드가 보여 주는 대로 읽는다(워드에서 확인): preserve 가 아니면 <w:t> 양끝 공백을 버리고, 줄바꿈 글자는 공백으로 본다
  function readText(el: XmlElement, inherited: boolean): string | null {
    const raw = xml.slice(el.openEnd, el.closeStart);
    if (raw.includes('<')) return null; // 글자 사이에 CDATA 나 주석이 낀 드문 경우는 건드리지 않는다
    const text = unescapeXml(raw);
    return (keepsSpace(el, inherited) ? text : text.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')).replace(/\r\n?|\n/g, ' ');
  }

  function readPiece(el: XmlElement, space: boolean): TextPiece | null {
    const at = { start: el.start, end: el.end };
    if (el.name === 'w:t') {
      const text = readText(el, space);
      return text === null ? null : { kind: 'text', ...at, text };
    }
    if (el.name === 'w:tab') return { kind: 'mark', ...at, text: '\t' };
    // 쪽 나눔과 단 나눔은 글자로 보여 줄 수 없다
    if (el.name === 'w:br' && (attr(openTag(el), 'w:type') ?? 'textWrapping') === 'textWrapping') return { kind: 'mark', ...at, text: '\n' };
    return null;
  }

  // 허용한 것만 든 문단이면 글자 조각을 준다
  function readPieces(p: XmlElement, space: boolean): TextPiece[] | null {
    const pieces: TextPiece[] = [];
    for (const el of p.children) {
      if (HARMLESS_IN_PARA.has(el.name)) continue;
      if (el.name !== 'w:r') return null;
      const runSpace = keepsSpace(el, space);
      for (const child of el.children) {
        if (HARMLESS_IN_RUN.has(child.name)) continue;
        const piece = readPiece(child, runSpace);
        if (!piece) return null;
        pieces.push(piece);
      }
    }
    return pieces;
  }

  function readMarkFormat(p: XmlElement): string {
    const rPr = p.children.find((el) => el.name === 'w:pPr')?.children.find((el) => el.name === 'w:rPr');
    const kept = (rPr?.children ?? []).filter((el) => !TRACKED_MARK.has(el.name)).map((el) => xml.slice(el.start, el.end)).join('');
    return kept && `<w:rPr>${kept}</w:rPr>`;
  }

  let rowCount = 0;
  // field.depth 는 지금까지 열려 있는 필드 수다. 목차처럼 여러 문단에 걸친 필드의 가운데 문단은 글자만 있어도 막는다
  function walk(el: XmlElement, plain: boolean, space: boolean, field: { depth: number }, cell?: { row: number; col: number }): void {
    const inner = keepsSpace(el, space);
    if (el.name === 'w:p') {
      const { start, openEnd, closeStart, end } = el;
      const pieces = plain && field.depth === 0 ? readPieces(el, inner) : null;
      found.push({
        start, openEnd, closeStart, end,
        body: pieces ? { kind: 'text', pieces, markFormat: readMarkFormat(el) } : { kind: 'object' },
        ...(cell && { cell }),
      });
    } else if (el.name === 'w:fldChar') {
      const type = attr(openTag(el), 'w:fldCharType');
      if (type === 'begin') field.depth++;
      else if (type === 'end') field.depth = Math.max(0, field.depth - 1);
    }
    // 글상자 안의 글은 바깥 글과 따로 흐른다
    const innerField = el.name === 'w:txbxContent' ? { depth: 0 } : field;
    const row = el.name === 'w:tr' ? rowCount++ : -1;
    let col = 0;
    for (const child of el.children) {
      const at = row >= 0 && child.name === 'w:tc' ? { row, col: col++ } : cell;
      walk(child, plain && PARA_PARENTS.has(el.name), inner, innerField, at);
    }
  }

  for (const el of parseElements(xml)) walk(el, true, false, { depth: 0 });
  return found;
}

// 태그의 위치만 모은 나무. 글자, 주석, CDATA 는 요소 사이의 빈 자리로 남는다
function parseElements(xml: string): XmlElement[] {
  const top: XmlElement[] = [];
  const open: XmlElement[] = [];
  let at = xml.indexOf('<');
  while (at >= 0) {
    let next: number;
    if (xml.startsWith('<!--', at)) next = endOf(xml, '-->', at + 4);
    else if (xml.startsWith('<![CDATA[', at)) next = endOf(xml, ']]>', at);
    else if (xml.startsWith('<?', at)) next = endOf(xml, '?>', at);
    else if (xml[at + 1] === '/') {
      next = endOf(xml, '>', at);
      const el = open.pop();
      if (el?.name !== xml.slice(at + 2, next - 1).trimEnd()) throw unreadable();
      el.closeStart = at;
      el.end = next;
    } else {
      next = tagEnd(xml, at);
      const name = /^[^\s/>]+/.exec(xml.slice(at + 1, next))?.[0] ?? '';
      const el: XmlElement = { name, start: at, openEnd: next, closeStart: next, end: next, children: [] };
      (open.at(-1)?.children ?? top).push(el);
      if (xml[next - 2] !== '/') open.push(el);
    }
    at = xml.indexOf('<', next);
  }
  if (open.length > 0) throw unreadable();
  return top;
}

const unreadable = () => new Error('문서 내용(XML)을 읽지 못했어요');

function endOf(xml: string, mark: string, from: number): number {
  const at = xml.indexOf(mark, from);
  if (at < 0) throw unreadable();
  return at + mark.length;
}

// 여는 태그의 > 다음 자리. 따옴표 안의 > 는 속성 값이다
function tagEnd(xml: string, from: number): number {
  let quote = '';
  for (let i = from; i < xml.length; i++) {
    const c = xml[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i + 1;
  }
  throw unreadable();
}

const PARA_MARK = /(?:^|\s)dv-p-(\d+)(?:\s|$)/;
// 화면의 문단에 붙이는 이름. 책갈피 이름과 CSS 클래스에 같이 쓴다
export const paraMark = (para: number) => `dv-p-${para}`;
export function paraOfMark(mark: string): number | null {
  const m = PARA_MARK.exec(mark);
  return m ? Number(m[1]) : null;
}

// 문단마다 번호를 적은 책갈피를 맨 앞에 넣은 사본. 화면에 그릴 때만 쓰고 저장하지 않는다
export function tagParagraphs(xml: string): string {
  let out = '';
  let last = 0;
  scanParagraphs(xml).forEach((p, para) => {
    const head = xml.slice(last, p.openEnd);
    const mark = `<w:bookmarkStart w:id="0" w:name="${paraMark(para)}"/>`;
    // 빈 태그 <w:p/> 는 여는 태그와 닫는 태그로 나눈다
    out += p.openEnd === p.end ? `${head.replace(/\/>$/, '>')}${mark}</w:p>` : head + mark;
    last = p.openEnd;
  });
  return out + xml.slice(last);
}
