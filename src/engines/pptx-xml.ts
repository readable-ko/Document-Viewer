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
