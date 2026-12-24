// 실행: node --test src/**/*.test.ts
// 시험용 xlsx 는 ExcelJS 로 코드 안에서 만든다. 거래처 문서는 쓰지 않는다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { initSync } from '@ironcalc/wasm';
import { applyCellEdits, readCellForEdit, withFullCalcOnLoad, type CellEdit, type CellInput } from './edit.ts';

initSync({ module: readFileSync(new URL('../../../node_modules/@ironcalc/wasm/wasm_bg.wasm', import.meta.url)) });

const QUOTE = '견적 서'; // 띄어쓰기가 있어 수식에서 따옴표로 감싸는 시트 이름
const PRICES = '단가표';

// 두 시트, 다른 시트 참조, 공유 수식, SUM, ROUNDDOWN, 정의된 이름, 스타일, 병합, TODAY
async function buildBook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const quote = wb.addWorksheet(QUOTE);
  const prices = wb.addWorksheet(PRICES);
  prices.getCell('A1').value = '품목';
  prices.getCell('B1').value = '단가';
  [['볼트', 1200], ['너트', 300], ['와셔', 50]].forEach(([name, price], i) => {
    prices.getCell(`A${i + 2}`).value = name;
    prices.getCell(`B${i + 2}`).value = price;
  });

  quote.getCell('A1').value = '품목';
  quote.getCell('F1').value = '메모';
  const qty = [10, 20, 30];
  const price = [1200, 300, 50];
  for (let i = 0; i < 3; i++) {
    const r = i + 2;
    quote.getCell(`A${r}`).value = ['볼트', '너트', '와셔'][i];
    quote.getCell(`B${r}`).value = { formula: `'${PRICES}'!B${r}`, result: price[i] };
    quote.getCell(`C${r}`).value = qty[i];
    quote.getCell(`C${r}`).numFmt = '#,##0';
    quote.getCell(`C${r}`).border = { bottom: { style: 'thin' } };
  }
  // ExcelJS 타입 선언에는 shareType 이 없지만 실제로는 받는다
  quote.getCell('D2').value = { formula: 'B2*C2', result: 12000, shareType: 'shared', ref: 'D2:D4' } as ExcelJS.CellFormulaValue;
  quote.getCell('D3').value = { sharedFormula: 'D2', result: 6000 };
  quote.getCell('D4').value = { sharedFormula: 'D2', result: 1500 };
  // 저장된 값이 없는 수식(<v> 없음)
  quote.getCell('E5').value = { formula: 'SUM(D2:D4)' } as ExcelJS.CellFormulaValue;
  quote.getCell('E6').value = { formula: 'ROUNDDOWN(E5*1.1,-1)', result: 21450 };
  quote.getCell('E7').value = { formula: '합계*2', result: 39000 };
  quote.getCell('E8').value = { formula: 'TODAY()', result: 46000 };
  quote.getCell('F5').value = { formula: 'IF(C2>50,"많음",0)', result: 0 };
  quote.getCell('G5').value = { formula: 'D2/C3', result: 600 };
  quote.getCell('F12').value = '아래 메모';
  // 값 없이 서식만 있는 칸
  quote.getCell('C9').border = { top: { style: 'thin' } };
  quote.mergeCells('A10:C10');
  quote.getCell('A10').value = '병합된 칸';
  wb.definedNames.add(`'${QUOTE}'!$E$5`, '합계');
  quote.pageSetup.printArea = 'A1:G12';
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

// 엑셀이 모르는 파트를 끼워 넣는다. 고친 뒤에도 바이트 그대로 남아야 한다
const CUSTOM_XML = '<?xml version="1.0"?><root xmlns="urn:test">보존할 내용</root>';

// 엑셀이 만든 파일처럼 폴더 항목 없이 파트만 담는다
async function sample(options: { stripCalcPr?: boolean } = {}): Promise<Uint8Array> {
  const source = await JSZip.loadAsync(await buildBook());
  const zip = new JSZip();
  for (const [path, file] of Object.entries(source.files)) {
    if (file.dir) continue;
    let content: string | Uint8Array = await file.async('uint8array');
    if (options.stripCalcPr && path === 'xl/workbook.xml') {
      content = new TextDecoder().decode(content).replace(/<calcPr\b[^>]*?\/>/, '');
    }
    zip.file(path, content, { createFolders: false });
  }
  zip.file('customXml/item1.xml', CUSTOM_XML, { createFolders: false });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

async function parts(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const zip = await JSZip.loadAsync(bytes);
  const out = new Map<string, Uint8Array>();
  for (const [path, file] of Object.entries(zip.files)) if (!file.dir) out.set(path, await file.async('uint8array'));
  return out;
}

async function partText(bytes: Uint8Array, path: string): Promise<string> {
  return (await JSZip.loadAsync(bytes)).file(path)!.async('string');
}

async function sheetPathOf(bytes: Uint8Array, name: string): Promise<string> {
  const wb = await partText(bytes, 'xl/workbook.xml');
  const rels = await partText(bytes, 'xl/_rels/workbook.xml.rels');
  const rid = new RegExp(`<sheet [^>]*name="${name}"[^>]*r:id="([^"]+)"`).exec(wb)![1];
  const target = new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1] ?? new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels)![1];
  return `xl/${target.replace(/^\/?xl\//, '')}`;
}

