// 워드 문단 고치기 시험 문서를 만든다. 거래처 문서는 쓰지 않는다. 작성자 정보(docProps)도 넣지 않는다.
// 사용: node tools/make-docx-fixture.mjs
//   src/engines/testdata/docx-form.docx    고칠 수 있는 문단과 막는 문단을 모은 신청서
//   src/engines/testdata/docx-locked.docx  같은 문서를 읽기 전용으로 잠근 것(documentProtection)
// 문단 번호는 document.xml 에서 <w:p> 가 나온 순서다. 문단을 더하거나 빼면 docx-edit.test.ts 의 번호도 고친다.
import { writeFileSync } from 'node:fs';
import JSZip from 'jszip';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
// 압축 파일 안 날짜를 고정해야 다시 만들어도 같은 바이트가 나온다
const DATE = new Date(Date.UTC(2026, 0, 1));
// 1x1 회색 점
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==';

const t = (text) => `<w:t xml:space="preserve">${text}</w:t>`;
const run = (content, rPr = '') => `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}${content}</w:r>`;
const p = (content, pPr = '') => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}${content}</w:p>`;
const cell = (content, width) =>
  `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${content}</w:tc>`;
const table = (widths, rows) =>
  `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>`
  + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')
  + `</w:tblBorders></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
  + rows.map((cells) => `<w:tr>${cells.map((c, i) => cell(c, widths[i])).join('')}</w:tr>`).join('')
  + '</w:tbl>';
const size = (halfPoints) => `<w:sz w:val="${halfPoints}"/><w:szCs w:val="${halfPoints}"/>`;
const fldChar = (type) => run(`<w:fldChar w:fldCharType="${type}"/>`);
const BY = 'w:author="시험" w:date="2026-01-01T00:00:00Z"';

// 글상자. 워드는 새 형식(Choice)과 옛 형식(Fallback)에 같은 글을 두 번 넣는다
const boxText = p(run(t('글상자 안의 글')));
const textBox = '<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>'
  + '<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1800000" cy="360000"/><wp:docPr id="10" name="글상자"/>'
  + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>'
  + '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1800000" cy="360000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
  + '<a:ln w="6350"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></wps:spPr>'
  + `<wps:txbx><w:txbxContent>${boxText}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline>`
  + '</w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape style="width:141.7pt;height:28.35pt">'
  + `<v:textbox><w:txbxContent>${boxText}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent>`;

const picture = '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="360000" cy="360000"/><wp:docPr id="11" name="그림"/>'
  + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'
  + '<pic:nvPicPr><pic:cNvPr id="11" name="그림"/><pic:cNvPicPr/></pic:nvPicPr>'
  + '<pic:blipFill><a:blip r:embed="rId6"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
  + '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="360000" cy="360000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
  + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';

const body = [
  // 0 제목. 책갈피 이름의 > 는 속성 값 안이라 태그의 끝이 아니다
  p(`<w:bookmarkStart w:id="1" w:name="제목>처음"/>${run(t('물품 신청서'), `<w:b/>${size(32)}`)}<w:bookmarkEnd w:id="1"/>`, '<w:jc w:val="center"/>'),
  '<!-- 주석 안의 <w:p>는 문단이 아니다</w:p> -->',
  table([2400, 6000], [
    [
      p(run(t('성 명'), size(22))), // 1
      p('', `<w:rPr><w:b/>${size(24)}</w:rPr>`), // 2 빈 칸. 문단 표시 서식은 12pt 굵게
    ],
    [
      // 3 서식이 섞인 칸
      p(run(t('1지망'), `<w:b/>${size(26)}`) + run(t('(지역)'), size(22)), '<w:jc w:val="center"/>'),
      // 4 여러 run 으로 쪼개진 글. 맞춤법 표시와 책갈피가 사이에 끼어 있다
      p(run(t('서울'), size(22)) + '<w:proofErr w:type="spellStart"/>' + run(t('특별'), `<w:i/>${size(22)}`)
        + '<w:proofErr w:type="spellEnd"/><w:bookmarkStart w:id="2" w:name="구"/>' + run(`<w:lastRenderedPageBreak/>${t('시 종로구')}`, size(22))
        + '<w:bookmarkEnd w:id="2"/>'),
    ],
    [
      p(run(t('비 고'), size(22))), // 5
      // 6 과 7 은 안쪽 표, 8 은 안쪽 표 다음에 꼭 있어야 하는 빈 문단
      table([2000, 2000], [[p(run(t('안쪽 칸'))), p('')]]) + '<w:p/>',
    ],
  ]),
  p(run(t('□ 기타 사항(간략히 작성)'))), // 9
  p(run(`${t('품명')}<w:tab/>${t('수량')}<w:br/>${t('단가')}`, size(22)), '<w:tabs><w:tab w:val="left" w:pos="2000"/></w:tabs>'), // 10
  '<w:p/>', // 11
  p(run(t('A&amp;B &lt;상사&gt; &quot;견적&quot;'))), // 12
  p(run(t('쪽을 나누기 전')) + run('<w:br w:type="page"/>') + run(t('쪽을 나눈 뒤'))), // 13
  p(run(textBox)), // 14. 글상자 안 문단은 15(Choice)와 16(Fallback)
  p(run(t('누리집: ')) + `<w:hyperlink r:id="rId7">${run(t('예시 링크'), '<w:u w:val="single"/>')}</w:hyperlink>`), // 17
  p(run(t('작성일: ')) + `<w:fldSimple w:instr=" DATE ">${run(t('2026-01-01'))}</w:fldSimple>`), // 18
  // 19~21 은 필드 하나(목차)에 걸친 문단이다. 20 은 보통 글자뿐이지만 필드 안이다
  p(fldChar('begin') + run('<w:instrText xml:space="preserve"> TOC \\o "1-3" </w:instrText>') + fldChar('separate') + run(t('목차 첫 줄'))),
  p(run(t('목차 가운데 줄'))),
  p(run(t('목차 끝 줄')) + fldChar('end')),
  p(run(t('수량 ')) + `<w:del w:id="20" ${BY}>${run('<w:delText>3</w:delText>')}</w:del><w:ins w:id="21" ${BY}>${run(t('5'))}</w:ins>` + run(t('개'))), // 22
  `<w:sdt><w:sdtPr><w:id w:val="101"/></w:sdtPr><w:sdtContent>${p(run(t('입력 상자 안의 글')))}</w:sdtContent></w:sdt>`, // 23
  p(run(t('담당: ')) + `<w:sdt><w:sdtPr><w:id w:val="102"/></w:sdtPr><w:sdtContent>${run(t('이름'))}</w:sdtContent></w:sdt>`), // 24
  p(run(t('도장 ')) + run(picture)), // 25
  p(run(t('각주가 달린 글')) + run('<w:footnoteReference w:id="1"/>', '<w:vertAlign w:val="superscript"/>')), // 26
  p(run(t('합계 ')) + '<m:oMath><m:r><m:t>a+b</m:t></m:r></m:oMath>'), // 27
  // 28 문단 표시에 변경 추적이 붙은 빈 문단. 새 run 으로 옮기면 안 된다
  p('', `<w:rPr><w:ins w:id="22" ${BY}/><w:b/><w:color w:val="1F4E79"/><w:rPrChange w:id="23" ${BY}><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr>`),
  p(run(t('위와 같이 신청합니다.')), '<w:jc w:val="center"/>'), // 29
  '<w:sectPr><w:headerReference w:type="default" r:id="rId3"/><w:footerReference w:type="default" r:id="rId4"/>'
    + '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1440" w:bottom="1440" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>',
].join('');

