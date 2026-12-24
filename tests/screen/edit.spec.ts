import type { Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { LONG_TEXT, makeWorkbook, testdata } from '../../tools/make-test-docs.ts';
import { makeXls } from '../../tools/make-xls.ts';
import { button, cell, editCell, expect, openFile, rendered, row, saveAndSend, submitText, test } from './app.ts';

async function startEditing(page: Page, name = 'tmp.xlsx'): Promise<void> {
  await openFile(page, name, await makeWorkbook());
  await button(page, '고치기').click();
  await expect(page.getByText('바꿀 칸을 누르세요')).toBeVisible();
}

test('엑셀 칸을 고치면 합계가 다시 계산되고, 되돌릴 수 있다', async ({ page }) => {
  await startEditing(page);
  await editCell(page, cell(page, '견적', 'B2'), '7');
  await expect(cell(page, '견적', 'B2')).toHaveText('7');
  await expect(cell(page, '견적', 'B4')).toHaveText('10,500');
  await expect(page.getByText('바뀐 칸 1개')).toBeVisible();
  await button(page, '되돌리기').click();
  await expect(cell(page, '견적', 'B4')).toHaveText('4,500');
});

test('옛 엑셀(.xls)을 고치면 서식을 지킨 xlsx 사본이 나간다', async ({ page }) => {
  await openFile(page, 'tmp-옛견적.xls', makeXls());
  await button(page, '고치기').click();
  await expect(page.getByText('새 엑셀 파일(.xlsx)로 저장돼요')).toBeVisible();
  await expect(page.getByText('새 파일에는 빠져요')).toHaveCount(0);
  await editCell(page, cell(page, '을지', 'C2'), '246000');
  await expect(cell(page, '을지', 'D2')).toHaveText('984,000');
  await expect(cell(page, '갑지', 'B4')).toHaveText('일금 사백일십일만이천원정');
  const sent = await saveAndSend(page);
  expect(sent.name).toBe('tmp-옛견적_수정.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(sent.bytes.slice().buffer);
  expect(wb.getWorksheet('갑지')?.getCell('B3').value).toMatchObject({ result: 4112000 });
  expect(wb.getWorksheet('을지')?.getCell('C2').border.left?.style).toBe('thin');
});

test('옛 엑셀에 있던 그림이 사본에 빠지면 보내기 전에 알려 준다', async ({ page }) => {
  await openFile(page, 'tmp.xls', makeXls({ picture: true }));
  await button(page, '고치기').click();
  await expect(page.getByText('새 파일에는 빠져요: 그림 1개')).toBeVisible();
});

test('숫자 칸에 글자를 넣을 때 먼저 알려 준다', async ({ page }) => {
  await startEditing(page);
  await cell(page, '견적', 'B3').click();
  await page.getByRole('textbox', { name: '새 값' }).fill('별도 협의');
  await expect(page.getByText('숫자 칸에 글자를 넣어요.')).toBeVisible();
  await button(page, '바꾸기').click();
  await expect(cell(page, '견적', 'B3')).toHaveText('별도 협의');
});

test('날짜 칸은 글자로 적거나 달력에서 골라 고친다', async ({ page }) => {
  await startEditing(page);
  await editCell(page, cell(page, '견적', 'B7'), '2026. 3. 30.');
  await expect(cell(page, '견적', 'B7')).toHaveText('2026년 3월 30일');

  await cell(page, '견적', 'B6').click();
  await page.getByLabel('달력에서 고르기').fill('2026-03-25');
  await expect(page.getByRole('textbox', { name: '새 값' })).toHaveValue('2026-03-25');
  await button(page, '바꾸기').click();
  await expect(cell(page, '견적', 'B6')).toHaveText('2026년 3월 25일');
  await expect(cell(page, '견적', 'C6')).toHaveText('14일');
});

test('수식 칸은 수식을 보여 주고 고치지 못하게 한다', async ({ page }) => {
  await startEditing(page);
  await cell(page, '견적', 'B4').click();
  await expect(page.getByLabel('수식')).toHaveText('=B2*B3');
  await expect(page.getByRole('textbox')).toHaveCount(0);
});

test('긴 글을 고치는 창은 화면을 넘지 않고 안에서 스크롤된다', async ({ page }) => {
  await startEditing(page);
  await cell(page, '긴 글', 'A1').click();
  const box = page.getByRole('textbox', { name: '새 값' });
  await expect(box).toHaveValue(LONG_TEXT);
  expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await expect(button(page, '바꾸기')).toBeInViewport({ ratio: 1 });
});

test('저장해서 보내면 고친 사본이 나가고 목록에 표시된다', async ({ page }) => {
  await startEditing(page, 'tmp-견적서.xlsx');
  await editCell(page, cell(page, '견적', 'B2'), '7');
  await expect(cell(page, '견적', 'B4')).toHaveText('10,500');
  const sent = await saveAndSend(page);
  expect(sent.name).toBe('tmp-견적서_수정.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(sent.bytes.slice().buffer);
  expect(wb.getWorksheet('견적')?.getCell('B2').value).toBe(7);
  expect(wb.getWorksheet('견적')?.getCell('B4').value).toMatchObject({ formula: 'B2*B3', result: 10500 });

  await expect(page.getByText('저장했어요: tmp-견적서_수정.xlsx')).toBeVisible();
  // 저장한 뒤에는 묻지 않고 나간다
  await button(page, '뒤로').click();
  await expect(row(page, 'tmp-견적서_수정.xlsx')).toContainText('고친 문서');
  await expect(row(page, 'tmp-견적서.xlsx')).not.toContainText('고친 문서');
});

test('고치던 중에 앱이 꺼져도 이어서 고친다', async ({ page }) => {
  await startEditing(page);
  await editCell(page, cell(page, '견적', 'B2'), '7');
  await expect(cell(page, '견적', 'B4')).toHaveText('10,500');
  await page.goto('/');
  await expect(row(page, 'tmp.xlsx')).toContainText('고치던 내용이 있어요');
  await row(page, 'tmp.xlsx').getByRole('button').first().click();
  await expect(page.getByText('지난번에 고치던 내용을 이어서 열었어요')).toBeVisible();
  await rendered(page);
  await expect(cell(page, '견적', 'B4')).toHaveText('10,500');
});

test('저장하지 않고 나가면 고치던 내용을 버린다', async ({ page }) => {
  await startEditing(page);
  await editCell(page, cell(page, '견적', 'B2'), '7');
  await button(page, '뒤로').click();
  await button(page, '계속 고치기').click();
  await expect(cell(page, '견적', 'B2')).toHaveText('7');
  await button(page, '뒤로').click();
  await button(page, '저장하지 않고 나가기').click();
  await expect(row(page, 'tmp.xlsx')).toBeVisible();
  await expect(page.getByText('고치던 내용이 있어요')).toHaveCount(0);
  await row(page, 'tmp.xlsx').getByRole('button').first().click();
  await rendered(page);
  await expect(cell(page, '견적', 'B2')).toHaveText('3');
});

test('워드 문단을 고쳐서 보낸다', async ({ page }) => {
  await openFile(page, 'tmp.docx', testdata('docx-form.docx'));
  await button(page, '고치기').click();
  await page.getByText('위와 같이 신청합니다.').click();
  await submitText(page, '고칠 글', '위와 같이 다시 신청합니다.');
  await expect(page.getByText('위와 같이 다시 신청합니다.')).toBeVisible();
  const sent = await saveAndSend(page);
  expect(sent.name).toBe('tmp_수정.docx');
  await button(page, '뒤로').click();
  await openFile(page, '받은 문서.docx', sent.bytes);
  await expect(page.getByText('위와 같이 다시 신청합니다.')).toBeVisible();
});

// 한글은 글자를 그림(SVG)으로 그려서, 쪽 안의 좌표로 누른다. 좌표는 hwp-edit.test.ts 와 같다
async function tapHwp(page: Page, x: number, y: number): Promise<void> {
  const svg = page.locator('.doc-page > svg').first();
  const position = await svg.evaluate((el, at) => {
    const view = (el as SVGSVGElement).viewBox.baseVal;
    const box = el.getBoundingClientRect();
    return { x: ((at.x - view.x) / view.width) * box.width, y: ((at.y - view.y) / view.height) * box.height };
  }, { x, y });
  await svg.click({ position });
}

test('한글 문단을 고쳐서 보낸다', async ({ page }) => {
  await openFile(page, 'tmp.hwp', testdata('hwp-form.hwp'));
  await button(page, '고치기').click();
  await tapHwp(page, 150, 266);
  await expect(page.getByRole('textbox', { name: '고칠 글' })).toHaveValue('위와 같이 신청합니다.');
  await submitText(page, '고칠 글', '위와 같이 다시 신청합니다.');
  await expect(page.getByText('고친 곳 1개')).toBeVisible();
  const sent = await saveAndSend(page);
  expect(sent.name).toBe('tmp_수정.hwp');
  await button(page, '뒤로').click();
  await openFile(page, '받은 문서.hwp', sent.bytes);
  await button(page, '고치기').click();
  await tapHwp(page, 150, 266);
  await expect(page.getByRole('textbox', { name: '고칠 글' })).toHaveValue('위와 같이 다시 신청합니다.');
});

for (const format of ['docx', 'hwp'] as const) {
  test(`잠긴 ${format} 문서는 고칠 수 없다고 알려 준다`, async ({ page }) => {
    await openFile(page, `tmp.${format}`, testdata(`${format}-locked.${format}`));
    await button(page, '고치기').click();
    if (format === 'docx') await page.getByText('위와 같이 신청합니다.').click();
    else await tapHwp(page, 150, 266);
    await expect(page.getByText('이 문서는 보낸 곳에서 고치지 못하게 잠가 두었어요.')).toBeVisible();
  });
}