async function readBack(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.slice().buffer);
  return wb;
}

const at = (cell: string, sheet = QUOTE) => ({ sheet, cell });
const num = (cell: string, value: number): CellEdit => ({ at: at(cell), input: { kind: 'number', value } });

test('수량을 바꾸면 그 칸과 합계가 다시 계산된다', async () => {
  const original = await sample();
  const result = await applyCellEdits(original, [num('C2', 15)]);
  const wb = await readBack(result.bytes);
  const ws = wb.getWorksheet(QUOTE)!;
  assert.equal(ws.getCell('C2').value, 15);
  const resultOf = (a: string) => (ws.getCell(a).value as ExcelJS.CellFormulaValue).result;
  assert.equal(resultOf('D2'), 18000);
  assert.equal(resultOf('E5'), 25500);
  // 다른 시트 참조 -> 공유 수식 -> SUM -> ROUNDDOWN 으로 이어지는 계산
  assert.equal(resultOf('E6'), 28050);
  // 정의된 이름을 쓰는 수식
  assert.equal(resultOf('E7'), 51000);
  assert.deepEqual(result.changed, [at('C2')]);
  assert.deepEqual(result.recalculated.map((a) => a.cell).sort(), ['D2', 'E5', 'E6', 'E7', 'G5']);
  assert.deepEqual(result.kept, [at('E8')]);
});

test('공유 수식의 딸린 칸은 <f> 를 그대로 두고 <v> 만 바뀐다', async () => {
  const original = await sample();
  const result = await applyCellEdits(original, [num('C3', 40)]);
  const path = await sheetPathOf(original, QUOTE);
  const before = await partText(original, path);
  const after = await partText(result.bytes, path);
  const cellXml = (xml: string, ref: string) => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xml)![0];
  const fOf = (xml: string) => /<f\b[^>]*?(?:\/>|>[\s\S]*?<\/f>)/.exec(xml)![0];
  assert.equal(fOf(cellXml(after, 'D3')), fOf(cellXml(before, 'D3')));
  assert.match(cellXml(after, 'D3'), /<v>12000<\/v>/);
  // 고치지 않은 칸은 글자 그대로다
  assert.equal(cellXml(after, 'D4'), cellXml(before, 'D4'));
});

test('결과 타입이 바뀌면 t 속성도 바뀐다(글자, 오류)', async () => {
  const result = await applyCellEdits(await sample(), [num('C2', 60), num('C3', 0)]);
  const xml = await partText(result.bytes, await sheetPathOf(result.bytes, QUOTE));
  assert.match(xml, /<c r="F5"[^>]* t="str"><f>[^<]*<\/f><v>많음<\/v><\/c>/);
  assert.match(xml, /<c r="G5"[^>]* t="e"><f>[^<]*<\/f><v>#DIV\/0!<\/v><\/c>/);
});

test('숫자 칸을 글자로 바꾸면 곱한 금액과 합계가 오류가 되고, 숫자로 되돌리면 다시 계산된다', async () => {
  const original = await sample();
  const text = await applyCellEdits(original, [{ at: at('C2'), input: { kind: 'text', value: '별도' } }]);
  const resultOf = async (bytes: Uint8Array, cell: string) =>
    ((await readBack(bytes)).getWorksheet(QUOTE)!.getCell(cell).value as ExcelJS.CellFormulaValue).result;
  // 엑셀처럼 D2 의 오류가 SUM(D2:D4) 과 그 뒤 계산까지 이어진다. 옛 합계가 남으면 안 된다
  for (const cell of ['D2', 'E5', 'E6', 'E7']) assert.deepEqual(await resultOf(text.bytes, cell), { error: '#VALUE!' }, cell);
  assert.deepEqual(text.kept, [at('E8')]);

  const back = await applyCellEdits(text.bytes, [num('C2', 15)]);
  assert.equal(await resultOf(back.bytes, 'E5'), 25500);
});

// 소계 견적서. 값은 같은 구조의 파일을 Excel 로 계산해 맞춰 본 규칙을 따른다
async function subtotalBook(hide: 'none' | 'manual' | 'filter'): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  ws.addRow(['구분', '금액']);
  [['a', 10], ['b', 20], ['a', 30], ['b', 40]].forEach((r) => ws.addRow(r));
  const formulas = {
    B6: 'SUBTOTAL(9,B2:B5)', B7: 'SUBTOTAL(9,B2:B6)', C1: 'SUBTOTAL(109,B2:B5)', C2: 'MAX(B2:B5)', C3: 'MIN(B2:B5)',
    C4: 'SUMIF(A2:A5,"a",B2:B5)', C5: 'SUMIF(A2:A5,"b",B2:B5)',
  };
  for (const [cell, formula] of Object.entries(formulas)) ws.getCell(cell).value = { formula, result: 999 };
  if (hide !== 'none') for (const r of [3, 5]) ws.getRow(r).hidden = true;
  if (hide === 'filter') ws.autoFilter = 'A1:B5';
  const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
  const path = 'xl/worksheets/sheet1.xml';
  const xml = await zip.file(path)!.async('string');
  zip.file(path, xml.replace(/<autoFilter ref="A1:B5"\/>/, '<autoFilter ref="A1:B5"><filterColumn colId="0"><filters><filter val="a"/></filters></filterColumn></autoFilter>'));
  return zip.generateAsync({ type: 'uint8array' });
}

