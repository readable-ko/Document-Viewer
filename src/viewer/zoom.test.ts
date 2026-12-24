import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clampScale, contentPointAt, currentPageIndex, doubleTapTarget, fitScale, scrollToKeep, zoomLimits,
} from './zoom.ts';

// 화면 좌표 -> 문서 좌표 -> 새 배율의 화면 좌표. 손가락 아래 점이 그대로인지 본다.
function screenPointAfter(p: { x: number; y: number }, scale: number, offset: { x: number; y: number }, scroll: { x: number; y: number }) {
  return { x: p.x * scale + offset.x - scroll.x, y: p.y * scale + offset.y - scroll.y };
}

test('A4 문서를 휴대폰 폭에 맞추는 배율', () => {
  assert.equal(fitScale(359, 794).toFixed(3), '0.452');
  assert.equal(fitScale(0, 794), 1);
});

test('손가락 아래 글자는 확대 뒤에도 손가락 아래에 있다', () => {
  const focal = { x: 200, y: 300 };
  const before = { scroll: { x: 0, y: 1200 }, offset: { x: 8, y: 8 }, scale: 0.45 };
  const p = contentPointAt(before.scroll, focal, before.offset, before.scale);
  const after = { scale: 1.2, offset: { x: 8, y: 8 } };
  const scroll = scrollToKeep(p, after.scale, after.offset, focal);
  const seen = screenPointAfter(p, after.scale, after.offset, scroll);
  assert.ok(Math.abs(seen.x - focal.x) < 1e-9 && Math.abs(seen.y - focal.y) < 1e-9);
});

test('두 손가락이 움직이면 그 점이 새 손가락 위치를 따라간다', () => {
  const start = { x: 100, y: 100 };
  const now = { x: 160, y: 140 };
  const p = contentPointAt({ x: 50, y: 400 }, start, { x: 8, y: 8 }, 1);
  const scroll = scrollToKeep(p, 2, { x: 8, y: 8 }, now);
  const seen = screenPointAfter(p, 2, { x: 8, y: 8 }, scroll);
  assert.deepEqual(seen, now);
});

test('문서 맨 앞보다 앞으로는 스크롤하지 않는다', () => {
  const p = contentPointAt({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 100, y: 8 }, 0.5);
  const scroll = scrollToKeep(p, 0.5, { x: 100, y: 8 }, { x: 300, y: 300 });
  assert.deepEqual(scroll, { x: 0, y: 0 });
});

test('배율은 허용 범위 안으로 자른다', () => {
  const limits = zoomLimits(0.45);
  assert.equal(clampScale(0.1, limits), 0.225);
  assert.equal(clampScale(10, limits), 4);
  assert.equal(clampScale(1, limits), 1);
});

test('두 번 톡: 화면 맞춤이면 크게, 크게 본 상태면 다시 맞춤', () => {
  assert.equal(doubleTapTarget(0.45, 0.45), 0.45 * 2.5);
  assert.equal(doubleTapTarget(1.2, 0.45), 0.45);
});

test('지금 보는 쪽은 화면 위 3분의 1 선을 지난 마지막 쪽', () => {
  const tops = [0, 500, 1000, 1500];
  assert.equal(currentPageIndex(tops, 0, 600), 0);
  assert.equal(currentPageIndex(tops, 400, 600), 1);
  assert.equal(currentPageIndex(tops, 1490, 600), 3);
});

test('낮은 쪽이 화면에 여럿 보여도, 끝까지 내리면 마지막 쪽이다', () => {
  const slides = [0, 200, 400, 600, 800];
  assert.equal(currentPageIndex(slides, 400, 600, 1000), 4);
  assert.equal(currentPageIndex(slides, 300, 600, 1000), 2);
  // 문서가 한 화면에 다 들어오면 첫 쪽이다
  assert.equal(currentPageIndex([0, 200], 0, 600, 600), 0);
});
