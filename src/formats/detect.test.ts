import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { makeEucKrHtml } from '../../tools/make-test-html.ts';
import { detectFormat, isAppInstaller } from './detect.ts';

type Files = Record<string, string | Uint8Array>;

// 안에 든 파일을 압축하지 않고 넣는다. PowerPoint 가 표와 차트의 엑셀 파일을 이렇게 넣는다
function zipOf(files: Files): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
}

type CfbWriter = {
  utils: { cfb_new: () => unknown; cfb_add: (cfb: unknown, path: string, content: Uint8Array) => void };
  write: (cfb: unknown, opts: { type: 'array' }) => ArrayLike<number>;
};
function oleOf(...paths: string[]): Uint8Array {
  const { utils, write } = XLSX.CFB as CfbWriter;
  const cfb = utils.cfb_new();
  for (const path of paths) utils.cfb_add(cfb, path, new Uint8Array(5000));
  return Uint8Array.from(write(cfb, { type: 'array' }));
}

const MAIN = { xlsx: 'xl/workbook.xml', docx: 'word/document.xml', pptx: 'ppt/presentation.xml' } as const;

test('본문 파트 이름으로 오피스 형식을 알아본다', async () => {
  for (const [format, main] of Object.entries(MAIN)) assert.equal(detectFormat(await zipOf({ [main]: '<x/>' })), format);
  assert.equal(detectFormat(await zipOf({ 'word/document2.xml': '<x/>' })), 'docx');
});

test('다른 오피스 문서가 안에 들어 있어도 겉 문서의 형식을 알려 준다', async () => {
  const inner = {
    xlsx: await zipOf({ [MAIN.xlsx]: '<x/>' }),
    docx: await zipOf({ [MAIN.docx]: '<x/>' }),
    pptx: await zipOf({ [MAIN.pptx]: '<x/>' }),
  };
  for (const [format, main] of Object.entries(MAIN)) {
    for (const [kind, bytes] of Object.entries(inner)) {
      const outer = await zipOf({ [main]: '<x/>', [`embeddings/inner.${kind}`]: bytes });
      assert.equal(detectFormat(outer), format, `${format} 안에 ${kind}`);
    }
  }
});

test('hwpx 를 알아보고, 모르는 zip 은 null 이다', async () => {
  assert.equal(detectFormat(await zipOf({ mimetype: 'application/hwp+zip', 'Contents/content.hpf': '' })), 'hwpx');
  assert.equal(detectFormat(await zipOf({ 'Contents/section0.xml': '' })), 'hwpx');
  assert.equal(detectFormat(await zipOf({ 'a.txt': 'xl/workbook.xml' })), null);
});

test('옛 형식도 안에 든 문서에 속지 않는다', () => {
  assert.equal(detectFormat(oleOf('/Workbook')), 'xls');
  assert.equal(detectFormat(oleOf('/WordDocument')), 'doc');
  assert.equal(detectFormat(oleOf('/WordDocument', '/ObjectPool/_1/Workbook')), 'doc');
  assert.equal(detectFormat(oleOf('/Workbook', '/MBD1/WordDocument')), 'xls');
});

test('잘린 파일은 오류를 내지 않고 null 이다', async () => {
  const zip = await zipOf({ [MAIN.xlsx]: '<x/>' });
  assert.equal(detectFormat(zip.slice(0, 40)), null);
  assert.equal(detectFormat(oleOf('/Workbook').slice(0, 100)), null);
});

const ascii = (text: string) => new TextEncoder().encode(text);

test('앞에 무엇이 붙어도 첫 태그로 HTML 을 알아본다', () => {
  const html = [
    '<!DOCTYPE html><html></html>',
    '<!doctype HTML PUBLIC "-//W3C//DTD HTML 4.01//EN">',
    '\r\n\t <html xmlns:x="urn:schemas-microsoft-com:office:excel">',
    '<!-- saved from url=(0014)about:internet -->\n<!-- 둘째 --><HTML>',
    '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN">',
    '<table border="1"><tr><td>1</td></tr></table>',
    '<meta http-equiv="Content-Type" content="text/html; charset=euc-kr"><table>',
    '<script>1</script>',
    '\uFEFF<html>',
  ];
  for (const text of html) assert.equal(detectFormat(ascii(text)), 'html', text);
});

test('UTF-16 과 EUC-KR 로 적은 HTML 도 알아본다', () => {
  const text = '\uFEFF<!-- 한글 --><html>';
  const little = new Uint8Array(new Uint16Array([...text].map((c) => c.charCodeAt(0))).buffer);
  const big = little.map((_, i) => little[i ^ 1]);
  assert.equal(detectFormat(little), 'html');
  assert.equal(detectFormat(big), 'html');
  assert.equal(detectFormat(makeEucKrHtml()), 'html');
});

test('HTML 이 아닌 글과 XML 은 null 이다', () => {
  const others = [
    '', '그냥 글', '글 안의 <html> 태그', '<', '<!-- 끝나지 않은 주석 <html>', '<!-- 주석만 있다 -->',
    '<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet">',
    '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook>',
    '<svg xmlns="http://www.w3.org/2000/svg">', '<!DOCTYPE svg>', '<tablet>', '<body',
  ];
  for (const text of others) assert.equal(detectFormat(ascii(text)), null, text);
});

test('주석이 아주 많은 글에서도 멈추지 않는다', () => {
  assert.equal(detectFormat(ascii(`${'<!--a-->'.repeat(8000)}글`)), null);
});

test('앱 설치 파일을 알아보고, 문서나 잘린 파일은 설치 파일이라고 하지 않는다', async () => {
  const apk = await zipOf({ 'AndroidManifest.xml': '', 'classes.dex': '' });
  assert.equal(detectFormat(apk), null);
  assert.equal(isAppInstaller(apk), true);
  assert.equal(isAppInstaller(apk.slice(0, 60)), false);
  assert.equal(isAppInstaller(await zipOf({ [MAIN.docx]: '<x/>' })), false);
});
