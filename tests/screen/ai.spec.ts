import type { Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { makeWorkbook, testdata } from '../../tools/make-test-docs.ts';
import { button, cell, expect, openFile, rendered, row, saveAndSend, test } from './app.ts';

// AI 와 받아쓰기는 가짜다. 앱에서 안드로이드로 넘어가는 자리에서 답을 준다. 진짜 AI 의 정확도는 tools/ai-eval.ts 로 잰다

const KEY = `sk-${'x'.repeat(30)}`;
const CLAUDE_KEY = `sk-ant-api03-${'x'.repeat(30)}`;
const UPSTAGE_KEY = `up_${'x'.repeat(29)}`;

// 안드로이드 쪽(Company.java)이 키를 보고 회사를 알아보는 법과 같다
type Company = 'openai' | 'claude' | 'upstage';
function companyOf(key: string | undefined): Company | undefined {
  if (key && /^sk-ant-[\w-]{16,}$/.test(key)) return 'claude';
  if (key && /^sk-(?!ant-)[\w-]{20,}$/.test(key)) return 'openai';
  if (key && /^up_[\w-]{20,}$/.test(key)) return 'upstage';
  return undefined;
}

const answerText = (changes: Record<string, string>, question = '') =>
  JSON.stringify({ changes: Object.entries(changes).map(([id, text]) => ({ id, text })), question });
const answer = (changes: Record<string, string>, question = '') => ({
  status: 200,
  body: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: answerText(changes, question) } }] }),
});
const claudeAnswer = (changes: Record<string, string>) => ({
  status: 200,
  body: JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: answerText(changes) }] }),
});

const refusal = (status: number, message: string, code: string | null = null) => ({ status, body: JSON.stringify({ error: { message, code } }) });
const RIGHT_KEY = refusal(400, 'you must provide a model parameter');
const WRONG_KEY = refusal(401, 'Incorrect API key provided: sk-xxx***xxx.', 'invalid_api_key');
const NO_SCOPE = refusal(401, 'You have insufficient permissions for this operation. Missing scopes: model.request.', 'missing_scope');
const WRONG_CLAUDE_KEY = { status: 401, body: '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}' };

type SentBody = { model: string; system?: string; messages: { content: string }[] };

// ready 는 OpenAI 키를 넣고 동의까지 한 사람이다
async function fakeAi(page: Page, replies: { status: number; body: string }[], { ready = true, heard = '', wait = Promise.resolve() } = {}) {
  // copied 는 안드로이드가 복사한 글에서 찾아 준 키다. 키가 아니면 없다
  // check 는 키를 확인할 때 회사가 줄 답이다. 맞는 키는 빈 부탁이라는 400 을 받는다. null 은 연결 안 됨
  // sent 는 보낸 부탁의 글이고, bodies 는 받은 회사와 보낸 것 전체다
  const phone = {
    key: ready ? KEY : '',
    sent: [] as string[],
    bodies: [] as ({ to: Company } & SentBody)[],
    check: RIGHT_KEY as { status: number; body: string } | null,
    checked: [] as (string | undefined)[],
    copied: undefined as string | undefined,
  };
  if (ready) await page.evaluate(() => localStorage.setItem('ai-agreed-2', 'test'));
  await page.route('**/__native/ai/*', async (route) => {
    const options = route.request().postDataJSON() as { key?: string; company?: string; body?: string };
    const method = route.request().url().split('/').pop();
    if (method === 'status') return route.fulfill({ json: { company: companyOf(phone.key) } });
    if (method === 'saveKey') {
      phone.key = options.key ?? '';
      return route.fulfill({ json: {} });
    }
    if (method === 'checkKey') {
      const company = companyOf(options.key ?? phone.key);
      if (company) phone.checked.push(options.key);
      return route.fulfill({ json: company ? { company, ...phone.check } : {} });
    }
    if (method === 'copiedKey') return route.fulfill({ json: { key: phone.copied } });
    if (method === 'listen') return route.fulfill({ json: heard ? { text: heard } : {} });
    const to = companyOf(phone.key);
    if (!to || to !== options.company) return route.abort();
    const body = JSON.parse(options.body ?? '') as SentBody;
    phone.sent.push(body.messages.at(-1)!.content);
    phone.bodies.push({ to, ...body });
    const reply = replies.shift();
    await wait;
    return route.fulfill({ json: reply });
  });
  return phone;
}

const askButton = (page: Page) => button(page, 'AI에게 말로 고치기');
const box = (page: Page) => page.getByRole('textbox', { name: '부탁할 말' });
const changes = (page: Page, name = '바뀔 곳') => page.getByRole('list', { name }).getByRole('listitem');

