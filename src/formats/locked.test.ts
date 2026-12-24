import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as XLSX from 'xlsx';
import { isLocked } from './locked.ts';

type Cfb = { utils: { cfb_new: () => unknown; cfb_add: (c: unknown, path: string, data: Uint8Array) => void }; write: (c: unknown, o: { type: 'array' }) => ArrayLike<number> };
const CFB = XLSX.CFB as unknown as Cfb;
function ole(files: Record<string, number[]>): Uint8Array {
  const cfb = CFB.utils.cfb_new();
  for (const [path, data] of Object.entries(files)) CFB.utils.cfb_add(cfb, path, Uint8Array.from(data));
  return Uint8Array.from(CFB.write(cfb, { type: 'array' }));
}
const BOF = [0x09, 0x08, 2, 0, 0, 6];
const EOF = [0x0a, 0, 0, 0];
const FILEPASS = [0x2f, 0, 2, 0, 1, 0];

test('암호를 건 docx, xlsx, pptx', () => {
  assert.equal(isLocked(ole({ '/EncryptionInfo': [1], '/EncryptedPackage': [1] })), true);
});

test('암호를 건 xls 만 고른다. 시트 데이터에 같은 숫자가 있어도 속지 않는다', () => {
  assert.equal(isLocked(ole({ '/Workbook': [...BOF, ...FILEPASS, ...EOF] })), true);
  assert.equal(isLocked(ole({ '/Workbook': [...BOF, ...EOF, ...FILEPASS] })), false);
});

test('암호를 건 한글 문서', () => {
  const hwp = new Uint8Array(readFileSync(new URL('../engines/testdata/hwp-form.hwp', import.meta.url)));
  assert.equal(isLocked(hwp), false);
  const locked = hwp.slice();
  const header = Buffer.from(locked.buffer).indexOf('HWP Document File');
  locked[header + 36] |= 0x02;
  assert.equal(isLocked(locked), true);
});

test('알 수 없는 파일은 암호 파일이 아니다', () => {
  assert.equal(isLocked(new Uint8Array(100)), false);
  assert.equal(isLocked(new Uint8Array(0)), false);
});
