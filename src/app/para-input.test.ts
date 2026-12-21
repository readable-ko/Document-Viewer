import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typedText } from './para-input.ts';

test('줄바꿈이 없는 입력은 그대로 둔다', () => {
  assert.deepEqual(typedText('성 명', '성 명 홍'), { text: '성 명 홍', submit: false });
});

test('새로 친 Enter 는 지우고 바꾸기로 본다', () => {
  assert.deepEqual(typedText('홍길', '홍길동\n'), { text: '홍길동', submit: true });
  assert.deepEqual(typedText('물품 신청서', '물품 \n신청서'), { text: '물품 신청서', submit: true });
});

test('원래 문단에 있던 줄바꿈은 남긴다', () => {
  assert.deepEqual(typedText('첫 줄\n둘째 줄', '첫 줄\n둘째 줄입니다'), { text: '첫 줄\n둘째 줄입니다', submit: false });
  assert.deepEqual(typedText('첫 줄\n둘째 줄', '첫 줄\n둘째 줄!\n'), { text: '첫 줄\n둘째 줄!', submit: true });
});

test('붙여 넣은 여러 줄은 공백으로 잇는다', () => {
  assert.deepEqual(typedText('', '서울\n부산\r\n대구'), { text: '서울 부산 대구', submit: false });
});