async function openAsk(page: Page, name = 'tmp.xlsx', bytes?: Uint8Array): Promise<void> {
  await openFile(page, name, bytes ?? (await makeWorkbook()));
  await button(page, '고치기').click();
  await askButton(page).click();
}
async function ask(page: Page, text: string): Promise<void> {
  await box(page).fill(text);
  await button(page, '보내기').click();
}

const keyField = (page: Page) => page.getByLabel('API 키');
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });

test('처음에는 키와 동의를 받고, 보내기를 누르기 전에는 아무것도 보내지 않는다', async ({ page }) => {
  const phone = await fakeAi(page, [answer({ '1!B2': '7' })], { ready: false });
  await openAsk(page);
  await expect(page.getByText('OpenAI, Claude, Upstage 키를 모두 쓸 수 있고')).toBeVisible();
  await keyField(page).fill('엉뚱한 글');
  await button(page, '키 넣기').click();
  await expect(page.getByText('sk- 나 up_ 로 시작하는 키')).toBeVisible();
  expect(phone.checked).toEqual([]);
  await keyField(page).fill(` ${KEY} `);
  await button(page, '키 넣기').click();
  await expect(page.getByText('맞는 OpenAI 키예요. 넣어 두었어요.')).toBeVisible();
  expect(phone.key).toBe(KEY);
  await button(page, '확인').click();
  await expect(page.getByText('미국 회사 OpenAI로 보내요')).toBeVisible();
  await button(page, '쓰지 않기').click();
  await expect(page.getByRole('dialog')).toBeHidden();

  // 키는 넣었으므로 동의만 다시 묻는다
  await askButton(page).click();
  await expect(page.getByText('미국 회사 OpenAI로 보내요')).toBeVisible();
  await button(page, '동의하고 쓰기').click();
  await expect(box(page)).toBeVisible();
  expect(phone.sent).toEqual([]);
  await ask(page, '철판 수량 7개로');
  await expect(changes(page)).toHaveCount(1);
  expect(phone.sent).toHaveLength(1);
  expect(phone.sent[0]).toContain('요청: 철판 수량 7개로');
});

for (const { company, key, name, receiver, model, reply } of [
  { company: 'openai', key: KEY, name: 'OpenAI', receiver: '미국 회사 OpenAI로', model: 'gpt-6-luna', reply: answer({ '1!B2': '7' }) },
  { company: 'claude', key: CLAUDE_KEY, name: 'Claude', receiver: '미국 회사 Anthropic으로', model: 'claude-haiku-5-5', reply: claudeAnswer({ '1!B2': '7' }) },
  { company: 'upstage', key: UPSTAGE_KEY, name: 'Upstage', receiver: '한국 회사 Upstage로', model: 'solar-mini-4-5', reply: answer({ '1!B2': '7' }) },
] as const) {
  test(`키를 보고 회사를 알아보고, 동의를 받아 그 회사로만 보낸다: ${name}`, async ({ page }) => {
    const phone = await fakeAi(page, [reply], { ready: false });
    phone.copied = key;
    await openAsk(page);
    await button(page, '복사한 키 붙여넣기').click();
    await expect(page.getByText(`맞는 ${name} 키예요. 넣어 두었어요.`)).toBeVisible();
    await button(page, '확인').click();
    await expect(page.getByText(`${receiver} 보내요`)).toBeVisible();
    await expect(page.getByText('다른 나라에 있는 서버')).toHaveCount(company === 'upstage' ? 1 : 0);
    await button(page, '동의하고 쓰기').click();
    await expect(page.getByText(`이 문서의 글이 ${name}로 가요`)).toBeVisible();
    await ask(page, '수량 7개로');
    await expect(changes(page)).toHaveCount(1);
    expect(phone.bodies).toHaveLength(1);
    expect(phone.bodies[0]).toMatchObject({ to: company, model });
    expect(phone.sent[0]).toContain('요청: 수량 7개로');

    // 다음부터는 묻지 않고 바로 연다. 설정에는 어느 회사 키인지 나온다
    await button(page, '다시 말하기').click();
    await button(page, '닫기').click();
    await askButton(page).click();
    await expect(box(page)).toBeVisible();
    await button(page, 'AI 설정 열기').click();
    await expect(page.getByText(`${name} 키가 들어 있어요`)).toBeVisible();
  });
}

