// 시험 파일은 tools/make-hwp-fixture.ps1 이 PC 한컴으로 만든 합성 문서다. 거래처 문서는 쓰지 않는다.
// 글자 폭은 가짜 값이라 쪽 수가 바뀌는지는 여기서 보지 않는다(브라우저에서 진짜 글꼴로 본다).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import init, { HwpDocument } from '@rhwp/core';
import { applyHwpEdits, hitParagraph, type HwpHit, type HwpParaRef } from './hwp-edit.ts';

// 한글 한 글자는 글꼴 크기만큼, 나머지는 반만큼 넓다고 친다
(globalThis as { measureTextWidth?: (font: string, text: string) => number }).measureTextWidth = (font, text) => {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 12);
  return [...text].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e80 ? size : size * 0.55), 0);
};
await init({ module_or_path: readFileSync(createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')) });

const form = new Uint8Array(readFileSync(new URL('./testdata/hwp-form.hwp', import.meta.url)));
const locked = new Uint8Array(readFileSync(new URL('./testdata/hwp-locked.hwp', import.meta.url)));

// 시험 문서에서 누를 자리(쪽 좌표)
const AT = {
  title: [150, 140], // 문단 0 "물품 신청서"
  besideTable: [40, 166], // 표 왼쪽 여백. 표가 든 문단 1이 잡힌다
  nameCell: [130, 176], // "성 명"
  emptyCell: [230, 176], // 빈 칸
  mixedCell: [130, 195], // "1지망(지역)" 13pt 굵게 + 11pt
  equationCell: [230, 195], // "합계 [수식] 원"
  note: [150, 242], // 문단 2 "□ 기타 사항(간략히 작성)"
  closing: [150, 266], // 문단 3 "위와 같이 신청합니다."
  equationBody: [150, 290], // 문단 4 "합계: [수식] 원"
} as const;

function hit(bytes: Uint8Array, [x, y]: readonly [number, number]): HwpHit {
  const h = hitParagraph(bytes, 0, x, y);
  assert.ok(h, `${x},${y} 에서 문단을 찾지 못함`);
  return h;
}

function editableAt(bytes: Uint8Array, point: readonly [number, number]): { at: HwpParaRef; text: string } {
  const h = hit(bytes, point);
  assert.equal(h.para.editable, true);
  return { at: h.at, text: h.para.editable ? h.para.text : '' };
}

// 저장된 바이트를 다시 열어 문단 글자와 글자마다의 서식("13B", "11")을 읽는다
function readBack(bytes: Uint8Array, at: HwpParaRef): { text: string; formats: string[] } {
  const doc = new HwpDocument(bytes);
  try {
    const format = (json: string) => {
      const o = JSON.parse(json) as { fontSize: number; bold: boolean };
      return `${o.fontSize / 100}${o.bold ? 'B' : ''}`;
    };
    if (at.kind === 'body') {
      const len = doc.getParagraphLength(at.section, at.para);
      return {
        text: doc.getTextRange(at.section, at.para, 0, len),
        formats: Array.from({ length: len }, (_, i) => format(doc.getCharPropertiesAt(at.section, at.para, i))),
      };
    }
    const path = JSON.stringify(at.path);
    const len = doc.getCellParagraphLengthByPath(at.section, at.parentPara, path);
    return {
      text: doc.getTextInCellByPath(at.section, at.parentPara, path, 0, len),
      formats: Array.from({ length: len }, (_, i) => format(doc.getCellCharPropertiesAtByPath(at.section, at.parentPara, path, i))),
    };
  } finally {
    doc.free();
  }
}

test('누른 자리의 문단 글자를 준다. 제목 문단(구역 정의가 든 첫 문단)도 고칠 수 있다', () => {
  assert.equal(editableAt(form, AT.title).text, '물품 신청서');
  assert.equal(editableAt(form, AT.nameCell).text, '성 명');
  assert.equal(editableAt(form, AT.note).text, '□ 기타 사항(간략히 작성)');
});

test('빈 칸을 채우면 그 칸의 글자 서식을 받는다', () => {
  const cell = editableAt(form, AT.emptyCell);
  assert.equal(cell.text, '');
  const before = readBack(form, cell.at);
  const result = applyHwpEdits(form, [{ at: cell.at, text: '홍길동' }]);
  const after = readBack(result.bytes, cell.at);
  assert.equal(after.text, '홍길동');
  assert.deepEqual(after.formats, ['10', '10', '10']);
  assert.equal(before.text, '');
  assert.deepEqual(result.changed, [cell.at]);
});

test('서식이 섞인 칸은 가운데만 바꿔 앞 서식이 남고, 새 글자는 옆 글자 서식을 따른다', () => {
  const cell = editableAt(form, AT.mixedCell);
  assert.equal(cell.text, '1지망(지역)');
  const result = applyHwpEdits(form, [{ at: cell.at, text: '1지망(서울특별시)' }]);
  const after = readBack(result.bytes, cell.at);
  assert.equal(after.text, '1지망(서울특별시)');
  assert.deepEqual(after.formats, ['13B', '13B', '13B', '11', '11', '11', '11', '11', '11', '11']);
});

test('본문 문단을 고쳐도 다른 문단은 그대로다', () => {
  const note = editableAt(form, AT.note);
  const closing = editableAt(form, AT.closing);
  const result = applyHwpEdits(form, [{ at: note.at, text: '□ 기타 사항: 없음' }]);
  assert.equal(readBack(result.bytes, note.at).text, '□ 기타 사항: 없음');
  assert.equal(readBack(result.bytes, closing.at).text, '위와 같이 신청합니다.');
});

test('같은 문단을 여러 번 고치면 마지막 글자만 남는다', () => {
  const note = editableAt(form, AT.note);
  const result = applyHwpEdits(form, [{ at: note.at, text: '첫째' }, { at: note.at, text: '둘째' }]);
  assert.equal(readBack(result.bytes, note.at).text, '둘째');
  assert.equal(result.changed.length, 1);
});

test('같은 edits 를 두 번 적용하면 같은 바이트가 나온다', () => {
  const cell = editableAt(form, AT.mixedCell);
  const note = editableAt(form, AT.note);
  const edits = [{ at: cell.at, text: '2지망(부산)' }, { at: note.at, text: '□ 없음' }];
  const a = applyHwpEdits(form, edits);
  const b = applyHwpEdits(form, edits);
  assert.deepEqual(a.bytes, b.bytes);
  assert.equal(readBack(a.bytes, cell.at).text, '2지망(부산)');
});

test('줄바꿈은 같은 문단 안의 줄 나눔이 되어 문단 수가 바뀌지 않는다', () => {
  const note = editableAt(form, AT.note);
  const closing = editableAt(form, AT.closing);
  const result = applyHwpEdits(form, [{ at: note.at, text: '첫 줄\n둘째 줄' }]);
  assert.equal(readBack(result.bytes, note.at).text, '첫 줄\n둘째 줄');
  assert.equal(readBack(result.bytes, closing.at).text, '위와 같이 신청합니다.');
});

test('표, 수식 같은 개체가 든 문단은 고치지 못한다', () => {
  for (const point of [AT.equationBody, AT.equationCell, AT.besideTable]) {
    const h = hit(form, point);
    assert.deepEqual(h.para, { editable: false, reason: 'object' }, `${point}`);
    assert.throws(() => applyHwpEdits(form, [{ at: h.at, text: '바꿈' }]));
  }
});

test('고른 문단과 고친 문단의 자리를 쪽 좌표로 준다. 빈 칸은 칸 전체다', () => {
  const empty = hit(form, AT.emptyCell);
  assert.equal(empty.marks.length, 1);
  const [box] = empty.marks;
  assert.ok(box.x <= AT.emptyCell[0] && AT.emptyCell[0] <= box.x + box.width);
  assert.ok(box.y <= AT.emptyCell[1] && AT.emptyCell[1] <= box.y + box.height);
  const result = applyHwpEdits(form, [{ at: empty.at, text: '홍길동' }]);
  assert.equal(result.marks.length, 1);
  assert.equal(result.marks[0].page, 0);
  assert.equal(result.pagesBefore, 1);
});

test('배포용(읽기 전용) 문서는 고치지 못한다', () => {
  const h = hit(locked, AT.note);
  assert.deepEqual(h.para, { editable: false, reason: 'read-only' });
  assert.throws(() => applyHwpEdits(locked, [{ at: h.at, text: '바꿈' }]));
});