async function subtotalResults(hide: 'none' | 'manual' | 'filter', input: CellInput) {
  const result = await applyCellEdits(await subtotalBook(hide), [{ at: at('B2', 'S'), input }]);
  assert.deepEqual(result.kept, []);
  const ws = (await readBack(result.bytes)).getWorksheet('S')!;
  return (cell: string) => (ws.getCell(cell).value as ExcelJS.CellFormulaValue).result;
}

test('SUBTOTAL 은 다른 소계를 두 번 더하지 않고, 숨긴 행을 엑셀처럼 뺀다', async () => {
  const input = { kind: 'number', value: 100 } as const;
  const all = await subtotalResults('none', input);
  assert.deepEqual([all('B6'), all('B7'), all('C1')], [190, 190, 190]);
  // 손으로 숨긴 행은 109 만 뺀다
  const manual = await subtotalResults('manual', input);
  assert.deepEqual([manual('B6'), manual('C1')], [190, 130]);
  // 필터로 숨긴 행은 9 도 뺀다
  const filtered = await subtotalResults('filter', input);
  assert.deepEqual([filtered('B6'), filtered('C1')], [130, 130]);
});

test('MAX, MIN 은 글자 칸을 빼고 계산한다', async () => {
  const number = await subtotalResults('none', { kind: 'number', value: 100 });
  assert.deepEqual([number('C2'), number('C3')], [100, 20]);
  const text = await subtotalResults('none', { kind: 'text', value: '별도' });
  assert.deepEqual([text('C2'), text('C3')], [40, 20]);
});

test('SUMIF 는 조건에 맞는 칸에 오류가 있을 때만 오류가 된다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  ws.addRow(['a', 2, 5, { formula: 'B1*C1', result: 10 }, { formula: 'SUMIF(A1:A2,"a",D1:D2)', result: 10 }]);
  ws.addRow(['b', 3, 5, { formula: 'B2*C2', result: 15 }, { formula: 'SUMIF(A1:A2,"b",D1:D2)', result: 0 }]);
  const { bytes } = await applyCellEdits(new Uint8Array(await wb.xlsx.writeBuffer()), [{ at: at('C1', 'S'), input: { kind: 'text', value: '별도' } }]);
  const out = (await readBack(bytes)).getWorksheet('S')!;
  assert.deepEqual((out.getCell('E1').value as ExcelJS.CellFormulaValue).result, { error: '#VALUE!' });
  assert.equal((out.getCell('E2').value as ExcelJS.CellFormulaValue).result, 15);
});

test('바꾸지 않은 파트는 바이트가 같고, 알 수 없는 파트와 정의된 이름도 남는다', async () => {
  const original = await sample();
  const result = await applyCellEdits(original, [num('C2', 15)]);
  const before = await parts(original);
  const after = await parts(result.bytes);
  // 폴더 항목까지 포함한 zip 항목 목록이 같다
  assert.deepEqual(Object.keys((await JSZip.loadAsync(result.bytes)).files), Object.keys((await JSZip.loadAsync(original)).files));
  assert.deepEqual([...after.keys()], [...before.keys()]);
  const quotePath = await sheetPathOf(original, QUOTE);
  const touched = new Set(['xl/workbook.xml', quotePath]);
  for (const [path, bytes] of before) {
    if (touched.has(path)) continue;
    assert.deepEqual(after.get(path), bytes, `${path} 가 바뀌었다`);
  }
  assert.equal(new TextDecoder().decode(after.get('customXml/item1.xml')), CUSTOM_XML);
  const wbXml = await partText(result.bytes, 'xl/workbook.xml');
  assert.match(wbXml, /<definedName name="합계">/);
  assert.match(wbXml, /_xlnm\.Print_Area/);
});