test('앞 버전에서 OpenAI 키를 넣고 동의한 사람에게는 다시 묻지 않는다', async ({ page }) => {
  await fakeAi(page, []);
  await openAsk(page);
  await expect(box(page)).toBeVisible();
  await expect(page.getByText('이 문서의 글이 OpenAI로 가요')).toBeVisible();
});

test('다른 회사의 키로 바꾸면 동의를 다시 받기 전에는 보내지 않고, 적던 부탁은 남는다', async ({ page }) => {
  const phone = await fakeAi(page, [claudeAnswer({ '1!B2': '7' })]);
  await openAsk(page);
  await box(page).fill('수량 7개로');
  await button(page, 'AI 설정 열기').click();
  await keyField(page).fill(CLAUDE_KEY);
  await button(page, '키 넣기').click();
  await button(page, '확인').click();
  await button(page, '쓰지 않기').click();
  await expect(page.getByText('이 문서의 글이 Claude로 가요')).toBeVisible();

  await button(page, '보내기').click();
  await expect(page.getByText('미국 회사 Anthropic으로 보내요')).toBeVisible();
  await button(page, '동의하고 쓰기').click();
  await expect(page.getByText('문서의 글을 AI 회사로 보내요')).toBeHidden();
  await expect(box(page)).toHaveValue('수량 7개로');
  expect(phone.sent).toEqual([]);

  await button(page, '보내기').click();
  await expect(changes(page)).toHaveCount(1);
  expect(phone.bodies.map((b) => b.to)).toEqual(['claude']);

  // 이미 동의한 회사로 돌아오면 묻지 않는다
  await button(page, '다시 말하기').click();
  await button(page, 'AI 설정 열기').click();
  await keyField(page).fill(KEY);
  await button(page, '키 넣기').click();
  await button(page, '확인').click();
  await expect(page.getByText('이 문서의 글이 OpenAI로 가요')).toBeVisible();
});

test('부탁하는 창에서 키를 지우고 보내기를 누르면 키부터 받는다', async ({ page }) => {
  const phone = await fakeAi(page, []);
  await openAsk(page);
  await box(page).fill('수량 7개로');
  await button(page, 'AI 설정 열기').click();
  await button(page, '들어 있는 키 지우기').click();
  await button(page, '보내기').click();
  await expect(keyField(page)).toBeVisible();
  expect(phone.sent).toEqual([]);
});

