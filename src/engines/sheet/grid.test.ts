import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMerges, chunkStarts, layoutColumns, spillWidth, type GridCell, type GridSheet } from './grid.ts';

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

// 글자 하나를 10px 로 친다. 칸마다 여백과 테두리 6px 이 더 든다
const measure = (text: string) => text.length * 10;
const cell = (text: string, more: Partial<GridCell> = {}): GridCell => ({ text, style: {}, rowSpan: 1, colSpan: 1, ...more });
const sheet = (cells: (GridCell | null)[][], colWidths: number[], rowHeights = cells.map(() => 20)): GridSheet =>
  ({ name: '시험', colWidths, rowHeights, cells, images: [] });

test('마지막 열의 긴 글은 열을 넓히지 않고 종이 오른쪽으로 넘친다', () => {
  const s = sheet([[cell('가'), cell('가'.repeat(20))]], [50, 50]);
  assert.deepEqual(layoutColumns(s, measure, true), { colWidths: [50, 50], overhang: 156 });
  // 줄이 많은 시트에서도 같다
  assert.deepEqual(layoutColumns(s, measure, false), { colWidths: [50, 50], overhang: 156 });
});

test('오른쪽이 막힌 긴 글은 모자란 만큼만 열을 넓힌다', () => {
  const s = sheet([[cell('가'.repeat(20)), cell(''), cell('나')]], [50, 50, 50]);
  assert.deepEqual(layoutColumns(s, measure, true), { colWidths: [156, 50, 50], overhang: 0 });
  // 줄이 많은 시트에서는 엑셀처럼 자른다
  assert.deepEqual(layoutColumns(s, measure, false), { colWidths: [50, 50, 50], overhang: 0 });
});

test('숫자는 줄이 많은 시트에서도 다 보이게 열을 넓힌다', () => {
  const amount = cell('1,234,567,890', { number: true, style: { 'text-align': 'right' } });
  assert.deepEqual(layoutColumns(sheet([[amount, cell('원')]], [50, 50]), measure, false).colWidths, [136, 50]);
  const wrapped = cell('1,234,567,890', { number: true, style: { 'white-space': 'pre-wrap' } });
  assert.deepEqual(layoutColumns(sheet([[wrapped, cell('원')]], [50, 50]), measure, false).colWidths, [136, 50]);
});

test('숨긴 열과 줄에 든 글은 열 폭에 영향을 주지 않는다', () => {
  const long = cell('1234567890', { number: true });
  assert.deepEqual(layoutColumns(sheet([[cell('가'), long, cell('나')]], [50, 0, 50]), measure, true).colWidths, [50, 0, 50]);
  assert.deepEqual(layoutColumns(sheet([[long, cell('나')], [cell('가'), cell('나')]], [50, 50], [0, 20]), measure, true).colWidths, [50, 50]);
});

test('아주 긴 글은 시트 폭만큼까지만 넓힌다', () => {
  const s = sheet([[cell('가'.repeat(5000)), cell('나')], [cell('가'), cell('가'.repeat(5000))]], [50, 50]);
  assert.deepEqual(layoutColumns(s, measure, true), { colWidths: [600, 50], overhang: 600 });
});
