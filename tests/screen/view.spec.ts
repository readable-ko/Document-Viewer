import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import ExcelJS from 'exceljs';
import { DELETED_SLIDE, LONG_REMARK, LONG_TITLE, MASTER_PROMPT, MASTER_TEXT, makeBigWorkbook, makeFakeApk, makeLinkDocx, makePdf, makePptx, makeWorkbook, testdata } from '../../tools/make-test-docs.ts';
import { makeSecureHtml } from '../../tools/make-test-html.ts';
import { makeXls } from '../../tools/make-xls.ts';
import { button, cell, expect, openFile, pickFile, row, test } from './app.ts';

test.describe('형식마다 열린다', () => {
  test('엑셀', async ({ page }) => {
    await openFile(page, 'tmp.xlsx', await makeWorkbook());
    await expect(cell(page, '견적', 'B4')).toHaveText('4,500');
    await expect(button(page, '1 / 9시트, 바로 가기')).toBeVisible();
  });

  test('인쇄 영역이 둘인 엑셀은 첫 영역을 보여 준다', async ({ page }) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('견적');
    ws.addRows([['철판', 3, 4, '바깥'], ['볼트', 5, 6, '바깥']]);
    ws.getCell('A1').font = { bold: true };
    ws.pageSetup.printArea = 'A1:B2&&C1:C2';
    await openFile(page, 'tmp.xlsx', new Uint8Array(await wb.xlsx.writeBuffer()));
    await expect(cell(page, '견적', 'A1')).toHaveCSS('font-weight', '700');
    await expect(cell(page, '견적', 'C1')).toHaveCount(0);
  });

  test('옛 엑셀(.xls)도 서식까지 보인다', async ({ page }) => {
    await openFile(page, 'tmp.xls', makeXls());
    await expect(cell(page, '갑지', 'B4')).toHaveText('일금 사백구만이천원정');
    await expect(cell(page, '을지', 'A1')).toHaveCSS('background-color', 'rgb(255, 255, 0)');
    await expect(cell(page, '을지', 'A1')).toHaveCSS('border-top-style', 'solid');
  });

  test('새 형식으로 바꿀 수 없는 옛 엑셀은 보기만 한다', async ({ page }) => {
    await openFile(page, 'tmp.xls', makeXls({ filtered: true }));
    await expect(page.getByText('플)제관공').first()).toBeVisible();
    await expect(button(page, '고치기')).toHaveCount(0);
  });

  test('워드', async ({ page }) => {
    await openFile(page, 'tmp.docx', testdata('docx-form.docx'));
    await expect(page.getByText('위와 같이 신청합니다.')).toBeVisible();
  });

  test('한글', async ({ page }) => {
    await openFile(page, 'tmp.hwp', testdata('hwp-form.hwp'));
    const drawn = page.locator('.doc-page > svg').first();
    await expect(drawn).toBeVisible();
    expect((await drawn.textContent())?.replace(/\s/g, '')).toContain('위와같이신청합니다.');
  });

  test('PPT', async ({ page }) => {
    await openFile(page, 'tmp.pptx', await makePptx());
    await expect(page.getByText('시험 슬라이드 1')).toBeVisible();
    await expect(button(page, '1 / 3장, 바로 가기')).toBeVisible();
    // 파일 번호가 아니라 발표 순서로 놓이고, 목록에서 지운 슬라이드는 나오지 않는다.
    // 슬라이드 마스터의 배경 글과 선은 배경을 숨긴 첫 장에만 없고, 제목 자리 안내는 어디에도 없다
    const slides = page.locator('.pptx-preview-slide-wrapper');
    await expect(slides).toHaveCount(3);
    for (const [i, count] of [0, 1, 1].entries()) {
      await expect(slides.nth(i).getByText(`시험 슬라이드 ${i + 1}`)).toBeVisible();
      await expect(slides.nth(i).getByText(MASTER_TEXT)).toHaveCount(count);
      await expect(slides.nth(i).locator('.slide-master-wrapper svg [stroke="rgba(37,99,235,1)"]')).toHaveCount(count);
    }
    await expect(page.getByText(MASTER_PROMPT)).toHaveCount(0);
    await expect(page.getByText(DELETED_SLIDE)).toHaveCount(0);
    await expect(page.getByText('시험 슬라이드 1')).toHaveCSS('text-align', 'left');
  });

  test('PDF', async ({ page }) => {
    await openFile(page, 'tmp.pdf', makePdf());
    await expect(button(page, '1 / 2쪽, 바로 가기')).toBeVisible();
    // 캔버스에 글자가 그려졌는지 검은 점으로 본다
    await expect.poll(() => page.locator('.doc-content canvas').first().evaluate((el) => {
      const canvas = el as HTMLCanvasElement;
      // 배율에 맞춰 다시 그리면 앞의 캔버스는 크기가 0이 된다. 그때 읽었으면 다음 번에 새 캔버스를 읽는다
      if (canvas.width === 0) return 0;
      const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i] < 80) dark++;
      return dark;
    })).toBeGreaterThan(100);
  });
});