test('키 만들기에서 회사마다 키 페이지와 결제 페이지를 바로 연다', async ({ page }) => {
  await fakeAi(page, [], { ready: false });
  await page.setViewportSize({ width: 360, height: 640 });
  await button(page, 'AI 설정').click();
  await button(page, '키 만들기').click();
  await expect(page.getByRole('heading', { name: '키 만들기' })).toBeVisible();
  const back = button(page, '돌아가서 키 넣기');
  await expect(back).toBeInViewport({ ratio: 1 });
  await expect(link(page, 'OpenAI 키 만들기')).toBeInViewport({ ratio: 1 }); // 내리지 않아도 보인다
  // 진짜 회사 페이지로 나가지 않게 누르지 않고 주소만 본다
  for (const [name, url] of [
    ['OpenAI 키 만들기', 'https://platform.openai.com/api-keys'],
    ['OpenAI에 돈 넣기', 'https://platform.openai.com/settings/organization/billing/overview'],
    ['Claude 키 만들기', 'https://platform.claude.com/settings/keys'],
    ['Claude에 돈 넣기', 'https://platform.claude.com/settings/billing'],
    ['Upstage 키 만들기', 'https://console.upstage.ai/api-keys'],
    ['Upstage에 돈 넣기', 'https://console.upstage.ai/billing'],
  ]) {
    await expect(link(page, name)).toHaveAttribute('href', url);
    // 새 창으로 여는 링크라야 앱 화면은 그대로 있고 안드로이드가 브라우저를 띄운다
    await expect(link(page, name)).toHaveAttribute('target', '_blank');
    await link(page, name).scrollIntoViewIfNeeded();
    await expect(link(page, name)).toBeInViewport({ ratio: 1 });
  }
  await expect(page.getByRole('link')).toHaveCount(6);

  await back.click();
  await expect(keyField(page)).toBeVisible();
  // 안드로이드 뒤로 버튼도 창 밖을 누른 것과 같이 키 넣는 곳으로 돌아온다
  await button(page, '키 만들기').click();
  await expect(back).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(keyField(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('바뀔 곳을 보여 주고 확인해야 바뀐다. 여러 칸도 되돌리기 한 번에 돌아간다', async ({ page }) => {
  await fakeAi(page, [answer({ '1!B2': '7', '1!B3': '2000' })]);
  await openAsk(page);
  await ask(page, '수량 7개, 단가 2000원으로');
  await expect(page.getByRole('heading', { name: '2곳을 이렇게 바꿀까요?' })).toBeVisible();
  await expect(changes(page).nth(1)).toContainText('견적 B3 칸');
  await expect(changes(page).nth(1)).toContainText('지금1500');
  await expect(changes(page).nth(1)).toContainText('바꾼 뒤2000');
  await expect(cell(page, '견적', 'B2')).toHaveText('3');
  await button(page, '2곳 바꾸기').click();
  await expect(cell(page, '견적', 'B4')).toHaveText('14,000');
  await button(page, '되돌리기').click();
  await expect(cell(page, '견적', 'B2')).toHaveText('3');
  await expect(cell(page, '견적', 'B4')).toHaveText('4,500');
  await expect(button(page, '되돌리기')).toBeDisabled();
});

test('AI 로 바꾸고 나갔다가 다시 열면 이어지고, 고친 사본이 나간다', async ({ page }) => {
  await fakeAi(page, [answer({ '1!B2': '7' })]);
  await openAsk(page, 'tmp-견적.xlsx');
  await ask(page, '수량 7개로');
  await button(page, '1곳 바꾸기').click();
  await expect(cell(page, '견적', 'B4')).toHaveText('10,500');
  await page.goto('/');
  await row(page, 'tmp-견적.xlsx').getByRole('button').first().click();
  await rendered(page);
  await expect(cell(page, '견적', 'B4')).toHaveText('10,500');
  expect((await saveAndSend(page)).name).toBe('tmp-견적_수정.xlsx');
});

test('같은 이름과 값인데 빠진 칸은 골라야 함께 바뀐다', async ({ page }) => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('을지').addRows([['제관공', 4, 241000], ['비계공', 2, 241000], ['제관공', 8, 241000]]);
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  await fakeAi(page, [answer({ C1: '246000' }), answer({ C1: '246000' })]);
  await openAsk(page, 'tmp-노무비.xlsx', bytes);
  await ask(page, '제관공 단가 5천원 올려줘');
  await expect(changes(page, '더 있는 칸')).toHaveCount(1);
  await button(page, '1곳 바꾸기').click();
  await expect(cell(page, '을지', 'C1')).toHaveText('246000');
  await expect(cell(page, '을지', 'C3')).toHaveText('241000');
  await button(page, '되돌리기').click();
  await expect(cell(page, '을지', 'C1')).toHaveText('241000');

  await askButton(page).click();
  await ask(page, '제관공 단가 5천원 올려줘');
  await page.getByRole('checkbox').check();
  await button(page, '2곳 바꾸기').click();
  await expect(cell(page, '을지', 'C3')).toHaveText('246000');
  await expect(cell(page, '을지', 'C2')).toHaveText('241000');
});

test('바뀔 곳이 많아도 버튼이 보이고, 목록은 안에서 스크롤된다', async ({ page }) => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('을지').addRows(Array.from({ length: 14 }, () => ['제관공', 4, 241000]));
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  await fakeAi(page, [answer(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`C${i + 1}`, '246000'])))]);
  await openAsk(page, 'tmp-노무비.xlsx', bytes);
  await ask(page, '제관공 단가 5천원 올려줘');
  await expect(changes(page)).toHaveCount(12);
  await expect(changes(page, '더 있는 칸')).toHaveCount(2);
  await expect(button(page, '12곳 바꾸기')).toBeInViewport({ ratio: 1 });
  await page.getByRole('checkbox').check();
  await expect(changes(page, '더 있는 칸').last()).toBeInViewport();
  await button(page, '14곳 바꾸기').click();
  await expect(cell(page, '을지', 'C14')).toHaveText('246000');
});

