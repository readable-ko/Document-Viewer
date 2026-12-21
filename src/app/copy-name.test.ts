import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyName } from './copy-name.ts';

test('사본 이름에 _수정을 한 번만 붙인다', () => {
  assert.equal(copyName('견적서.xlsx', 'xlsx'), '견적서_수정.xlsx');
  assert.equal(copyName('견적서_수정.XLSX', 'xlsx'), '견적서_수정.xlsx');
  assert.equal(copyName('신청서.hwp', 'hwp'), '신청서_수정.hwp');
});

test('확장자가 없는 이름에는 확장자를 붙인다', () => {
  assert.equal(copyName('문서', 'hwp'), '문서_수정.hwp');
});
