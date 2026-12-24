import type { Page } from '@playwright/test';
import { makePdf, makeWorkbook } from '../../tools/make-test-docs.ts';
import { button, cell, editCell, expect, openFile, row, saveAndSend, submitText, test } from './app.ts';

const title = (page: Page) => page.getByRole('heading', { level: 1 });

test('목록에서 이름을 바꾸면 확장자는 그대로고, 앱을 껐다 켜도 남는다', async ({ page }) => {
  await openFile(page, 'tmp-문서.pdf', makePdf());
  await button(page, '뒤로').click();
  await button(page, 'tmp-문서.pdf 이름 바꾸기와 지우기').click();
  await button(page, '이름 바꾸기').click();
  await expect(page.getByRole('textbox', { name: '새 이름' })).toHaveValue('tmp-문서');
  await submitText(page, '새 이름', '3월 도면');
  await expect(row(page, '3월 도면.pdf')).toBeVisible();
  await page.goto('/');
  await expect(row(page, '3월 도면.pdf')).toBeVisible();
  await expect(row(page, 'tmp-문서.pdf')).toHaveCount(0);
});

test('같은 파일을 다른 이름으로 다시 받아도 바꾼 이름을 쓴다', async ({ page }) => {
  await openFile(page, 'tmp-문서.pdf', makePdf());
  await button(page, 'tmp-문서.pdf, 이름 바꾸기').click();
  await submitText(page, '새 이름', '3월 도면');
  await expect(title(page)).toHaveText('3월 도면.pdf');
  await button(page, '뒤로').click();
  await openFile(page, '다시 받은 문서.pdf', makePdf());
  await expect(title(page)).toHaveText('3월 도면.pdf');
  await button(page, '뒤로').click();
  // 이름은 문서 위와 목록에서 따로 지켜진다. 목록도 본다
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await expect(row(page, '3월 도면.pdf')).toBeVisible();
});

test('고치던 중에 이름을 바꿔도 고친 내용이 남고, 바꾼 이름 그대로 보낸다', async ({ page }) => {
  await openFile(page, 'tmp-견적서.xlsx', await makeWorkbook());
  await button(page, '고치기').click();
  await editCell(page, cell(page, '견적', 'B2'), '7');
  await expect(cell(page, '견적', 'B4')).toHaveText('10,500');
  await button(page, 'tmp-견적서.xlsx, 이름 바꾸기').click();
  await submitText(page, '새 이름', '3월 철판 견적');
  await expect(title(page)).toHaveText('3월 철판 견적.xlsx');
  await expect(page.getByText('바뀐 칸 1개')).toBeVisible();
  await expect(cell(page, '견적', 'B4')).toHaveText('10,500');
  expect((await saveAndSend(page)).name).toBe('3월 철판 견적.xlsx');
  await button(page, '뒤로').click();
  // 원본과 사본의 이름이 같아서 "고친 문서" 표시로 구분한다
  await expect(row(page, '3월 철판 견적.xlsx')).toHaveCount(2);
  await expect(row(page, '고친 문서')).toHaveCount(1);
});

test('빈 이름은 받지 않는다', async ({ page }) => {
  await openFile(page, 'tmp-문서.pdf', makePdf());
  await button(page, 'tmp-문서.pdf, 이름 바꾸기').click();
  await page.getByRole('textbox', { name: '새 이름' }).fill('  ');
  await button(page, '바꾸기').click();
  await expect(page.getByText('이름을 적어 주세요')).toBeVisible();
  await button(page, '취소').click();
  await expect(title(page)).toHaveText('tmp-문서.pdf');
});

test('목록에서 지우기 전에 묻고, 지우면 다시 켜도 없다', async ({ page }) => {
  await openFile(page, 'tmp-문서.pdf', makePdf());
  await button(page, '뒤로').click();
  const askRemove = async () => {
    await button(page, 'tmp-문서.pdf 이름 바꾸기와 지우기').click();
    await button(page, '목록에서 지우기').click();
  };
  await askRemove();
  await button(page, '그대로 두기').click();
  await expect(row(page, 'tmp-문서.pdf')).toBeVisible();
  await askRemove();
  await button(page, '지우기').click();
  await expect(page.getByText('아직 본 문서가 없어요')).toBeVisible();
  await page.goto('/');
  await expect(page.getByText('아직 본 문서가 없어요')).toBeVisible();
});