test('이름만 같고 값이 다른 칸을 빠뜨리면 알리기만 하고 바꾸지 않는다', async ({ page }) => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('내역서').addRows([['케이블', 300, 1200], ['케이블', 200, 1800], ['케이블', 100, 2600], ['볼트', 40, 700]]);
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  const some = answer({ C1: '1080', C2: '1620' });
  await fakeAi(page, [some, answer({ C1: '1080', C2: '1620', C3: '2340' }), some]);
  await openAsk(page, 'tmp-내역서.xlsx', bytes);
  await ask(page, '케이블 단가를 전부 십 프로 내려 줘');
  await expect(changes(page, '이름만 같은 칸')).toHaveCount(1);
  await expect(changes(page, '이름만 같은 칸')).toContainText('케이블');
  await expect(changes(page, '이름만 같은 칸')).toContainText('C3 칸');
  await expect(changes(page, '이름만 같은 칸')).toContainText('2600');
  // 새 값을 모르므로 함께 바꾸기를 묻지 않는다
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '2곳을 이렇게 바꿀까요?' })).toBeVisible();

  // 다시 말해서 빠짐없이 바꾼 답에는 알리지 않는다
  await button(page, '다시 말하기').click();
  await button(page, '보내기').click();
  await expect(changes(page)).toHaveCount(3);
  await expect(page.getByRole('list', { name: '이름만 같은 칸' })).toHaveCount(0);

  // 알림을 보고도 그대로 바꾸면 보여 준 두 곳만 바뀐다
  await button(page, '다시 말하기').click();
  await button(page, '보내기').click();
  await expect(changes(page, '이름만 같은 칸')).toHaveCount(1);
  await button(page, '2곳 바꾸기').click();
  await expect(cell(page, '내역서', 'C1')).toHaveText('1080');
  await expect(cell(page, '내역서', 'C2')).toHaveText('1620');
  await expect(cell(page, '내역서', 'C3')).toHaveText('2600');
});

test('이름만 같은 칸이 많아도 작은 화면에서 버튼이 보이고, 목록은 안에서 스크롤된다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('내역서').addRows(Array.from({ length: 14 }, (_, i) => ['케이블', 10, 1000 + i]));
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  await fakeAi(page, [answer({ C1: '900', C2: '901' })]);
  await openAsk(page, 'tmp-내역서.xlsx', bytes);
  await ask(page, '케이블 단가를 전부 십 프로 내려 줘');
  await expect(changes(page, '이름만 같은 칸')).toHaveCount(12);
  await changes(page, '이름만 같은 칸').last().scrollIntoViewIfNeeded();
  await expect(changes(page, '이름만 같은 칸').last()).toBeInViewport({ ratio: 1 });
  await expect(button(page, '다시 말하기')).toBeInViewport({ ratio: 1 });
  await expect(button(page, '2곳 바꾸기')).toBeInViewport({ ratio: 1 });
});

test('바뀔 곳이 많아 알림이 아래에 숨어도, 빠졌을 수 있는 칸이 있다고 늘 보이고 누르면 내려간다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const wb = new ExcelJS.Workbook();
  // C1~C5 를 바꾼다. C6 은 값까지 같고, C7 은 이름만 같다
  wb.addWorksheet('내역서').addRows([1200, 1300, 1400, 1500, 1600, 1200, 2600].map((price) => ['케이블', 10, price]));
  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  const most = { C1: '1080', C2: '1170', C3: '1260', C4: '1350', C5: '1440' };
  await fakeAi(page, [answer(most), answer({ ...most, C6: '1080', C7: '2340' })]);
  await openAsk(page, 'tmp-내역서.xlsx', bytes);
  await ask(page, '케이블 단가를 전부 십 프로 내려 줘');
  await expect(changes(page, '더 있는 칸')).not.toBeInViewport();
  await expect(button(page, '빠졌을 수 있는 칸 2곳 보기')).toBeInViewport({ ratio: 1 });
  await button(page, '빠졌을 수 있는 칸 2곳 보기').click();
  await expect(changes(page, '더 있는 칸')).toBeInViewport();

  await button(page, '다시 말하기').click();
  await button(page, '보내기').click();
  await expect(changes(page)).toHaveCount(7);
  await expect(page.getByRole('button', { name: '빠졌을 수 있는 칸' })).toHaveCount(0);
});

test('AI 가 되물으면 보여 주고, 말로 덧붙여 다시 보낸다', async ({ page }) => {
  const phone = await fakeAi(page, [answer({}, '수량인가요, 단가인가요?'), answer({ '1!B2': '7' })], { heard: '수량이야' });
  await openAsk(page);
  await ask(page, '7로 바꿔');
  await expect(page.getByText('수량인가요, 단가인가요?')).toBeVisible();
  await button(page, '눌러서 말하기').click();
  await expect(box(page)).toHaveValue('7로 바꿔 수량이야');
  await button(page, '보내기').click();
  await expect(changes(page)).toHaveCount(1);
  expect(phone.sent[1]).toContain('요청: 7로 바꿔 수량이야');
});

