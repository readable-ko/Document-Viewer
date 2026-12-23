import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillChartTitle, oleToPictures } from './pptx-xml.ts';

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
