// 화면 테스트와 휴대폰 확인에 쓰는 가짜 문서를 만든다. 거래처 문서는 쓰지 않는다.
// 사용: node tools/make-test-docs.ts <폴더>
// 파일 이름은 모두 tmp- 로 시작한다. 휴대폰에 넣었다가 지울 때 다른 파일과 헷갈리지 않게 하려는 것이다.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { HTML_PASSWORD, makeEucKrHtml, makePlainHtml, makeSecureHtml } from './make-test-html.ts';
import { makeXls } from './make-xls.ts';

const day = (month: number, date: number) => new Date(Date.UTC(2026, month - 1, date));
const toBytes = async (wb: ExcelJS.Workbook) => new Uint8Array(await wb.xlsx.writeBuffer());

function widths(ws: ExcelJS.Worksheet, chars: number[]): void {
  chars.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}

// 시트 이름과 칸 주소는 tests/screen 이 그대로 쓴다
export const LONG_TITLE = '현장 자재 반입 일정과 담당자 연락처를 정리한 표입니다';
export const LONG_REMARK = '담당 부서와 연락처는 뒤쪽 시트를 봐 주세요';
export const LONG_TEXT = `${Array.from({ length: 40 }, (_, i) => `${i + 1}번째 문장입니다. 끝까지 읽을 수 있는지 봅니다.`).join(' ')} 여기가 끝입니다.`;

// 고치기용 엑셀. 날짜, 수식, 긴 글, 숨긴 열과 줄, 시트 9개, 100줄이 넘는 시트가 들어 있다
export function makeWorkbook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();

  const quote = wb.addWorksheet('견적');
  widths(quote, [12, 16, 10]);
  quote.addRow(['품목', '값', '합계']);
  quote.addRow(['수량', 3]); // B2
  quote.addRow(['단가', 1500]); // B3
  quote.addRow(['금액', { formula: 'B2*B3', result: 4500 }]); // B4
  quote.addRow(['시작', day(3, 11)]); // B5
  quote.addRow(['끝', day(3, 20), { formula: 'B6-B5', result: 9 }]); // B6, C6
  quote.addRow(['검수']); // B7 은 빈 날짜 칸
  for (const cell of ['B5', 'B6', 'B7']) quote.getCell(cell).numFmt = 'yyyy"년" m"월" d"일"';
  quote.getCell('B4').numFmt = '#,##0';
  quote.getCell('C6').numFmt = '0"일"';

  // 숨긴 열 B 와 숨긴 줄 5
  const items = wb.addWorksheet('자재');
  widths(items, [10, 8, 8, 12]);
  items.addRow([LONG_TITLE]);
  items.addRow(['품목', '숨긴 원가', '비고', LONG_REMARK]);
  for (let i = 1; i <= 7; i++) items.addRow([`철판 ${i}`, 999, '확인', i * 1200]);
  items.getColumn(2).hidden = true;
  items.getRow(5).hidden = true;

  // 오른쪽 칸이 차 있는 긴 글. 넘쳐 보일 곳이 없어서 열이 넓어져야 한다
  const blocked = wb.addWorksheet('막힌 글');
  widths(blocked, [8, 8, 8]);
  blocked.addRow([LONG_REMARK, '옆 칸', '마지막 열']);

  const long = wb.addWorksheet('긴 글');
  widths(long, [60]);
  long.addRow([LONG_TEXT]);
  long.getCell('A1').alignment = { wrapText: true };

  // 100줄이 넘으면 표를 나눠 그린다
  const list = wb.addWorksheet('긴 표');
  widths(list, [8, 8, 12]);
  for (let i = 1; i <= 150; i++) {
    const row = list.addRow([`${i}번`, 1234567890 + i, i === 2 ? LONG_REMARK : '비고']);
    row.getCell(2).numFmt = '#,##0';
  }

  for (let i = 6; i <= 9; i++) wb.addWorksheet(`시트${i}`).addRow([`${i}번째 시트`]);
  return toBytes(wb);
}

