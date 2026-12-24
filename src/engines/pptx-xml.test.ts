import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillChartTitle, fillDefaultTextStyle, markBackgroundShapes, oleToPictures, slidePaths } from './pptx-xml.ts';

const pic = '<p:pic><p:blipFill><a:blip r:embed="rId3"/></p:blipFill></p:pic>';
const frame = (uri: string, inner: string) =>
  `<p:graphicFrame><a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></p:graphicFrame>`;
const OLE = 'http://schemas.openxmlformats.org/presentationml/2006/ole';
const table = frame('http://schemas.openxmlformats.org/drawingml/2006/table', '<a:tbl/>');

test('끼워 넣은 엑셀 표를 저장된 그림으로 바꾸고 다른 표는 그대로 둔다', () => {
  const ole = frame(OLE, `<mc:Choice><p:oleObj/></mc:Choice><mc:Fallback><p:oleObj>${pic}</p:oleObj></mc:Fallback>`);
  assert.equal(oleToPictures(`<p:spTree>${table}${ole}${table}</p:spTree>`), `<p:spTree>${table}${pic}${table}</p:spTree>`);
});

test('그림이 없는 개체와 개체가 없는 슬라이드는 바꾸지 않는다', () => {
  const xml = `<p:spTree>${table}${frame(OLE, '<p:oleObj/>')}</p:spTree>`;
  assert.equal(oleToPictures(xml), xml);
  assert.equal(oleToPictures(table), table);
});

const chart = (title: string, ...names: string[]) =>
  `<c:chart><c:title>${title}<c:overlay val="0"/></c:title>${names
    .map((n) => `<c:ser><c:tx><c:strRef><c:strCache><c:pt><c:v>${n}</c:v></c:pt></c:strCache></c:strRef></c:tx></c:ser>`).join('')}</c:chart>`;
const titleOf = (xml: string) => /<a:t>([^<]*)<\/a:t>/.exec(fillChartTitle(xml))?.[1];

test('적지 않은 차트 제목을 PowerPoint 처럼 채운다', () => {
  assert.equal(titleOf(chart('', '매출', '비용')), '차트 제목');
  assert.equal(titleOf(chart('', '매출')), '매출');
  assert.equal(titleOf(chart('<c:tx><c:strRef><c:strCache><c:pt><c:v>연결된 제목</c:v></c:pt></c:strCache></c:strRef></c:tx>', '매출', '비용')), '연결된 제목');
});

test('적어 둔 차트 제목은 그대로 두고, 제목을 지운 차트에는 보이지 않는 글자를 넣는다', () => {
  const written = chart('<c:tx><c:rich><a:p><a:r><a:t>월별 매출</a:t></a:r></a:p></c:rich></c:tx>', '매출');
  assert.equal(fillChartTitle(written), written);
  assert.equal(titleOf('<c:chart><c:autoTitleDeleted val="1"/></c:chart>'), '\u200B');
});

test('기본 글자 설정이 없는 발표 자료에만 PowerPoint 의 기본값을 넣는다', () => {
  const filled = fillDefaultTextStyle('<p:presentation><p:sldSz cx="1" cy="1"/></p:presentation>');
  assert.match(filled, /<p:sldSz[^>]*\/><p:defaultTextStyle><a:lvl1pPr algn="l"><a:defRPr sz="1800"\/><\/a:lvl1pPr>.*<\/p:defaultTextStyle><\/p:presentation>$/);
  assert.equal(fillDefaultTextStyle(filled), filled);
});

test('마스터에 직접 그린 도형에만 그리라는 표시를 단다', () => {
  assert.equal(markBackgroundShapes('<p:nvPr/>'), '<p:nvPr userDrawn="1"/>');
  assert.equal(markBackgroundShapes('<p:nvPr userDrawn="1"/>'), '<p:nvPr userDrawn="1"/>');
  assert.equal(markBackgroundShapes('<p:nvPr isPhoto="1"><p:extLst/></p:nvPr>'), '<p:nvPr userDrawn="1" isPhoto="1"><p:extLst/></p:nvPr>');
  assert.equal(markBackgroundShapes('<p:nvPr userDrawn="1"><p:ph type="title"/></p:nvPr><p:nvPr/>'),
    '<p:nvPr><p:ph type="title"/></p:nvPr><p:nvPr userDrawn="1"/>');
});

test('마스터의 선은 보통 도형으로 바꾼다', () => {
  assert.equal(
    markBackgroundShapes('<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="3" name="선"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr/></p:cxnSp>'),
    '<p:sp><p:nvSpPr><p:cNvPr id="3" name="선"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr/></p:sp>');
});

test('슬라이드 파일을 번호가 아니라 발표 목록의 순서로 늘어놓는다', () => {
  const rels = '<Relationships><Relationship Target="slides/slide1.xml" Id="rId2"/><Relationship Id="rId12" Target="/ppt/slides/slide10.xml"/>'
    + '<Relationship Id="rId4" Target="slides/slide2.xml"/></Relationships>';
  // slide2 는 목록에 없다. 구역 정보의 p14:sldId 는 발표 목록이 아니다
  const list = '<p:sldIdLst><p:sldId id="300" r:id="rId12"/><p:sldId r:id="rId2" id="256"/></p:sldIdLst>'
    + '<p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst>';
  assert.deepEqual(slidePaths(list, rels), ['ppt/slides/slide10.xml', 'ppt/slides/slide1.xml']);
  assert.deepEqual(slidePaths('<p:presentation/>', rels), []);
});
