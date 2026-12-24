import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMerges, chunkStarts, spillWidth, type GridCell } from './grid.ts';

const grid = (rows: number): (GridCell | null)[][] =>
  Array.from({ length: rows }, () => Array.from({ length: 2 }, () => ({ text: '', style: {}, rowSpan: 1, colSpan: 1 })));

test('줄이 많은 시트만 나눈다', () => {
  assert.deepEqual(chunkStarts([]), [0]);
  assert.deepEqual(chunkStarts(grid(100)), [0]);
  assert.deepEqual(chunkStarts(grid(250)), [0, 100, 200]);
});

test('세로로 병합한 칸은 두 묶음으로 갈라지지 않는다', () => {
  const cells = grid(300);
  // 98~105번째 줄과 104~110번째 줄이 이어서 병합돼 있다
  applyMerges(cells, [{ s: { r: 97, c: 0 }, e: { r: 104, c: 0 } }, { s: { r: 103, c: 1 }, e: { r: 109, c: 1 } }], { r: 0, c: 0 });
  assert.deepEqual(chunkStarts(cells), [0, 110, 210]);
});

test('긴 글은 다음 글이 나오기 전 빈칸까지만 넘친다', () => {
  const cell = (text: string, style = {}): GridCell => ({ text, style, rowSpan: 1, colSpan: 1 });
  const widths = [10, 20, 30, 40];
  assert.equal(spillWidth([cell('긴 글'), cell(''), cell(''), cell('다음')], 0, widths), 50);
  assert.equal(spillWidth([cell('긴 글'), cell('다음'), cell(''), cell('')], 0, widths), 0);
  // 병합으로 가려진 칸(null)은 넘어가지 않는다
  assert.equal(spillWidth([cell('긴 글'), cell(''), null, cell('')], 0, widths), 20);
  assert.equal(spillWidth([cell('1,500', { 'text-align': 'right' }), cell('')], 0, widths), 0);
  assert.equal(spillWidth([cell('줄 바꿈', { 'white-space': 'pre-wrap' }), cell('')], 0, widths), 0);
});
