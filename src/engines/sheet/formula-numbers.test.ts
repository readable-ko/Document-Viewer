import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasAdjustableNumber, mentionsSheet, replaceNumbers, shiftFormula } from './formula-numbers.ts';

test('곱하고 나누는 숫자, 비율, 큰 금액을 더하는 숫자는 고칠 수 있다', () => {
  for (const formula of [
    'ROUND(C6*1.1,0)', '1.1*C6', 'C6/1.1', 'C6 * 1.1', 'C6*12.6%', 'C6*(1+10%)', 'C6*(1+0.1)', 'C6+5000', 'C6*-1.5', 'C6*1E3', 'C6*1.5E-3', 'C6^2',
    'SUBTOTAL(9,A1:A3)*1.1', "'sheet 1'!A1*1.1", '합계*1.1', '세율1*1.1', '표[단가 2]*1.1', 'IF(A1="1*2",1.1*B1,0)', 'SUM(3:5)*1.1', 'IFERROR(A1*1.1,#N/A)',
  ]) assert.equal(hasAdjustableNumber(formula), true, formula);
});

test('자리 번호, 함수 인자, 줄 번호 매기기, 글자 안의 숫자는 고칠 수 없다', () => {
  for (const formula of [
    'A1', 'A1*B1', 'A2+1', '1+A2', 'ROW()-6', 'G13*(1-G14)', 'ROUND(C6*D6,0)', 'ROUNDDOWN(C6*D6,-3)', 'ROUNDDOWN(C6*D6,-1000)', 'IF(A1>0,-5000,0)',
    'SUBTOTAL(9,A1:A9)', 'SUBTOTAL(9,A1:A9)*B1', 'IF(A1>100,B1,0)', '"1.1*2"&A1', '"가""1.1*2"&A1', "'sheet 1*2'!A1*B1", '1월!A1*B1', 'SUM(3:5)', 'B1*SUM(3:5)', 'B1/3:5',
    'A1*단가2', 'A1*LOG10(B1)', '표[1.1]*A1', 'A1/#DIV/0!', 'SUM({1,2;3,4})*A1', '',
  ]) assert.equal(hasAdjustableNumber(formula), false, formula);
});

test('고칠 수 있는 숫자만 바꾸고 나머지는 원래 글을 그대로 쓴다', () => {
  for (const [original, proposed, expected] of [
    ['ROUND(C6*1.1,0)', '=ROUND(C6*1.12,0)', 'ROUND(C6*1.12,0)'],
    ['=ROUND(C6*10%,0)', 'ROUND(C6*12%,0)', '=ROUND(C6*12%,0)'],
    // 띄어쓰기와 대소문자는 달라도 되지만 원래 것이 남는다
    ['Round( C6 * 1.1, 0 )', ' =ROUND(c6*1.12,0)', 'Round( C6 * 1.12, 0 )'],
    ['1.1*C6+C7*1.1', '=1.2*C6+C7*1.3', '1.2*C6+C7*1.3'],
    ['C6*(1+0.1)', '=C6*(1+0.12)', 'C6*(1+0.12)'],
    ["'한 글'!A1*1.1&\"원 1.1\"", "='한 글'!A1*1.2&\"원 1.1\"", "'한 글'!A1*1.2&\"원 1.1\""],
    // 엑셀 화면에는 보이지 않는 앞글자다
    ['_xlfn.IFS(A1>1,A1*1.1)', '=IFS(A1>1,A1*1.2)', '_xlfn.IFS(A1>1,A1*1.2)'],
    ['C6*1.1', '=C6*1.1', 'C6*1.1'],
  ]) assert.equal(replaceNumbers(original, proposed), expected, proposed);
});