test('칸을 보러 창을 닫아도 적던 말과 AI 의 물음이 남고, 누른 칸을 부탁에 넣는다', async ({ page }) => {
  const phone = await fakeAi(page, [answer({}, '어느 칸을 바꿀까요?'), answer({ '1!B2': '7' })]);
  await openAsk(page);
  await ask(page, '수량 7개로');
  await expect(page.getByText('어느 칸을 바꿀까요?')).toBeVisible();
  await box(page).fill('수량을 7개로');
  await page.keyboard.press('Escape'); // 창 밖을 누른 것과 같다
  await expect(page.getByText('적던 부탁은 그대로 있어요')).toBeVisible();

  // 수식 칸에서도 넣을 수 있다. 칸만 보고 닫아도 남는다
  await cell(page, '견적', 'B4').click();
  await button(page, '확인').click();
  await cell(page, '견적', 'B2').click();
  await button(page, '이 칸을 AI 부탁에 넣기').click();
  await expect(box(page)).toHaveValue('수량을 7개로 견적 B2 칸');
  await expect(page.getByText('어느 칸을 바꿀까요?')).toBeVisible();
  await button(page, '닫기').click();
  await askButton(page).click();
  await button(page, '보내기').click();
  await expect(changes(page)).toHaveCount(1);
  expect(phone.sent[1]).toContain('요청: 수량을 7개로 견적 B2 칸');

  // 바꾸고 나면 비운다
  await button(page, '1곳 바꾸기').click();
  await expect(cell(page, '견적', 'B4')).toHaveText('10,500');
  await cell(page, '견적', 'B2').click();
  await expect(button(page, '이 칸을 AI 부탁에 넣기')).toBeHidden();
  await button(page, '취소').click();
  await askButton(page).click();
  await expect(box(page)).toHaveValue('');
});

test('수식 안에 적힌 부가세율을 바꾸고, 되돌리면 돌아온다', async ({ page }) => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('견적').addRows([
    ['볼트', 320000], ['너트', 50000],
    ['부가세 포함', { formula: 'ROUND((B1+B2)*1.1,0)', result: 407000 }],
  ]);
  const phone = await fakeAi(page, [answer({ B2: '100000', B3: '=ROUND((B1+B2)*1.12,0)' })]);
  await openAsk(page, 'tmp.xlsx', new Uint8Array(await wb.xlsx.writeBuffer()));
  await ask(page, '너트 2배로 바꾸고 부가세율 1.2배로 바꿔 줘');
  await expect(changes(page)).toHaveCount(2);
  expect(phone.sent[0]).toContain('B3=407000 {=ROUND((B1+B2)*1.1,0)}');
  await expect(changes(page).nth(1)).toContainText('부가세 포함');
  await expect(changes(page).nth(1)).toContainText('=ROUND((B1+B2)*1.12,0)');
  await button(page, '2곳 바꾸기').click();
  await expect(cell(page, '견적', 'B3')).toHaveText('470400'); // 420,000 x 1.12
  await cell(page, '견적', 'B3').click();
  await expect(page.getByLabel('수식', { exact: true })).toHaveText('=ROUND((B1+B2)*1.12,0)');
  await expect(page.getByText('세율처럼 수식 안에 적힌 숫자는')).toBeVisible();
  await button(page, '확인').click();
  await button(page, '되돌리기').click();
  await expect(cell(page, '견적', 'B3')).toHaveText('407000');
});

test('바뀔 곳이 틀리면 바꾸지 않고 다시 말할 수 있다', async ({ page }) => {
  await fakeAi(page, [answer({ '1!B2': '7' })]);
  await openAsk(page);
  await ask(page, '수량 7개로');
  await button(page, '다시 말하기').click();
  await expect(box(page)).toHaveValue('수량 7개로');
  await button(page, '닫기').click();
  await expect(cell(page, '견적', 'B2')).toHaveText('3');
  await expect(button(page, '되돌리기')).toBeDisabled();
});

test('수식 칸을 바꾸려는 답은 맞는 칸이 섞여 있어도 쓰지 않는다', async ({ page }) => {
  await fakeAi(page, [answer({ '1!B2': '7', '1!B4': '100' })]);
  await openAsk(page);
  await ask(page, '금액 100원으로');
  await expect(page.getByText('수식이 든 칸이라 고칠 수 없어요')).toBeVisible();
  await expect(cell(page, '견적', 'B2')).toHaveText('3');
});

