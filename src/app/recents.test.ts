import assert from 'node:assert/strict';
import { test } from 'node:test';
import { upsertRecent, withDraft, withName, type RecentMeta } from './recents.ts';

const meta = (id: string, size = 10, openedAt = 0): RecentMeta => ({ id, name: `${id}.pdf`, format: 'pdf', size, openedAt });

test('방금 연 문서가 맨 앞에 온다', () => {
  const { keep } = upsertRecent([meta('a'), meta('b')], meta('c'));
  assert.deepEqual(keep.map((m) => m.id), ['c', 'a', 'b']);
});

test('같은 파일을 다시 열면 두 줄이 되지 않고 맨 앞으로 올라온다', () => {
  const { keep, drop } = upsertRecent([meta('a'), meta('b')], meta('b', 10, 99));
  assert.deepEqual(keep.map((m) => m.id), ['b', 'a']);
  assert.equal(keep[0].openedAt, 99);
  assert.deepEqual(drop, []);
});

test('개수 한도를 넘으면 가장 오래된 문서부터 지운다', () => {
  const { keep, drop } = upsertRecent([meta('a'), meta('b')], meta('c'), { count: 2, totalBytes: 1000 });
  assert.deepEqual(keep.map((m) => m.id), ['c', 'a']);
  assert.deepEqual(drop.map((m) => m.id), ['b']);
});

test('전체 크기 한도를 넘으면 오래된 문서를 지우되 방금 연 큰 문서는 남긴다', () => {
  const { keep, drop } = upsertRecent([meta('a', 40), meta('b', 40)], meta('big', 500), { count: 10, totalBytes: 100 });
  assert.deepEqual(keep.map((m) => m.id), ['big']);
  assert.deepEqual(drop.map((m) => m.id), ['a', 'b']);
});

test('고치다 만 문서를 다시 열어도 고치던 내용이 남는다', () => {
  const list = withDraft([meta('a'), meta('b')], 'b', ['고침']);
  const { keep } = upsertRecent(list, meta('b', 10, 99));
  assert.deepEqual(keep[0], { ...meta('b', 10, 99), draft: ['고침'] });
});

test('한도를 넘어도 고치다 만 문서는 지우지 않는다', () => {
  const list = withDraft([meta('a'), meta('b'), meta('old')], 'old', ['고침']);
  const { keep, drop } = upsertRecent(list, meta('c'), { count: 2, totalBytes: 1000 });
  assert.deepEqual(keep.map((m) => m.id), ['c', 'a', 'old']);
  assert.deepEqual(drop.map((m) => m.id), ['b']);
});

test('고치던 내용을 지우면 표시도 없어지고 다른 문서는 그대로다', () => {
  const list = withDraft(withDraft([meta('a'), meta('b')], 'a', [1]), 'b', [2]);
  assert.deepEqual(withDraft(list, 'a', null), [meta('a'), { ...meta('b'), draft: [2] }]);
});

test('바꾼 이름은 같은 파일을 다시 열어도 남는다', () => {
  const list = withName([meta('a'), meta('b')], 'b', '새 이름.pdf');
  assert.deepEqual(list[1], { ...meta('b'), name: '새 이름.pdf', renamed: true });
  const { keep } = upsertRecent(list, meta('b', 10, 99));
  assert.deepEqual(keep[0], { ...meta('b', 10, 99), name: '새 이름.pdf', renamed: true });
});

test('고친 문서 표시는 다시 열어도 남는다', () => {
  const { keep } = upsertRecent([{ ...meta('a'), edited: true }], meta('a', 10, 99));
  assert.equal(keep[0].edited, true);
});

test('이름을 바꿔도 순서, 연 시각, 고치던 내용은 그대로다', () => {
  const list = withDraft([meta('a', 10, 5), meta('b', 10, 3)], 'b', ['고침']);
  assert.deepEqual(withName(list, 'b', '새 이름.pdf'), [meta('a', 10, 5), { ...meta('b', 10, 3), draft: ['고침'], name: '새 이름.pdf', renamed: true }]);
  // 목록에 없는 문서면 그대로 둔다
  assert.deepEqual(withName(list, 'x', '새 이름.pdf'), list);
});