test.describe('엑셀 표 모양', () => {
  test('긴 글과 긴 숫자가 잘리지 않고, 표가 종이를 넘지 않는다', async ({ page }) => {
    await openFile(page, 'tmp.xlsx', await makeWorkbook());
    await expect(page.getByText(LONG_TITLE)).toBeVisible();
    await expect(cell(page, '자재', 'D2')).toHaveText(LONG_REMARK);
    const problems = await page.locator('[data-sheet]').evaluateAll((sheets) => sheets.flatMap((sheet) => {
      const name = sheet.getAttribute('data-sheet');
      const paper = sheet.querySelector<HTMLElement>('.sheet-paper');
      if (!paper) return [`${name}: 종이 없음`];
      const wide = [...paper.querySelectorAll('table')].some((t) => t.offsetWidth > paper.offsetWidth + 1);
      // 줄을 나눈 표의 화면 밖 묶음은 배치되지 않아 폭이 0 이다. 보이는 칸만 잰다
      const cut = [...paper.querySelectorAll('td')].filter((td) => {
        const spill = parseFloat(td.style.getPropertyValue('overflow-clip-margin')) || 0;
        // 넘친 글이 종이 밖으로 나가도 잘린다
        const room = Math.min(td.clientWidth + spill, paper.getBoundingClientRect().right / zoomOf(td) - td.getBoundingClientRect().left / zoomOf(td));
        return td.textContent && td.offsetWidth > 0 && td.scrollWidth > room + 1;
      });
      return [...(wide ? [`${name}: 표가 종이보다 넓음`] : []), ...cut.map((td) => `${name} ${td.dataset.cell}: 잘림`)];
      function zoomOf(el: Element): number {
        return Number((el.closest('.doc-content') as HTMLElement).style.zoom) || 1;
      }
    }));
    expect(problems).toEqual([]);
  });

  // 시트마다 폭이 달라도 첫 열이 화면 밖에서 시작하지 않는다. 확대하거나 넓은 시트로 바로 가도 같다
  test('모든 시트가 왼쪽 같은 자리에서 시작한다', async ({ page }) => {
    const starts = () => page.locator('[data-sheet]').evaluateAll((all) => [...new Set(all.map((el) => Math.round(el.getBoundingClientRect().left)))]);
    await openFile(page, 'tmp.xlsx', await makeWorkbook());
    const opened = await starts();
    expect(opened).toHaveLength(1);
    expect(opened[0]).toBeGreaterThanOrEqual(0);

    await button(page, '1 / 9시트, 바로 가기').click();
    await button(page, '긴 글').click();
    await expect(button(page, '4 / 9시트, 바로 가기')).toBeVisible();
    const jumped = await starts();
    expect(jumped).toHaveLength(1);
    expect(jumped[0]).toBeGreaterThanOrEqual(0);

    await button(page, '크게').click();
    expect(await starts()).toHaveLength(1);
  });

  test('엑셀에서 숨긴 열과 줄은 보이지 않는다', async ({ page }) => {
    await openFile(page, 'tmp.xlsx', await makeWorkbook());
    await expect(cell(page, '자재', 'A4')).toBeVisible();
    expect(await cell(page, '자재', 'B4').evaluate((td) => td.getBoundingClientRect().width)).toBe(0);
    expect(await cell(page, '자재', 'A5').evaluate((td) => td.closest('tr')?.getBoundingClientRect().height)).toBe(0);
  });

  test('10,000줄 엑셀은 끝까지 넘겨 볼 수 있다', async ({ page }) => {
    await openFile(page, 'tmp.xlsx', await makeBigWorkbook());
    // 화면 밖 줄의 높이는 어림값이라 한 번에 끝까지 가지 않는다. 사람이 하듯 이어서 내린다
    await expect(async () => {
      await page.locator('.doc-scroller').evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await expect(page.getByText('자재 품목 10000', { exact: true })).toBeInViewport({ timeout: 200 });
    }).toPass({ timeout: 10_000 });
  });
});

test('시트를 골라 바로 간다', async ({ page }) => {
  await openFile(page, 'tmp.xlsx', await makeWorkbook());
  await button(page, '1 / 9시트, 바로 가기').click();
  await button(page, '시트7').click();
  await expect(page.getByText('7번째 시트')).toBeInViewport();
  await expect(button(page, '7 / 9시트, 바로 가기')).toBeVisible();
});

test('열 수 없는 파일은 까닭을 알려 준다', async ({ page }) => {
  await pickFile(page, 'tmp.txt', new TextEncoder().encode('그냥 글'));
  await expect(page.getByText('이 파일은 볼 수 없어요')).toBeVisible();
  await button(page, '뒤로').click();
  await pickFile(page, 'tmp.pdf', new TextEncoder().encode('%PDF-1.4\n깨진 문서'));
  await expect(page.getByText('이 문서를 열 수 없어요')).toBeVisible();
});