test('키가 끝났으면 새 키를 넣게 하고, 키를 넣는 것만으로는 다시 보내지 않는다', async ({ page }) => {
  const phone = await fakeAi(page, [WRONG_KEY, answer({ '1!B2': '7' })]);
  await openAsk(page);
  await ask(page, '수량 7개로');
  await expect(page.getByText('OpenAI가 모르는 키예요')).toBeVisible();
  await button(page, 'AI 설정 열기').click();
  await keyField(page).fill(`${KEY}2`);
  await button(page, '키 넣기').click();
  await button(page, '확인').click();
  await expect(keyField(page)).toBeHidden();
  expect(phone.key).toBe(`${KEY}2`);
  expect(phone.sent).toHaveLength(1);
  await expect(box(page)).toHaveValue('수량 7개로');
  await button(page, '보내기').click();
  await expect(changes(page)).toHaveCount(1);
});

test('기다리다 그만두면 늦게 온 답을 쓰지 않는다', async ({ page }) => {
  let release = () => {};
  const wait = new Promise<void>((resolve) => (release = resolve));
  await fakeAi(page, [answer({ '1!B2': '7' })], { wait });
  await openAsk(page);
  await ask(page, '수량 7개로');
  await expect(page.getByText('바꿀 곳을 찾고 있어요…')).toBeVisible();
  const late = page.waitForResponse('**/__native/ai/ask');
  await button(page, '그만두기').click();
  release();
  await late;
  await expect(box(page)).toHaveValue('수량 7개로');
  await expect(page.getByRole('list', { name: '바뀔 곳' })).toHaveCount(0);
});

for (const [name, id] of [['docx-form.docx', '0'], ['hwp-form.hwp', '0']] as const) {
  test(`글 문서도 AI 로 고친다: ${name}`, async ({ page }) => {
    await fakeAi(page, [answer({ [id]: '자재 신청서' })]);
    await openAsk(page, name, testdata(name));
    await ask(page, '제목을 자재 신청서로');
    await expect(changes(page)).toContainText('자재 신청서');
    await button(page, '1곳 바꾸기').click();
    await expect(page.getByText('고친 곳 1개')).toBeVisible();
  });
}