// 쪽 나눔 표시가 없는 긴 워드. 화면에는 종이보다 긴 한 쪽으로 나온다. 끝에 가로 쪽이 하나 붙는다
export function makeLongDocx(paragraphs: number): Promise<Uint8Array> {
  const zip = new JSZip();
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  zip.file('[Content_Types].xml', `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file('_rels/.rels', `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  const section = (size: string) => `<w:sectPr>${size}<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>`;
  const portrait = section('<w:pgSz w:w="11906" w:h="16838"/>');
  const landscape = section('<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>');
  const body = Array.from({ length: paragraphs }, (_, i) => `<w:p><w:r><w:t>문단 ${i + 1}번 가짜 글입니다.</w:t></w:r></w:p>`).join('');
  zip.file('word/document.xml', `${xml}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:p><w:pPr>${portrait}</w:pPr></w:p><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>가로 쪽입니다.</w:t></w:r></w:p>${landscape}</w:body></w:document>`);
  return zip.generateAsync({ type: 'uint8array' });
}

// 앱 설치 파일처럼 보이는 빈 껍데기. 설치되지 않는다
export function makeFakeApk(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('AndroidManifest.xml', '');
  zip.file('classes.dex', '');
  return zip.generateAsync({ type: 'uint8array' });
}

// 링크가 든 가짜 청첩장 워드. 바깥 주소, 전화, 문서 안 책갈피와, 안에 품은 HTML(altChunk)이 저절로 바깥으로 나가려 하는 것(이동, 스크립트, 스타일, 그림)
export function makeLinkDocx(site = 'https://evil.example'): Promise<Uint8Array> {
  const zip = new JSZip();
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const link = (attr: string, text: string) => `<w:p><w:hyperlink ${attr}><w:r><w:t>${text}</w:t></w:r></w:hyperlink></w:p>`;
  zip.file('[Content_Types].xml', `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="html" ContentType="text/html"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file('_rels/.rels', `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rWeb" Type="${office}/hyperlink" Target="${site}/wedding.apk" TargetMode="External"/><Relationship Id="rTel" Type="${office}/hyperlink" Target="tel:0000" TargetMode="External"/><Relationship Id="rHtml" Type="${office}/aFChunk" Target="chunk.html"/></Relationships>`);
  zip.file('word/chunk.html', `<html><head><meta http-equiv="refresh" content="0;url=${site}/auto"><link rel="stylesheet" href="${site}/a.css"><style>@import url("${site}/b.css");</style><script>document.title = "ran"; top.document.title = "뚫림"; top.location = "${site}/script";</script></head><body>품은 HTML<img src="${site}/p.png"></body></html>`);
  zip.file('word/document.xml', `${xml}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${office}"><w:body><w:p><w:r><w:t>가짜 모바일 청첩장</w:t></w:r></w:p>${link('r:id="rWeb"', '청첩장 보기')}${link('r:id="rTel"', '전화 걸기')}${link('w:anchor="오시는길"', '오시는 길로 가기')}<w:altChunk r:id="rHtml"/>${'<w:p/>'.repeat(120)}<w:p><w:bookmarkStart w:id="0" w:name="오시는길"/><w:r><w:t>오시는 길입니다.</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'uint8array' });
}

// 속도를 볼 때 쓰는 10,000줄 엑셀
export function makeBigWorkbook(rows = 10_000): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('자재');
  widths(ws, [6, 16, 10, 6, 10, 12, 12, 14]);
  for (let i = 1; i <= rows; i++) {
    const price = 1500 + (i % 100);
    const row = ws.addRow([i, `자재 품목 ${i}`, `규격-${i % 97}`, 'EA', price, price * i, day(1, 1 + (i % 365)), i % 5 ? '' : '비고 내용']);
    row.getCell(6).numFmt = '#,##0';
    row.getCell(7).numFmt = 'yyyy-mm-dd';
    row.eachCell((cell) => {
      cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });
  }
  return toBytes(wb);
}

// 두 쪽짜리 PDF. 기본 글꼴만 쓰므로 영문이다
export function makePdf(): Uint8Array {
  const page = (n: number) => `BT /F1 36 Tf 60 740 Td (Test page ${n}) Tj ET`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 7 0 R>>>>/Contents 4 0 R>>',
    `<</Length ${page(1).length}>>stream\n${page(1)}\nendstream`,
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 7 0 R>>>>/Contents 6 0 R>>',
    `<</Length ${page(2).length}>>stream\n${page(2)}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

// 글상자 하나씩 든 슬라이드 세 장. 배경 글(MASTER_TEXT)과 선은 슬라이드 마스터에 있고, 셋째 장은 배경을 숨긴다.
// 마스터의 제목 자리 안내(MASTER_PROMPT)는 어느 슬라이드에도 나오면 안 된다
export const MASTER_TEXT = '시험 회사 배경 글';
export const MASTER_PROMPT = '마스터 제목 편집';
export const DELETED_SLIDE = '목록에서 지운 슬라이드';
// 발표 순서는 slide3, slide1, slide2 파일이다. slide4 는 목록에서만 지워 파일에 남은 슬라이드라 보이면 안 된다
export async function makePptx(): Promise<Uint8Array> {
  const zip = new JSZip();
  const xml = (path: string, body: string) => zip.file(path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`);
  const ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const type = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = (path: string, list: [id: string, kind: string, target: string][]) =>
    xml(path, `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, kind, target]) => `<Relationship Id="${id}" Type="${type}/${kind}" Target="${target}"/>`).join('')}</Relationships>`);
  const group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const part = 'application/vnd.openxmlformats-officedocument';
  const textBox = (y: number, size: number, text: string, nvPr = '<p:nvPr/>') =>
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="글"/><p:cNvSpPr txBox="1"/>${nvPr}</p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="${y}"/><a:ext cx="7315200" cy="1371600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR" sz="${size}"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const line = '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="4" name="선"/><p:cNvCxnSpPr/><p:nvPr userDrawn="1"/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="914400" y="4572000"/><a:ext cx="7315200" cy="0"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="38100"><a:solidFill><a:srgbClr val="2563EB"/></a:solidFill></a:ln></p:spPr></p:cxnSp>';
  const prompt = textBox(228600, 2000, MASTER_PROMPT, '<p:nvPr userDrawn="1"><p:ph type="title"/></p:nvPr>');

  xml('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="${part}.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${part}.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${part}.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="${part}.theme+xml"/>${[1, 2, 3, 4].map((n) => `<Override PartName="/ppt/slides/slide${n}.xml" ContentType="${part}.presentationml.slide+xml"/>`).join('')}</Types>`);
  rels('_rels/.rels', [['rId1', 'officeDocument', 'ppt/presentation.xml']]);
  // defaultTextStyle 을 일부러 넣지 않는다. 앱이 채우지 않으면 pptx-preview 가 마스터의 도형을 그리지 않는다
  xml('ppt/presentation.xml', `<p:presentation ${ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="258" r:id="rId5"/><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  rels('ppt/_rels/presentation.xml.rels', [['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rId2', 'slide', 'slides/slide1.xml'], ['rId3', 'slide', 'slides/slide2.xml'], ['rId4', 'theme', 'theme/theme1.xml'], ['rId5', 'slide', '/ppt/slides/slide3.xml'], ['rId6', 'slide', 'slides/slide4.xml']]);
  xml('ppt/slideMasters/slideMaster1.xml', `<p:sldMaster ${ns}><p:cSld><p:spTree>${group}${prompt}${textBox(5029200, 2000, MASTER_TEXT)}${line}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`);
  rels('ppt/slideMasters/_rels/slideMaster1.xml.rels', [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]);
  xml('ppt/slideLayouts/slideLayout1.xml', `<p:sldLayout ${ns} type="blank"><p:cSld name="빈 화면"><p:spTree>${group}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  rels('ppt/slideLayouts/_rels/slideLayout1.xml.rels', [['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]);
  const color = (name: string, hex: string) => `<a:${name}><a:srgbClr val="${hex}"/></a:${name}>`;
  const font = '<a:latin typeface="Malgun Gothic"/><a:ea typeface="맑은 고딕"/><a:cs typeface=""/>';
  const three = (s: string) => s.repeat(3);
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  xml('ppt/theme/theme1.xml', `<a:theme ${ns} name="시험"><a:themeElements><a:clrScheme name="시험">${color('dk1', '000000')}${color('lt1', 'FFFFFF')}${color('dk2', '1F2937')}${color('lt2', 'E5E7EB')}${[1, 2, 3, 4, 5, 6].map((n) => color(`accent${n}`, '2563EB')).join('')}${color('hlink', '2563EB')}${color('folHlink', '7C3AED')}</a:clrScheme><a:fontScheme name="시험"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="시험"><a:fillStyleLst>${three(fill)}</a:fillStyleLst><a:lnStyleLst>${three(`<a:ln w="9525">${fill}</a:ln>`)}</a:lnStyleLst><a:effectStyleLst>${three('<a:effectStyle><a:effectLst/></a:effectStyle>')}</a:effectStyleLst><a:bgFillStyleLst>${three(fill)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`);
  for (const [n, text] of [[1, '시험 슬라이드 2'], [2, '시험 슬라이드 3'], [3, '시험 슬라이드 1'], [4, DELETED_SLIDE]] as const) {
    xml(`ppt/slides/slide${n}.xml`, `<p:sld ${ns}${n === 3 ? ' showMasterSp="0"' : ''}><p:cSld><p:spTree>${group}${textBox(914400, 4000, text)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    rels(`ppt/slides/_rels/slide${n}.xml.rels`, [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']]);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// 한글과 워드는 단위 테스트와 같은 시험 문서를 쓴다
export const testdata = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../src/engines/testdata/${name}`, import.meta.url)));

async function main(folder: string): Promise<void> {
  const files: Record<string, Uint8Array> = {
    'tmp-엑셀.xlsx': await makeWorkbook(),
    'tmp-큰엑셀.xlsx': await makeBigWorkbook(),
    'tmp-옛엑셀.xls': makeXls(),
    'tmp-한글.hwp': testdata('hwp-form.hwp'),
    'tmp-워드.docx': testdata('docx-form.docx'),
    'tmp-긴워드.docx': await makeLongDocx(150),
    'tmp-링크.docx': await makeLinkDocx(),
    'tmp-슬라이드.pptx': await makePptx(),
    'tmp-문서.pdf': makePdf(),
    'tmp-일반.html': makePlainHtml(),
    'tmp-보안.html': makeSecureHtml(),
    'tmp-ERP.xls': makeEucKrHtml(),
  };
  mkdirSync(folder, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) {
    writeFileSync(join(folder, name), bytes);
    console.log(`${name}  ${Math.round(bytes.byteLength / 1024)}KB`);
  }
  console.log(`tmp-보안.html 의 비밀번호는 ${HTML_PASSWORD}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) {
    console.error('사용: node tools/make-test-docs.ts <폴더>');
    process.exit(1);
  }
  await main(folder);
}