test('fullCalcOnLoad: 있는 calcPr 에 넣고, 없으면 정의된 이름 뒤에 만든다', async () => {
  const withCalc = await applyCellEdits(await sample(), [num('C2', 15)]);
  assert.match(await partText(withCalc.bytes, 'xl/workbook.xml'), /<calcPr calcId="\d+" fullCalcOnLoad="1"\/>/);

  const without = await applyCellEdits(await sample({ stripCalcPr: true }), [num('C2', 15)]);
  assert.match(await partText(without.bytes, 'xl/workbook.xml'), /<\/definedNames><calcPr fullCalcOnLoad="1"\/>/);

  assert.equal(withFullCalcOnLoad('<workbook><calcPr fullCalcOnLoad="0" calcId="1"/></workbook>'), '<workbook><calcPr fullCalcOnLoad="1" calcId="1"/></workbook>');
  assert.equal(
    withFullCalcOnLoad('<workbook><sheets/><extLst/></workbook>'),
    '<workbook><sheets/><calcPr fullCalcOnLoad="1"/><extLst/></workbook>',
  );
});

test('수식 칸은 고칠 수 없다', async () => {
  const original = await sample();
  assert.deepEqual(await readCellForEdit(original, at('D2')), { editable: false, reason: 'formula', formula: '=B2*C2' });
  assert.deepEqual(await readCellForEdit(original, at('D3')), { editable: false, reason: 'formula', formula: '=B3*C3' });
  assert.deepEqual(await readCellForEdit(original, at('A1', '없는 시트')), { editable: false, reason: 'missing-sheet' });
  await assert.rejects(applyCellEdits(original, [num('D3', 1)]), /수식/);
});

test('지금 값과 표시 문자열을 읽는다', async () => {
  const original = await sample();
  assert.deepEqual(await readCellForEdit(original, at('C2')), { editable: true, input: { kind: 'number', value: 10 }, display: '10', multiline: false });
  assert.deepEqual(await readCellForEdit(original, at('A2')), { editable: true, input: { kind: 'text', value: '볼트' }, display: '볼트', multiline: false });
  assert.deepEqual(await readCellForEdit(original, at('C9')), { editable: true, input: { kind: 'empty' }, display: '', multiline: false });
  const big = await applyCellEdits(original, [num('C2', 1234567)]);
  assert.deepEqual(await readCellForEdit(big.bytes, at('C2')), {
    editable: true, input: { kind: 'number', value: 1234567 }, display: '1,234,567', multiline: false,
  });
});

test('글자는 inlineStr 로 쓰고 ExcelJS 와 SheetJS 가 모두 읽는다', async () => {
  const text = '새 품목 <특가> & "할인"\u0001';
  const result = await applyCellEdits(await sample(), [
    { at: at('A2'), input: { kind: 'text', value: text } },
    num('A3', 7), // 공유 문자열 칸을 숫자로
  ]);
  const xml = await partText(result.bytes, await sheetPathOf(result.bytes, QUOTE));
  assert.match(xml, /<c r="A2"[^>]* t="inlineStr"><is><t xml:space="preserve">새 품목 &lt;특가&gt; &amp; &quot;할인&quot;<\/t><\/is><\/c>/);
  assert.match(xml, /<c r="A3"(?: s="\d+")?><v>7<\/v><\/c>/);
  const expected = '새 품목 <특가> & "할인"';
  assert.equal((await readBack(result.bytes)).getWorksheet(QUOTE)!.getCell('A2').value, expected);
  const sheet = XLSX.read(result.bytes).Sheets[QUOTE];
  assert.equal(sheet.A2.v, expected);
  assert.equal(sheet.A3.v, 7);
  const read = await readCellForEdit(result.bytes, at('A2'));
  assert.deepEqual(read, { editable: true, input: { kind: 'text', value: expected }, display: expected, multiline: false });
});

test('여러 줄을 적는 칸을 알아보고, 고친 뒤에도 줄바꿈이 남는다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(QUOTE);
  ws.getCell('A1').value = '첫 문단\n둘째 문단';
  for (const address of ['A2', 'A3', 'A4']) ws.getCell(address).alignment = { wrapText: true, vertical: 'top' };
  ws.getCell('A2').value = '한 줄';
  ws.getCell('A4').value = 1500;
  const original = new Uint8Array(await wb.xlsx.writeBuffer());
  const multiline = async (cell: string) => {
    const read = await readCellForEdit(original, at(cell));
    return read.editable && read.multiline;
  };
  assert.equal(await multiline('A1'), true); // 이미 줄바꿈이 있다
  assert.equal(await multiline('A2'), true); // 자동 줄 바꿈이 켜졌다
  assert.equal(await multiline('A3'), true); // 비었지만 자동 줄 바꿈이 켜졌다
  assert.equal(await multiline('A4'), false); // 숫자
  assert.equal(await multiline('B1'), false);

  const value = '첫 문단\n고친 문단\n\n셋째 문단';
  const result = await applyCellEdits(original, [{ at: at('A1'), input: { kind: 'text', value } }]);
  assert.equal((await readBack(result.bytes)).getWorksheet(QUOTE)!.getCell('A1').value, value);
  const read = await readCellForEdit(result.bytes, at('A1'));
  assert.deepEqual(read, { editable: true, input: { kind: 'text', value }, display: value, multiline: true });
});

