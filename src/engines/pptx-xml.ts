// pptx-preview 가 잘못 그리는 것을 그리기 전에 XML 에서 바로잡는 조각들. 화면에 그릴 사본에만 쓴다.

// 끼워 넣은 엑셀 표 같은 개체(OLE)는 아무 표시 없이 빠진다. PowerPoint 는 개체마다 보이는 모습을 그림(p:pic)으로
// 함께 저장하므로, 개체 자리를 그 그림으로 바꾸면 라이브러리가 보통 그림처럼 그린다.

const OLE_URI = 'http://schemas.openxmlformats.org/presentationml/2006/ole';

// 슬라이드 XML 의 개체 틀을 안에 든 그림으로 바꾼다. 그림이 없는 개체와 표, 차트는 그대로 둔다
export function oleToPictures(slideXml: string): string {
  if (!slideXml.includes(OLE_URI)) return slideXml;
  return slideXml.replace(/<p:graphicFrame\b[\s\S]*?<\/p:graphicFrame>/g, (frame) =>
    frame.includes(OLE_URI) ? /<p:pic\b[\s\S]*?<\/p:pic>/.exec(frame)?.[0] ?? frame : frame);
}

// 차트 제목을 직접 적지 않았으면 pptx-preview 가 중국어 "图表标题"를 넣는다.
// PowerPoint 처럼 연결된 칸의 글, 하나뿐인 계열의 이름, "차트 제목" 순으로 채운다.
// 제목을 지운 차트에도 같은 글을 넣으므로 보이지 않는 글자(U+200B)를 준다
const titleText = (text: string) => `<c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></c:rich></c:tx>`;

export function fillChartTitle(chartXml: string): string {
  if (!/<c:chart>\s*<c:title>/.test(chartXml)) {
    return chartXml.replace('<c:chart>', `<c:chart><c:title>${titleText('\u200B')}</c:title>`);
  }
  return chartXml.replace(/(<c:chart>\s*<c:title>)([\s\S]*?)(<\/c:title>)/, (whole, open: string, body: string, close: string) => {
    if (/<a:t>[^<]+<\/a:t>/.test(body)) return whole;
    const series = chartXml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) ?? [];
    const cached = (xml: string) => /<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>[\s\S]*?<\/c:tx>/.exec(xml)?.[1];
    const title = cached(body) ?? (series.length === 1 ? cached(series[0]) : undefined) ?? '차트 제목';
    const rest = body.replace(/<c:tx>[\s\S]*?<\/c:tx>/, '');
    return `${open}${titleText(title)}${rest}${close}`;
  });
}

// 기본 글자 설정이 없는 파일이면 pptx-preview 가 슬라이드 마스터를 읽다가 멈춰, 마스터에 넣은 배경 글과 로고가 빠진다.
// 정렬이 없는 글은 가운데로 그리므로, 단계마다 PowerPoint 의 기본값인 왼쪽 정렬과 18포인트를 넣는다
const DEFAULT_TEXT_STYLE = Array.from({ length: 9 }, (_, i) =>
  `<a:lvl${i + 1}pPr algn="l"><a:defRPr sz="1800"/></a:lvl${i + 1}pPr>`).join('');

export function fillDefaultTextStyle(presentationXml: string): string {
  if (presentationXml.includes('<p:defaultTextStyle')) return presentationXml;
  return presentationXml.replace('</p:presentation>', `<p:defaultTextStyle>${DEFAULT_TEXT_STYLE}</p:defaultTextStyle></p:presentation>`);
}

// 마스터와 레이아웃에 직접 그린 도형은 모든 슬라이드에 나온다. pptx-preview 는 그중 userDrawn="1" 이 적힌 도형만 그리는데,
// PowerPoint 는 이 표시와 상관없이 자리 표시자(p:ph)가 아닌 도형을 모두 그린다. 그래서 표시를 그 기준으로 다시 단다.
// 선(p:cxnSp)은 표시가 있어도 읽지 못하므로 같은 모양의 보통 도형으로 바꾼다
export function markBackgroundShapes(masterXml: string): string {
  return masterXml
    .replace(/<(\/?)p:cxnSp>/g, '<$1p:sp>')
    .replace(/<(\/?)p:nvCxnSpPr>/g, '<$1p:nvSpPr>')
    .replace(/<(\/?)p:cNvCxnSpPr\b/g, '<$1p:cNvSpPr')
    .replace(/<p:nvPr\b([^>]*?)(\/>|>[\s\S]*?<\/p:nvPr>)/g, (_, attrs: string, rest: string) => {
      const others = attrs.replace(/\s+userDrawn="[^"]*"/, '');
      return `<p:nvPr${rest.includes('<p:ph') ? '' : ' userDrawn="1"'}${others}${rest}`;
    });
}

// 발표 순서대로 늘어놓은 슬라이드 파일 경로. pptx-preview 는 이 목록을 보지 않고 파일 번호 순서로 그린다
export function slidePaths(presentationXml: string, relsXml: string): string[] {
  const targets = new Map((relsXml.match(/<Relationship\b[^>]*>/g) ?? []).map((rel) => [attr(rel, 'Id'), attr(rel, 'Target')]));
  return (presentationXml.match(/<p:sldId\b[^>]*>/g) ?? []).map((slide) => {
    const target = targets.get(attr(slide, 'r:id')) ?? '';
    return target.startsWith('/') ? target.slice(1) : `ppt/${target}`;
  });
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
