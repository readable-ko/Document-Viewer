import type { Page } from '@playwright/test';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { makeLongDocx, makeWorkbook, testdata } from '../../tools/make-test-docs.ts';
import { button, expect, openFile, submitText, test } from './app.ts';

// PDF 를 파일로 쓰는 일은 안드로이드(PdfPlugin.java)가 한다. 여기서는 Chrome 의 인쇄로 대신해서 쪽 나눔과 내용을 본다.
// 안드로이드는 종이 크기를 한 가지만 쓰므로 여기서도 앱이 넘긴 크기를 종이로 쓴다

type PdfPage = { width: number; height: number; text: string; right: number; bottom: number };

async function readPdf(bytes: Uint8Array): Promise<PdfPage[]> {
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: VerbosityLevel.ERRORS }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, i) => {
    const page = await doc.getPage(i + 1);
    const items = (await page.getTextContent()).items.flatMap((x) => ('str' in x && x.str.trim() ? [x] : []));
    return {
      width: page.view[2], height: page.view[3], text: items.map((x) => x.str).join('').replace(/\s/g, ''),
      right: Math.max(0, ...items.map((x) => x.transform[4] + x.width)), bottom: Math.min(...items.map((x) => x.transform[5])),
    };
  }));
}

async function fakePhone(page: Page, { fail = false, canSave = true } = {}) {
  const phone = { made: [] as { name: string; pages: PdfPage[] }[], saved: 0, shared: 0 };
  let last: Buffer = Buffer.from('');
  await page.route('**/__native/pdf/*', async (route) => {
    const method = route.request().url().split('/').pop();
    if (method === 'make') {
      if (fail) return route.fulfill({ status: 500, body: '자리가 모자라요' });
      const { name, width, height } = route.request().postDataJSON() as { name: string; width: number; height: number };
      last = await page.pdf({ width: `${width}px`, height: `${height}px`, preferCSSPageSize: true, printBackground: true });
      phone.made.push({ name, pages: await readPdf(last) });
      return route.fulfill({ json: { path: '/__native/pdf-file', canSave } });
    }
    if (method === 'save') phone.saved += 1;
    if (method === 'share') phone.shared += 1;
    return route.fulfill({ json: {} });
  });
  await page.route('**/__native/pdf-file', (route) => route.fulfill({ body: last, contentType: 'application/pdf' }));
  return phone;
}

const preview = (page: Page) => page.getByRole('dialog', { name: 'PDF 미리 보기' });
const makePdf = async (page: Page) => {
  await button(page, 'PDF로 만들기').click();
  await expect(preview(page).locator('.doc-scroller')).toHaveAttribute('data-status', 'done');
};
const A4 = { width: 595, height: 842 };

test('한글 문서를 PDF 로 만들면 쪽 수와 크기가 화면과 같고, 앱 화면의 글자는 들어가지 않는다', async ({ page }) => {
  const phone = await fakePhone(page);
  await openFile(page, 'tmp-양식.hwp', testdata('hwp-form.hwp'));
  const shown = (await page.locator('.doc-page svg').allTextContents()).map((t) => t.replace(/\s/g, ''));
  await makePdf(page);
  const [made] = phone.made;
  expect(made.name).toBe('tmp-양식.pdf');
  expect(made.pages).toHaveLength(shown.length);
  for (const p of made.pages) {
    expect(Math.abs(p.width - A4.width)).toBeLessThan(2);
    expect(Math.abs(p.height - A4.height)).toBeLessThan(2);
  }
  // 글자가 그림이 되지 않고 남는다. 순서는 그리는 방식에 따라 다를 수 있어 글자 수로 견준다
  expect(made.pages.map((p) => [...p.text].sort().join(''))).toEqual(shown.map((t) => [...t].sort().join('')));

  await button(page, '휴대폰에 저장').click();
  await expect(preview(page).getByRole('status')).toContainText('다운로드');
  await button(page, '보내기').click();
  await expect.poll(() => [phone.saved, phone.shared]).toEqual([1, 1]);
  await button(page, '닫기').click();
  await expect(preview(page)).toBeHidden();
  await expect(page.locator('.print-root')).toHaveCount(0);
});

test('고친 문서는 고친 글로 만들고, 고치는 중에는 만들지 않는다', async ({ page }) => {
  const phone = await fakePhone(page);
  await openFile(page, 'tmp-양식.docx', testdata('docx-form.docx'));
  await button(page, '고치기').click();
  await expect(button(page, 'PDF로 만들기')).toHaveCount(0);
  await page.getByText('위와 같이 신청합니다.').click();
  await submitText(page, '고칠 글', '바꾼 글입니다.');
  await button(page, '고치기 끝').click();
  await makePdf(page);
  expect(phone.made[0].name).toBe('tmp-양식_수정.pdf');
  expect(phone.made[0].pages.map((p) => p.text).join('')).toContain('바꾼글입니다.');
});

test('쪽 나눔 표시가 없는 긴 워드도 A4 로 나뉘어 글이 빠지지 않고, 가로 쪽은 가로로 나온다', async ({ page }) => {
  const phone = await fakePhone(page);
  await openFile(page, 'tmp-긴글.docx', await makeLongDocx(150));
  await makePdf(page);
  const { pages } = phone.made[0];
  const landscape = pages.pop()!;
  expect(landscape.text).toBe('가로쪽입니다.');
  expect(landscape.width).toBeGreaterThan(landscape.height);
  expect(landscape.right).toBeCloseTo(landscape.width - 72, -1); // 오른쪽 여백 1인치
  // 가로 쪽 폭에 맞춰 글자가 줄면 3쪽이 된다
  expect(pages.length).toBeGreaterThan(3);
  expect(pages.map((p) => p.text).join('').match(/문단\d+번/g)).toEqual(Array.from({ length: 150 }, (_, i) => `문단${i + 1}번`));
  for (const p of pages) {
    expect(Math.abs(p.height - A4.height)).toBeLessThan(2);
    // 쪽마다 아래 여백이 남는다
    expect(p.bottom).toBeGreaterThan(50);
  }
});

test('만들지 못하면 까닭을 알리고 문서는 그대로 보인다', async ({ page }) => {
  await fakePhone(page, { fail: true });
  await openFile(page, 'tmp-양식.hwp', testdata('hwp-form.hwp'));
  await button(page, 'PDF로 만들기').click();
  await expect(page.getByRole('alertdialog')).toContainText('PDF를 만들지 못했어요');
  await button(page, '확인').click();
  await expect(page.locator('.doc-page').first()).toBeVisible();
  await expect(page.locator('.print-root')).toHaveCount(0);
});

test('저장할 수 없는 옛 안드로이드에서는 보내기만 보이고, 엑셀에는 PDF 단추가 없다', async ({ page }) => {
  await fakePhone(page, { canSave: false });
  await openFile(page, 'tmp-양식.hwp', testdata('hwp-form.hwp'));
  await makePdf(page);
  await expect(button(page, '보내기')).toBeVisible();
  await expect(button(page, '휴대폰에 저장')).toHaveCount(0);
  await button(page, '닫기').click();
  await button(page, '뒤로').click();
  await openFile(page, 'tmp-엑셀.xlsx', await makeWorkbook());
  await expect(button(page, '고치기')).toBeVisible();
  await expect(button(page, 'PDF로 만들기')).toHaveCount(0);
});