test('빈 값은 값만 지우고 서식은 남긴다', async () => {
  const original = await sample();
  const result = await applyCellEdits(original, [{ at: at('C2'), input: { kind: 'empty' } }]);
  const xml = await partText(result.bytes, await sheetPathOf(result.bytes, QUOTE));
  assert.match(xml, /<c r="C2" s="\d+"\/>/);
  const ws = (await readBack(result.bytes)).getWorksheet(QUOTE)!;
  assert.equal(ws.getCell('C2').numFmt, '#,##0');
  assert.equal((ws.getCell('E5').value as ExcelJS.CellFormulaValue).result, 7500);
});

test('없는 칸과 없는 행은 순서를 지켜 새로 넣는다', async () => {
  const original = await sample();
  const result = await applyCellEdits(original, [
    num('AA2', 1), num('Z2', 2), num('F1', 3), num('B20', 4), num('C11', 5),
  ]);
  const xml = await partText(result.bytes, await sheetPathOf(result.bytes, QUOTE));
  const refs = [...xml.matchAll(/<c r="([A-Z]+\d+)"/g)].map((m) => m[1]);
  const row2 = refs.filter((r) => /^[A-Z]+2$/.test(r));
  assert.deepEqual(row2.slice(-2), ['Z2', 'AA2']);
  const rows = [...xml.matchAll(/<row r="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(rows, [...rows].sort((a, b) => a - b));
  assert.ok(rows.includes(11) && rows.includes(20));
  // F1 을 고쳐도 F12 는 그대로다
  assert.match(xml, /<c r="F1"[^>]*><v>3<\/v><\/c>/);
  assert.equal(XLSX.read(result.bytes).Sheets[QUOTE].F12.v, '아래 메모');
  assert.match(xml, /<dimension ref="A1:AA20"\/>/);
  const ws = (await readBack(result.bytes)).getWorksheet(QUOTE)!;
  assert.equal(ws.getCell('B20').value, 4);
  assert.equal(ws.getCell('AA2').value, 1);
});

test('같은 edits 를 두 번 적용하면 같은 바이트가 나온다', async () => {
  const original = await sample();
  const edits = [num('C2', 15), { at: at('A2'), input: { kind: 'text', value: '바뀐 품목' } } as CellEdit];
  const a = await applyCellEdits(original, edits);
  const b = await applyCellEdits(original, edits);
  assert.deepEqual(a.bytes, b.bytes);
  // 고친 결과에 다시 적용하지 않고 원본에서 시작하므로, 빈 edits 는 원본 그대로다
  assert.equal((await applyCellEdits(original, [])).bytes, original);
});

test('순환 참조는 저장된 값을 그대로 둔다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  ws.getCell('A1').value = 1;
  ws.getCell('B1').value = { formula: 'C1+A1', result: 5 };
  ws.getCell('C1').value = { formula: 'B1+1', result: 6 };
  ws.getCell('D1').value = { formula: 'A1*10', result: 10 };
  const original = new Uint8Array(await wb.xlsx.writeBuffer());
  const result = await applyCellEdits(original, [{ at: { sheet: 'S', cell: 'A1' }, input: { kind: 'number', value: 2 } }]);
  assert.deepEqual(result.kept.map((a) => a.cell).sort(), ['B1', 'C1']);
  assert.deepEqual(result.recalculated, [{ sheet: 'S', cell: 'D1' }]);
});

test('숫자가 아닌 값은 거부한다', async () => {
  await assert.rejects(applyCellEdits(await sample(), [num('C2', Number.NaN)]), /숫자/);
});

// A1:A4 에 값을 넣고 수식 하나를 계산시킨다. 계산하지 않고 저장된 값을 두면 undefined
async function calculate(formula: string): Promise<unknown> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  ['가', '나', '가'].forEach((v, i) => (ws.getCell(i + 1, 1).value = v));
  [1500000, 2, 3, 4].forEach((v, i) => (ws.getCell(i + 1, 2).value = v));
  ws.getCell('D1').value = { formula, result: '저장된 값' };
  const original = new Uint8Array(await wb.xlsx.writeBuffer());
  const result = await applyCellEdits(original, [{ at: { sheet: 'S', cell: 'C1' }, input: { kind: 'number', value: 1 } }]);
  return result.kept.length > 0 ? undefined : (await readBack(result.bytes)).getWorksheet('S')!.getCell('D1').result;
}