// HTML 을 여는 창은 안드로이드에만 있다. 그 창은 tools/check-html.ts 가 본다
test('HTML 은 브라우저에서 열지 않고 최근 문서에만 남긴다. 목록에서 눌러도 같다', async ({ page }) => {
  await pickFile(page, 'tmp-보안.html', makeSecureHtml());
  await expect(page.getByText('HTML 문서는 휴대폰 앱에서만 열려요')).toBeVisible();
  await expect(button(page, '파일 열기')).toBeVisible();
  await expect(row(page, 'tmp-보안.html')).toContainText('HTML');
  await page.reload();
  await expect(page.getByText('HTML 문서는 휴대폰 앱에서만 열려요')).toBeHidden();
  await row(page, 'tmp-보안.html').getByRole('button').first().click();
  await expect(page.getByText('HTML 문서는 휴대폰 앱에서만 열려요')).toBeVisible();
  await expect(button(page, '파일 열기')).toBeVisible();
});

// 앱 빌드의 Content-Security-Policy 를 본다. 개발 서버에는 이 설정이 없다
test('문서에 든 스크립트는 실행되지 않는다', async ({ page }) => {
  await openFile(page, 'tmp.docx', testdata('docx-form.docx'));
  const result = await page.locator('.doc-content').evaluate(async (content) => {
    const ran: string[] = [];
    Object.assign(window, { mark: (what: string) => ran.push(what) });
    let blocked = 0;
    document.addEventListener('securitypolicyviolation', () => blocked++);
    const inline = document.createElement('script');
    inline.textContent = 'mark("script")';
    const image = document.createElement('div');
    image.innerHTML = '<img src="data:," onerror="mark(\'onerror\')">';
    const link = document.createElement('a');
    link.href = 'javascript:mark("link")';
    content.append(inline, image);
    document.body.append(link); // 문서 안의 링크는 앱이 먼저 붙잡아서, 보안 설정만 보려고 밖에 둔다
    link.click();
    const end = Date.now() + 5000;
    while (blocked < 3 && ran.length === 0 && Date.now() < end) await new Promise((done) => requestAnimationFrame(done));
    return { ran, blocked };
  });
  expect(result).toEqual({ ran: [], blocked: 3 });
});

test('워드 속 링크는 주소를 보여 주고, 열겠다고 해야 브라우저로 나간다', async ({ page, context }) => {
  const opened: string[] = [];
  await context.route('https://evil.example/**', (route) => {
    opened.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '가짜 사이트' });
  });
  await openFile(page, 'tmp-링크.docx', await makeLinkDocx());
  const ask = page.getByRole('alertdialog');

  await page.getByText('청첩장 보기').click();
  await expect(ask).toContainText('문서 속 링크를 열까요?');
  await expect(ask).toContainText('evil.example');
  await button(page, '열지 않기').click();
  await expect(ask).toBeHidden();

  await page.getByText('전화 걸기').click();
  await expect(ask).toContainText('이 링크는 열지 않아요');
  await expect(ask.getByRole('link')).toHaveCount(0);
  await button(page, '확인').click();

  expect(opened).toEqual([]);

  await page.getByText('청첩장 보기').click();
  const popup = page.waitForEvent('popup');
  await ask.getByRole('link', { name: '브라우저로 열기' }).click();
  await (await popup).waitForLoadState();
  expect(opened).toEqual(['https://evil.example/wedding.apk']);
  await expect(ask).toBeHidden();
});

test('문서인 척하는 앱 설치 파일은 설치하지 말라고 알린다', async ({ page }) => {
  await pickFile(page, '모바일 청첩장.pdf', await makeFakeApk());
  await expect(page.getByText('문서가 아니라 앱 설치 파일이에요')).toBeVisible();
  await expect(page.getByText('설치하지 말고 지우세요')).toBeVisible();
});

test('목차처럼 문서 안으로 가는 링크를 누르면 문서를 닫지 않고 그 자리로 간다', async ({ page }) => {
  await openFile(page, 'tmp-링크.docx', await makeLinkDocx());
  await expect(page.getByText('오시는 길입니다.')).not.toBeInViewport();
  await page.getByText('오시는 길로 가기').click();
  await expect(page.getByText('오시는 길입니다.')).toBeInViewport();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('워드가 품은 HTML 은 글만 보이고 바깥에 아무것도 요청하지 못한다', async ({ page }) => {
  const reached: string[] = [];
  const server = createServer((req, res) => {
    reached.push(req.url ?? '');
    res.end();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  try {
    await openFile(page, 'tmp-링크.docx', await makeLinkDocx(`http://127.0.0.1:${port}`));
    await page.waitForTimeout(1500); // 저절로 옮겨 가려 하는 시간을 준다
    await expect(page.frameLocator('section.docx iframe').getByText('품은 HTML')).toBeVisible();
    expect(reached).toEqual([]);
    await expect(page).toHaveTitle('문서 보기');
  } finally {
    server.close();
  }
});