test('틀린 키는 넣지 않고 알려 주며, 들어 있던 키는 그대로 둔다', async ({ page }) => {
  const phone = await fakeAi(page, []);
  phone.check = WRONG_KEY;
  await button(page, 'AI 설정').click();
  const key = keyField(page);
  await key.fill(`${KEY}wrong`);
  await button(page, '키 넣기').click();
  await expect(page.getByText('들어 있던 키는 그대로 있어요')).toBeVisible();
  expect(phone.key).toBe(KEY);
  await expect(key).toHaveValue(`${KEY}wrong`);

  // 넣은 글자를 눈으로 보고 고친다
  await expect(key).toHaveAttribute('type', 'password');
  await button(page, '키 보기').click();
  await expect(key).not.toHaveAttribute('type', 'password');
  phone.check = RIGHT_KEY;
  await key.fill(`${KEY}\nright`);
  await button(page, '키 넣기').click();
  await expect(page.getByText('맞는 OpenAI 키예요')).toBeVisible();
  expect(phone.key).toBe(`${KEY}right`);
  await button(page, '확인').click();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('Claude 키는 OpenAI 키로 다루지 않는다', async ({ page }) => {
  const phone = await fakeAi(page, []);
  phone.check = WRONG_CLAUDE_KEY;
  await button(page, 'AI 설정').click();
  await expect(page.getByText('OpenAI 키가 들어 있어요')).toBeVisible();
  await keyField(page).fill(CLAUDE_KEY);
  await button(page, '키 넣기').click();
  await expect(page.getByText('Claude가 모르는 키예요')).toBeVisible();
  expect(phone.key).toBe(KEY);
});

for (const [name, key, check, why] of [
  ['연결 안 됨', KEY, null, '인터넷이 되는지'],
  ['권한 없는 키', KEY, NO_SCOPE, '권한이 없어요'],
  ['붐빔', KEY, refusal(429, 'Rate limit reached', 'rate_limit_exceeded'), '부탁이 많아요'],
  ['서버 멈춤', KEY, { status: 503, body: '' }, '잠시 멈췄어요'],
  ['돈도 카드도 없는 Upstage', UPSTAGE_KEY, refusal(403, 'API key is not allowed', 'api_key_is_not_allowed'), 'Upstage에서 충전하거나 카드를 등록해'],
] as const) {
  test(`키가 틀렸다는 답이 아니면 넣되, 까닭을 알린다: ${name}`, async ({ page }) => {
    const phone = await fakeAi(page, [], { ready: false });
    phone.check = check;
    await button(page, 'AI 설정').click();
    await keyField(page).fill(key);
    await button(page, '키 넣기').click();
    await expect(page.getByText('키를 넣어 두었지만 확인하지 못했어요')).toContainText(why);
    expect(phone.key).toBe(key);
    // 확인하지 못했어도 어느 회사 키인지는 알아서, 그 회사의 동의를 받는다
    await button(page, '확인').click();
    await expect(page.getByText(key === KEY ? '미국 회사 OpenAI로 보내요' : '한국 회사 Upstage로 보내요')).toBeVisible();
  });
}

test('부탁하는 창에서 언제든 들어 있는 키를 확인할 수 있다', async ({ page }) => {
  const phone = await fakeAi(page, []);
  await openAsk(page);
  await box(page).fill('수량 7개로');
  await button(page, 'AI 설정 열기').click();
  await button(page, '들어 있는 키 확인하기').click();
  await expect(page.getByText('들어 있는 키는 맞는 키예요')).toBeVisible();
  phone.check = WRONG_KEY;
  await button(page, '들어 있는 키 확인하기').click();
  await expect(page.getByText('들어 있는 키는 쓸 수 없어요. OpenAI가 모르는 키예요')).toBeVisible();
  phone.check = null;
  await button(page, '들어 있는 키 확인하기').click();
  await expect(page.getByText('들어 있는 키를 확인하지 못했어요. AI에 연결하지 못했어요')).toBeVisible();
  // 들어 있는 키는 화면이 모른다. 안드로이드에 키 없이 부탁한다
  expect(phone.checked).toEqual([undefined, undefined, undefined]);
  await button(page, '닫기').last().click();
  await expect(box(page)).toHaveValue('수량 7개로');
  expect(phone.sent).toEqual([]);
});

test('복사한 키는 단추 한 번으로 확인하고 넣는다', async ({ page }) => {
  const phone = await fakeAi(page, [], { ready: false });
  await button(page, 'AI 설정').click();
  const key = keyField(page);
  await button(page, '복사한 키 붙여넣기').click();
  await expect(page.getByText('복사한 글이 AI 키가 아니에요')).toBeVisible();
  await expect(key).toHaveValue('');
  expect(phone.checked).toEqual([]);

  phone.copied = KEY;
  phone.check = WRONG_KEY;
  await button(page, '복사한 키 붙여넣기').click();
  await expect(page.getByText('적은 키를 넣지 않았어요')).toBeVisible();
  expect(phone.key).toBe('');

  phone.check = RIGHT_KEY;
  await button(page, '복사한 키 붙여넣기').click();
  await expect(page.getByText('맞는 OpenAI 키예요. 넣어 두었어요')).toBeVisible();
  expect(phone.key).toBe(KEY);
});

test('AI 설정은 첫 화면 맨 위에 있고, 보이게 한 긴 키는 잘리지 않는다', async ({ page }) => {
  await fakeAi(page, []);
  await expect(button(page, 'AI 설정')).toBeInViewport({ ratio: 1 });
  const [settings, open] = await Promise.all([button(page, 'AI 설정').boundingBox(), button(page, '파일 열기').boundingBox()]);
  expect(settings!.y + settings!.height).toBeLessThanOrEqual(open!.y);
  await button(page, 'AI 설정').click();
  const key = keyField(page);
  await button(page, '키 보기').click();
  await key.fill(`sk-${'x'.repeat(161)}`);
  expect(await key.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
});

test('확인하는 동안 닫으면 키를 넣지 않는다', async ({ page }) => {
  const phone = await fakeAi(page, []);
  let release = () => {};
  const wait = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/__native/ai/checkKey', async (route) => {
    await wait;
    await route.fulfill({ json: { company: 'openai', ...RIGHT_KEY } });
  });
  await button(page, 'AI 설정').click();
  await keyField(page).fill(`${KEY}2`);
  await button(page, '키 넣기').click();
  await expect(page.getByText('맞는 키인지 확인하고 있어요')).toBeVisible();
  const late = page.waitForResponse('**/__native/ai/checkKey');
  await button(page, '닫기').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  release();
  await late;
  await button(page, 'AI 설정').click();
  await expect(keyField(page)).toHaveValue('');
  expect(phone.key).toBe(KEY);
});

test('첫 화면에서 키를 지우고, 개인정보 안내를 읽을 수 있다', async ({ page }) => {
  const phone = await fakeAi(page, []);
  await button(page, 'AI 설정').click();
  await button(page, '들어 있는 키 지우기').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(phone.key).toBe('');
  await button(page, '개인정보 안내').click();
  await expect(page.getByRole('dialog').getByText('받는 곳은 넣은 키의 회사입니다.')).toBeVisible();
});