// 답은 모두 한국어판 Excel 이 계산한 값이다
test('한국 견적서에서 쓰는 금액과 날짜 표기를 엑셀처럼 계산한다', async () => {
  assert.equal(await calculate('"일금 "&NUMBERSTRING(B1,1)&"원정"'), '일금 일백오십만원정');
  assert.equal(await calculate('TEXT(B1,"[DBNum4]")'), '일백오십만');
  assert.equal(await calculate('TEXT(B1,"#,##0원")'), '1,500,000원');
  assert.equal(await calculate('TEXT(46000,"aaa")'), '화');
});

test('조건에 맞지 않는 칸을 셀 때 빈 칸도 센다', async () => {
  assert.equal(await calculate('COUNTIF(A1:A4,"<>가")'), 2);
  assert.equal(await calculate('SUMIF(A1:A4,"<>"&A1,B1:B4)'), 6);
  assert.equal(await calculate('SUMIF(A1:A4,"가",B1)'), 1500003);
});

test('앱이 못 하는 계산은 IFERROR 로 감싸도 저장된 값을 그대로 둔다', async () => {
  assert.equal(await calculate('IFERROR(LENB(A1),0)'), undefined);
  assert.equal(await calculate('IFERROR(SUMPRODUCT(ROUND(B1:B4,0)),0)'), undefined);
  assert.equal(await calculate('SUMPRODUCT(ISNUMBER(B1:B4)*1)'), undefined);
  // 진짜 오류는 엑셀처럼 바꾼다
  assert.equal(await calculate('IFERROR(B1/0,"-")'), '-');
});

// A1, A2 를 읽는 수식들을 넣고 A1 을 고친 뒤, 예전 값일 수 있다고 알린 칸을 돌려준다
async function staleAfterEdit(formulas: Record<string, string>, prepare?: (wb: ExcelJS.Workbook) => void): Promise<string[]> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  ws.getCell('A1').value = 1;
  ws.getCell('A2').value = 2;
  for (const [cell, formula] of Object.entries(formulas)) ws.getCell(cell).value = { formula, result: 7 };
  prepare?.(wb);
  const original = new Uint8Array(await wb.xlsx.writeBuffer());
  const result = await applyCellEdits(original, [{ at: { sheet: 'S', cell: 'A1' }, input: { kind: 'number', value: 5 } }]);
  assert.ok(!result.recalculated.some((a) => result.stale.some((b) => b.cell === a.cell)));
  return result.stale.map((a) => a.cell).sort();
}

test('고친 칸을 읽는데 계산하지 못한 칸과 그 값을 쓰는 칸을 예전 값으로 알린다', async () => {
  // C1 은 못 계산하고 D1 은 그 예전 값으로 계산된다. E1 은 맞게 계산된다
  assert.deepEqual(await staleAfterEdit({ C1: 'AGGREGATE(9,6,A1:A2)', D1: 'C1*1.1', E1: 'A1+A2' }), ['C1', 'D1']);
  // 고친 칸이 중간 수식을 거쳐 들어와도 찾는다
  assert.deepEqual(await staleAfterEdit({ B1: 'A1*2', C1: 'AGGREGATE(9,6,B1:B1)' }), ['C1']);
});

test('고친 칸과 관계없는 칸은 계산하지 못해도 예전 값으로 알리지 않는다', async () => {
  assert.deepEqual(await staleAfterEdit({ C1: 'AGGREGATE(9,6,A2:A2)', D1: 'TODAY()', E1: 'D1+A2' }), []);
  assert.deepEqual(await staleAfterEdit({ D1: 'TODAY()+A1' }), ['D1']);
});

test('이름, INDIRECT, 배열 수식을 거친 예전 값도 알린다', async () => {
  const addName = (wb: ExcelJS.Workbook) => wb.definedNames.add('S!$A$1:$A$2', '금액');
  assert.deepEqual(await staleAfterEdit({ C1: 'AGGREGATE(9,6,금액)' }, addName), ['C1']);
  assert.deepEqual(await staleAfterEdit({ C1: 'INDIRECT("A"&1)', D1: 'C1+1' }), ['C1', 'D1']);
  const addArray = (wb: ExcelJS.Workbook) => {
    wb.getWorksheet('S')!.getCell('C1').value = { formula: 'A1:A2*2', result: 2, shareType: 'array', ref: 'C1:C2' } as ExcelJS.CellFormulaValue;
    wb.getWorksheet('S')!.getCell('C2').value = 4;
  };
  assert.deepEqual(await staleAfterEdit({ D1: 'C2+1' }, addArray), ['C1', 'C2', 'D1']);
});

