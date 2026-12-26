import { test as base, expect, type Download, type Locator, type Page, type Request } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 화면 테스트가 같이 쓰는 동작. 요소는 되도록 사용자가 보는 글자로 찾는다

// 테스트마다 화면 오류와 바깥 주소 요청이 없었는지도 본다. 문서 내용이 밖으로 나가면 안 된다
export const test = base.extend<{ watch: void }>({
  watch: [
    async ({ page, baseURL }, use) => {
      const errors: string[] = [];
      const outside: Request[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => {
        if (/^(https?|wss?):/.test(r.url()) && !r.url().startsWith(`${baseURL}/`)) outside.push(r);
      });
      await page.goto('/');
      await use();
      expect(errors, '화면 오류').toEqual([]);
      // 앱의 보안 설정(CSP)이 막은 요청은 나가지 않은 것이다
      const left = outside.filter((r) => r.failure()?.errorText !== 'csp').map((r) => r.url());
      expect(left, '바깥 주소 요청').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
export const cell = (page: Page, sheet: string, address: string) => page.locator(`[data-sheet="${sheet}"] td[data-cell="${address}"]`);
// 최근에 본 문서 목록의 줄
export const row = (page: Page, text: string | RegExp) => page.getByRole('listitem').filter({ hasText: text });

// 첫 화면의 "파일 열기"로 고른다
export async function pickFile(page: Page, name: string, bytes: Uint8Array): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await button(page, '파일 열기').click();
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
}

export async function openFile(page: Page, name: string, bytes: Uint8Array): Promise<void> {
  await pickFile(page, name, bytes);
  await rendered(page);
}

export const rendered = (page: Page) => expect(page.locator('.doc-scroller')).toHaveAttribute('data-status', 'done');

// 고치는 창의 입력칸에 적고 바꾸기를 누른 뒤 창이 닫히기를 기다린다
export async function submitText(page: Page, label: string, text: string): Promise<void> {
  await page.getByRole('textbox', { name: label }).fill(text);
  await button(page, '바꾸기').click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

export async function editCell(page: Page, target: Locator, text: string): Promise<void> {
  await target.click();
  await submitText(page, '새 값', text);
}

// 브라우저에는 안드로이드 공유 창이 없어서 파일로 내려받는다. 앱이 공유 창에 넘기는 이름과 내용은 같다
export async function saveAndSend(page: Page): Promise<{ name: string; bytes: Uint8Array }> {
  const download: Promise<Download> = page.waitForEvent('download');
  await button(page, '저장해서 보내기').click();
  const file = await download;
  return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(await file.path())) };
}