const parts = (locked) => ({
  '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
    + [['document', 'document.main'], ['styles', 'styles'], ['settings', 'settings'], ['header1', 'header'], ['footer1', 'footer'], ['footnotes', 'footnotes']]
      .map(([name, type]) => `<Override PartName="/word/${name}.xml" ContentType="${TYPE}.${type}+xml"/>`).join('')
    + '</Types>',
  '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
  'word/_rels/document.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + `<Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/settings" Target="settings.xml"/>`
    + `<Relationship Id="rId3" Type="${REL}/header" Target="header1.xml"/><Relationship Id="rId4" Type="${REL}/footer" Target="footer1.xml"/>`
    + `<Relationship Id="rId5" Type="${REL}/footnotes" Target="footnotes.xml"/><Relationship Id="rId6" Type="${REL}/image" Target="media/image1.png"/>`
    + `<Relationship Id="rId7" Type="${REL}/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>`,
  'word/document.xml': `<w:document ${W} ${R} xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"`
    + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    + ' xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
    + ` xmlns:v="urn:schemas-microsoft-com:vml" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>${body}</w:body></w:document>`,
  'word/styles.xml': `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>`
    + '<w:rFonts w:ascii="맑은 고딕" w:eastAsia="맑은 고딕" w:hAnsi="맑은 고딕"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/></w:style></w:styles>',
  'word/settings.xml': `<w:settings ${W}>${locked ? '<w:documentProtection w:edit="readOnly" w:enforcement="1"/>' : ''}`
    + '<w:defaultTabStop w:val="800"/><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr></w:settings>',
  'word/header1.xml': `<w:hdr ${W}>${p(run(t('머리말 글')))}</w:hdr>`,
  'word/footer1.xml': `<w:ftr ${W}>${p(run(t('꼬리말 글')))}</w:ftr>`,
  'word/footnotes.xml': `<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1">${p(run('<w:separator/>'))}</w:footnote>`
    + `<w:footnote w:type="continuationSeparator" w:id="0">${p(run('<w:continuationSeparator/>'))}</w:footnote>`
    + `<w:footnote w:id="1">${p(run('<w:footnoteRef/>') + run(t(' 각주 글')))}</w:footnote></w:footnotes>`,
});

for (const [name, locked] of [['docx-form', false], ['docx-locked', true]]) {
  const zip = new JSZip();
  const add = (path, data) => zip.file(path, data, { date: DATE, createFolders: false });
  for (const [path, xml] of Object.entries(parts(locked))) add(path, HEAD + xml);
  add('word/media/image1.png', Buffer.from(PNG, 'base64'));
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  writeFileSync(new URL(`../src/engines/testdata/${name}.docx`, import.meta.url), bytes);
  console.log(`${name}.docx ${bytes.length}바이트`);
}