test('날짜로 보이는 칸만 날짜 칸으로 알려 준다', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('날짜');
  const formats = ['yyyy-mm-dd', 'yyyy"년" m"월" d"일"', '[$-412]yyyy. m. d.', 'mm/dd', 'm/d/yy'];
  const others = ['#,##0', '#,##0"day"', '[Red]0', 'h:mm', 'yyyy-mm-dd h:mm', 'General'];
  [...formats, ...others].forEach((numFmt, i) => {
    ws.getCell(`A${i + 1}`).value = 46092;
    ws.getCell(`A${i + 1}`).numFmt = numFmt;
  });
  ws.getCell('B1').numFmt = 'yyyy-mm-dd';
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  const read = (cell: string) => readCellForEdit(bytes, { sheet: '날짜', cell });
  for (let i = 0; i < formats.length + others.length; i++) {
    const cell = await read(`A${i + 1}`);
    assert.equal(cell.editable && cell.date !== undefined, i < formats.length, [...formats, ...others][i]);
  }
  assert.deepEqual(await read('B1'), { editable: true, input: { kind: 'empty' }, display: '', multiline: false, date: { date1904: false } });
});

// 시트의 줄을 XML 로 적어 넣은 파일. ExcelJS 가 쓰지 못하는 수식 모양을 시험한다
async function rawBook(rows: string): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('S');
  const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
  const path = 'xl/worksheets/sheet1.xml';
  zip.file(path, (await zip.file(path)!.async('string')).replace(/<sheetData\/>/, () => `<sheetData>${rows}</sheetData>`));
  return zip.generateAsync({ type: 'uint8array' });
}
const rawRows = async (bytes: Uint8Array) => /<sheetData>([\s\S]*)<\/sheetData>/.exec(await partText(bytes, 'xl/worksheets/sheet1.xml'))![1];
const formulaEdit = (cell: string, formula: string): CellEdit => ({ at: at(cell, 'S'), formula });

test('수식 안의 숫자를 바꾸면 그 수식만 달라지고 이어지는 칸까지 다시 계산한다', async () => {
  const rows = (rate: string, first: number, second: number) =>
    `<row r="1"><c r="A1"><v>1000</v></c><c r="B1" s="0"><f ca="1">IF(A1&lt;&gt;0,ROUND(A1*${rate},0),0)</f><v>${first}</v></c><c r="C1"><f>B1+1</f><v>${second}</v></c><c r="D1"><f>A1*1.1</f><v>1100</v></c></row>`;
  const result = await applyCellEdits(await rawBook(rows('1.1', 1100, 1101)), [formulaEdit('B1', '=if(A1<>0, round(A1*1.12, 0), 0)')]);
  assert.equal(await rawRows(result.bytes), rows('1.12', 1120, 1121));
  assert.deepEqual([result.changed, result.stale, result.kept], [[at('B1', 'S')], [], []]);
  assert.ok(result.recalculated.some((a) => a.cell === 'C1'));
});

// B 열은 아래로 채운 수식이다. "A4" 는 글자라 줄마다 달라지지 않는다. D 열은 다른 수식의 묶음이다
const filledBook = () => rawBook([100, 200, 300, 400].map((n, i) => {
  const r = i + 1;
  const f = (si: number, col: string, text: string) => (i === 0 ? `<f t="shared" ref="${col}1:${col}4" si="${si}">${text}</f>` : `<f t="shared" si="${si}"/>`);
  return `<row r="${r}"><c r="A${r}"><v>${n}</v></c><c r="B${r}">${f(0, 'B', 'IF(A1="A4",0,A1*1.1)')}<v>${n * 1.1}</v></c>` +
    `${i === 0 ? '<c r="C1"><f>SUM(B1:B4)</f><v>1100</v></c>' : ''}<c r="D${r}">${f(1, 'D', 'A1*2')}<v>${n * 2}</v></c></row>`;
}).join(''));
const rated = (r: number, rate = '1.1') => `IF(A${r}="A4",0,A${r}*${rate})`;

async function filledResult(bytes: Uint8Array) {
  const ws = (await readBack(bytes)).getWorksheet('S')!;
  const column = (col: string) => [1, 2, 3, 4].map((r) => ws.getCell(`${col}${r}`));
  return { formulas: column('B').map((c) => c.formula), values: column('B').map((c) => Math.round(Number(c.result))), total: ws.getCell('C1').result, others: column('D').map((c) => c.formula) };
}

test('아래로 채운 수식은 어느 칸의 숫자를 바꿔도 나머지 칸이 그대로다', async () => {
  const others = ['A1*2', 'A2*2', 'A3*2', 'A4*2'];
  const first = await applyCellEdits(await filledBook(), [formulaEdit('B1', `=${rated(1, '1.2')}`)]);
  assert.deepEqual(await filledResult(first.bytes), {
    formulas: [rated(1, '1.2'), rated(2), rated(3), rated(4)], values: [120, 220, 330, 440], total: 1110, others,
  });
  const middle = await applyCellEdits(await filledBook(), [formulaEdit('B3', `=${rated(3, '1.2')}`)]);
  assert.deepEqual(await filledResult(middle.bytes), {
    formulas: [rated(1), rated(2), rated(3, '1.2'), rated(4)], values: [110, 220, 360, 440], total: 1130, others,
  });
  assert.deepEqual(middle.recalculated.map((a) => a.cell).sort(), ['B3', 'C1']);
  // 다른 묶음은 파일에서도 그대로 묶여 있다
  assert.match(await rawRows(middle.bytes), /<c r="D2"><f t="shared" si="1"\/>/);
});