test('숫자 말고 다른 것이 달라졌으면 받지 않는다', () => {
  const original = 'ROUND(C6*1.1,0)&IF(A1="가 A",A2+1,"")';
  assert.equal(replaceNumbers(original, original.replace('1.1', '1.2')), original.replace('1.1', '1.2'));
  for (const [from, to] of [
    ['C6', 'C7'], ['C6', '$C$6'], ['ROUND', 'ROUNDUP'], ['*', '/'], ['1.1', '1.1+1'], ['1.1', '-1.1'], ['1.1', '12%'], ['1.1', 'C7'], ['1.1', '(1.1)'],
    ['1.1', ''], ['1.1', '1,200'], ['1.1', '1 200'], ['1.1', '1e3'], ['1.1', '1.2.3'], ['1.1', '9'.repeat(400)],
    // 자릿수, 줄 번호, 글자
    [',0)', ',1)'], ['A2+1', 'A2+2'], ['가 A', '가A'], ['가 A', '가 a'],
  ]) assert.equal(replaceNumbers(original, original.replace(from, to)), undefined, to);
  for (const text of ['', '=', '517000', '협의']) assert.equal(replaceNumbers('C6*1.1', text), undefined, text);
});

// 답은 모두 공유 수식이 든 파일을 Excel 로 열어서 본 것이다
test('채운 수식을 엑셀처럼 옆 칸과 아래 칸의 주소로 옮긴다', () => {
  for (const [formula, right, down] of [
    ['$B$2*B$2*$B2*1.1', '$B$2*C$2*$B2*1.1', '$B$2*B$2*$B3*1.1'],
    ['IF(B2="B2",1,C2*1.1)', 'IF(C2="B2",1,D2*1.1)', 'IF(B3="B2",1,C3*1.1)'],
    ['SUM(100:100)*1.1', 'SUM(100:100)*1.1', 'SUM(101:101)*1.1'],
    ['SUM($100:101)*1.1', 'SUM($100:101)*1.1', 'SUM($100:102)*1.1'],
    ['SUM($AA:AB)*1.1', 'SUM($AA:AC)*1.1', 'SUM($AA:AB)*1.1'],
    ['SUM(B2:C3 C3:D4)*1.1', 'SUM(C2:D3 D3:E4)*1.1', 'SUM(B3:C4 C4:D5)*1.1'],
    ['LOG10(B2)*내용1*ABC1D*1.1', 'LOG10(C2)*내용1*ABC1D*1.1', 'LOG10(B3)*내용1*ABC1D*1.1'],
    ['SUM({1,2;3,4})*B2*10%+5000', 'SUM({1,2;3,4})*C2*10%+5000', 'SUM({1,2;3,4})*B3*10%+5000'],
    ['IFERROR(B2/0,#N/A)*1.1', 'IFERROR(C2/0,#N/A)*1.1', 'IFERROR(B3/0,#N/A)*1.1'],
    ['XFD2+B1048576', 'A2+C1048576', 'XFD3+B1'],
  ]) {
    assert.equal(shiftFormula(formula, 0, 1), right);
    assert.equal(shiftFormula(formula, 1, 0), down);
  }
});

test('시트 이름이 든 공유 수식은 옮기지 않는다. 엑셀은 그런 파일을 열지 않는다', () => {
  for (const formula of ["'Q1'!B2*1.1", 'Q1!B2*1.1', 'SUM(Q1:Q2!B2)*1.1', "SUM('Q1'!100:100)*1.1"]) assert.equal(shiftFormula(formula, 1, 0), undefined, formula);
  assert.equal(shiftFormula('IF(B2="가!A1",#REF!,#DIV/0!)', 1, 0), 'IF(B3="가!A1",#REF!,#DIV/0!)');
});

test('수식에 시트 이름이 나오는지 안다', () => {
  for (const formula of [
    '원가!A1*1.1', "'원가'!A1*1.1", 'SUM(원가:견적!A1)', "SUM('견적:원가'!A1)", 'INDIRECT("원가!A1")*1.1',
  ]) assert.equal(mentionsSheet(formula, ['원가']), true, formula);
  assert.equal(mentionsSheet("'O''Neil DB'!A1", ["o'neil db"]), true);
  for (const formula of ['원가표!A1*1.1', "'원가 표'!A1*1.1", 'A1*1.1']) assert.equal(mentionsSheet(formula, ['원가', 'a', '1.']), false, formula);
});
