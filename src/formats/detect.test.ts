import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { detectFormat } from './detect.ts';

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