test('채운 수식을 한 번에 모두 바꾸고, 예전 모양으로 보관한 고침과 섞어 두 번 적용해도 같다', async () => {
  const original = await filledBook();
  // 1.7 이 보관한 모양이다
  const draft = JSON.parse('[{"at":{"sheet":"S","cell":"A1"},"input":{"kind":"number","value":1000}}]') as CellEdit[];
  const edits = [...draft, ...[1, 2, 3, 4].map((r) => formulaEdit(`B${r}`, `=${rated(r, '1.2')}`)), formulaEdit('B2', `=${rated(2, '1.5')}`)];
  const { bytes, changed } = await applyCellEdits(original, edits);
  const { formulas, values, total } = await filledResult(bytes);
  assert.deepEqual(formulas, [rated(1, '1.2'), rated(2, '1.5'), rated(3, '1.2'), rated(4, '1.2')]);
  assert.deepEqual([values, total], [[1200, 300, 360, 480], 2340]);
  assert.deepEqual(changed.map((a) => a.cell), ['A1', 'B1', 'B2', 'B3', 'B4']);
  assert.deepEqual((await applyCellEdits(original, edits)).bytes, bytes);
});

test('시트 이름이 든 채운 수식은 옮길 답을 모르므로 묶음 전체를 고치지 않는다', async () => {
  const original = await rawBook('<row r="1"><c r="A1"><v>10</v></c><c r="B1"><f t="shared" ref="B1:B2" si="0">S!A1*1.1</f><v>11</v></c></row><row r="2"><c r="B2"><f t="shared" si="0"/><v>0</v></c></row>');
  for (const r of [1, 2]) await assert.rejects(applyCellEdits(original, [formulaEdit(`B${r}`, `=S!A${r}*1.2`)]), /숫자만/);
});

test('새 함수 앞의 _xlfn. 은 파일에 남는다', async () => {
  const shared = await rawBook('<row r="1"><c r="A1"><v>10</v></c><c r="B1"><f t="shared" ref="B1:B2" si="0">_xlfn.IFS(A1&gt;0,A1*1.1)</f><v>11</v></c></row>' +
    '<row r="2"><c r="A2"><v>20</v></c><c r="B2"><f t="shared" si="0"/><v>22</v></c></row>');
  const { bytes } = await applyCellEdits(shared, [formulaEdit('B2', '=IFS(A2>0,A2*1.2)')]);
  assert.deepEqual([...(await rawRows(bytes)).matchAll(/<f>(.*?)<\/f>/g)].map((m) => m[1]), ['_xlfn.IFS(A1&gt;0,A1*1.1)', '_xlfn.IFS(A2&gt;0,A2*1.2)']);
});

test('숫자 말고 다른 것을 바꾼 수식, 배열 수식, 데이터 표, 수식이 아닌 칸은 거부한다', async () => {
  const original = await rawBook('<row r="1"><c r="A1"><v>10</v></c><c r="B1"><f>A1*1.1</f><v>11</v></c><c r="C1"><f t="array" ref="C1:C2">A1:A2*1.1</f><v>11</v></c>' +
    '<c r="D1"><f t="dataTable" ref="D1:D2" dt2D="0" dtr="0" r1="A1"/><v>1</v></c></row>');
  for (const [cell, formula] of [['B1', '=A1*1.1+1'], ['B1', '=A2*1.1'], ['B1', '12'], ['C1', '=A1:A2*1.2'], ['D1', '=A1*1.1'], ['A1', '=A1*1.1'], ['E9', '=A1*1.1']]) {
    await assert.rejects(applyCellEdits(original, [formulaEdit(cell, formula)]), /숫자만/, `${cell} ${formula}`);
  }
});

test('고친 수식을 계산하지 못하면 그 칸과 이어지는 칸을 예전 값으로 알린다', async () => {
  const original = await rawBook('<row r="1"><c r="A1"><v>10</v></c><c r="B1"><f>IF(TODAY()&gt;0,A1*1.1,0)</f><v>11</v></c><c r="C1"><f>B1*2</f><v>22</v></c><c r="D1"><f>A1*1.1</f><v>11</v></c></row>');
  const uncomputed = await applyCellEdits(original, [formulaEdit('B1', '=IF(TODAY()>0,A1*1.2,0)')]);
  assert.deepEqual(uncomputed.stale.map((a) => a.cell).sort(), ['B1', 'C1']);
  // 다른 수식을 고치면 관계없는 칸은 알리지 않는다
  const other = await applyCellEdits(original, [formulaEdit('D1', '=A1*1.2')]);
  assert.deepEqual([other.stale, other.recalculated.map((a) => a.cell)], [[], ['D1']]);
});
