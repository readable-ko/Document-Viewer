import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { outlineSheets } from '../../ai/sheet-outline.ts';
import { makeXls, XLS_PRICE, XLS_ROWS, XLS_TOTAL } from '../../../tools/make-xls.ts';
import { initEngines } from '../../../tools/init-engines.ts';
import { applyCellEdits, readCellForEdit } from './edit.ts';
import { asXlsx } from './xls-to-xlsx.ts';

const load = async (bytes: Uint8Array) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.slice().buffer);
  return (sheet: string, cell: string) => wb.getWorksheet(sheet)!.getCell(cell);
};
const thin = { style: 'thin', color: { argb: 'FF000000' } };

test('값, 수식, 병합, 서식을 xlsx 로 옮긴다', async () => {
  const { bytes, lost } = await asXlsx(makeXls());
  assert.deepEqual(lost, []);
  const at = await load(bytes);
  assert.equal(at('을지', 'A2').value, ' ① 플)제관공');
  assert.deepEqual(at('을지', 'D6').value, { formula: 'SUM(D2:D5)', result: XLS_TOTAL });
  assert.deepEqual(at('갑지', 'B3').value, { formula: "'을지'!D6", result: XLS_TOTAL });
  assert.equal(at('갑지', 'C1').master.address, 'A1');
  assert.equal(at('갑지', 'A1').font.size, 20);
  assert.equal(at('갑지', 'A1').font.bold, true);
  assert.equal(at('갑지', 'A1').alignment.horizontal, 'center');
  assert.equal(at('갑지', 'B4').numFmt, '[DBNum4]"일금 "General"원정"');
  assert.equal(at('을지', 'A1').border.left?.style, 'medium');
  assert.deepEqual(at('을지', 'A1').fill, { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' }, bgColor: { indexed: 65 } });
  // 값이 없고 테두리만 있는 칸
  assert.deepEqual(at('을지', 'B6').border.bottom, thin);
});

test('한 칸 안에서 글자마다 다른 글꼴을 옮긴다', async () => {
  const at = await load((await asXlsx(makeXls())).bytes);
  const { richText } = at('갑지', 'B2').value as ExcelJS.CellRichTextValue;
  assert.deepEqual(richText.map((r) => [r.text, r.font?.size, r.font?.color?.argb]), [
    ['가나산업 ', 14, 'FFFF0000'], ['2창고 증축', 20, undefined],
  ]);
});

test('열 폭, 줄 높이, 인쇄 설정을 옮긴다', async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await asXlsx(makeXls())).bytes.slice().buffer);
  const [front, back] = wb.worksheets;
  assert.equal(front.getColumn(2).width, 40);
  assert.equal(front.getRow(1).height, 36);
  assert.equal(back.pageSetup.printArea, 'A1:D6');
  assert.deepEqual([back.pageSetup.paperSize, back.pageSetup.scale, back.pageSetup.orientation], [9, 80, 'portrait']);
});

// 나머지 열에 표준 글꼴이 남으면 엑셀이 빈 줄의 높이를 다시 재서 표가 밀린다
test('마지막 열까지 가는 서식은 새 형식의 마지막 열까지 늘린다', async () => {
  const zip = await JSZip.loadAsync((await asXlsx(makeXls())).bytes);
  const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
  assert.match(xml, /<col min="4" max="16384" /);
  assert.match(xml, /<col min="3" max="3" /);
});

test('옛 엑셀의 칸을 고치면 다른 시트의 합계까지 다시 계산한다', async () => {
  await initEngines();
  const xls = makeXls();
  const target = await readCellForEdit(xls, { sheet: '을지', cell: 'C2' });
  assert.deepEqual(target.editable && target.input, { kind: 'number', value: XLS_PRICE });
  const rows = XLS_ROWS.flatMap(([name], i) => (name.includes('제관공') ? [i] : []));
  const result = await applyCellEdits(xls, rows.map((i) => ({ at: { sheet: '을지', cell: `C${i + 2}` }, input: { kind: 'number', value: XLS_PRICE + 5000 } })));
  const total = XLS_TOTAL + rows.reduce((sum, i) => sum + XLS_ROWS[i][1] * 5000, 0);
  const at = await load(result.bytes);
  assert.deepEqual(at('갑지', 'B4').value, { formula: 'B3', result: total });
  assert.deepEqual(result.stale, []);
  assert.equal(at('을지', 'C2').border.left?.style, 'thin');
});

test('값이 같은 칸을 고쳐도 다시 계산해서 달라지는 칸이 없다', async () => {
  await initEngines();
  const result = await applyCellEdits(makeXls(), [{ at: { sheet: '을지', cell: 'C2' }, input: { kind: 'number', value: XLS_PRICE } }]);
  assert.deepEqual([result.recalculated, result.kept, result.stale], [[], [], []]);
});

test('AI 에 보낼 글도 옛 엑셀에서 뽑는다', async () => {
  const { text } = await outlineSheets(makeXls());
  assert.ok(text.split('\n').includes('2!A2: ① 플)제관공\t2!B2:4\t2!C2:241000\t2!D2=964000'), text);
});

// 을지 D2 의 B2*C2 를 같은 길이의 ((C2)*4) 로 바꾼 파일
function xlsWithRate(): Uint8Array {
  const xls = makeXls();
  const product = [0x44, 1, 0, 1, 0xc0, 0x44, 1, 0, 2, 0xc0, 0x05];
  const start = xls.findIndex((_, i) => product.every((byte, k) => xls[i + k] === byte));
  assert.ok(start > 0);
  xls.set([0x44, 1, 0, 2, 0xc0, 0x15, 0x1e, 4, 0, 0x05, 0x15], start);
  return xls;
}

test('옛 엑셀도 수식 안의 숫자를 고친다', async () => {
  await initEngines();
  const xls = xlsWithRate();
  assert.ok((await outlineSheets(xls)).text.includes('2!D2=964000 {=((C2)*4)}'));
  const result = await applyCellEdits(xls, [{ at: { sheet: '을지', cell: 'D2' }, formula: '=((C2)*5)' }]);
  const at = await load(result.bytes);
  assert.deepEqual(at('을지', 'D2').value, { formula: '((C2)*5)', result: XLS_PRICE * 5 });
  assert.deepEqual(at('갑지', 'B4').value, { formula: 'B3', result: XLS_TOTAL + XLS_PRICE });
});

test('옮기지 못하는 그림은 알려 준다', async () => {
  assert.deepEqual((await asXlsx(makeXls({ picture: true }))).lost, ['그림 1개']);
});

test('합계가 달라질 수 있는 문서는 바꾸지 않는다', async () => {
  await assert.rejects(asXlsx(makeXls({ filtered: true })), /필터/);
});

test('Excel 95 보다 오래된 문서는 바꾸지 않는다', async () => {
  const wb = XLSX.utils.book_new(XLSX.utils.aoa_to_sheet([['옛 문서']]), '시트');
  await assert.rejects(asXlsx(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'biff5' }) as ArrayBuffer)), /오래된/);
});

test('xlsx 는 그대로 둔다', async () => {
  const xlsx = (await asXlsx(makeXls())).bytes;
  assert.equal((await asXlsx(xlsx)).bytes, xlsx);
});
