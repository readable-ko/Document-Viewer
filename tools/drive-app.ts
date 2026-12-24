// 앱 화면을 명령으로 눌러 보고 단계마다 캡처를 남긴다. 쓰는 법은 .claude/skills/verify-doc-viewer/SKILL.md 에 있다.
//   node tools/drive-app.ts serve              앱에 넣는 것과 같은 빌드를 만들어 띄운다. 끌 때까지 켜져 있다
//   node tools/drive-app.ts doctor             눌러 봐도 되는 상태인지 본다. 아무것도 바꾸지 않는다
//   node tools/drive-app.ts run <이름> <단계>...  새 브라우저에서 단계를 차례로 한다
//   node tools/drive-app.ts stop               serve 로 띄운 것을 끈다. 캡처는 남는다
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { chromium, expect, type Page } from '@playwright/test';
import { build, preview } from 'vite';

const PORT = 4180; // 화면 테스트(4179)와 함께 떠 있어도 된다
const URL_ROOT = `http://localhost:${PORT}`;
const DIST = '.screen/verify-dist';
const EVIDENCE = '.screen/evidence';
const ROOT = resolve(import.meta.dirname, '..');

type Status = { root: string; pid: number; builtAt: number };

async function serve(): Promise<void> {
  const builtAt = Date.now();
  execFileSync(process.execPath, ['tools/copy-vendor.mjs'], { stdio: 'inherit' });
  await build({ build: { outDir: DIST, emptyOutDir: true }, logLevel: 'warn' });
  const status: Status = { root: ROOT, pid: process.pid, builtAt };
  await preview({
    build: { outDir: DIST },
    preview: { port: PORT, strictPort: true },
    plugins: [{
      name: 'drive-app',
      configurePreviewServer(server) {
        server.middlewares.use('/__drive', (req, res) => {
          res.end(JSON.stringify(status));
          // POST 는 다른 사이트의 화면에서도 보낼 수 있어서 헤더를 하나 더 본다
          if (req.method === 'POST' && req.headers['x-drive'] === 'stop') setTimeout(() => process.exit(0), 100);
        });
      },
    }],
  });
  console.log(`준비됨 ${URL_ROOT}`);
}

async function readStatus(init?: RequestInit): Promise<Status | null> {
  try {
    return (await (await fetch(`${URL_ROOT}/__drive`, init)).json()) as Status;
  } catch {
    return null;
  }
}

// 빌드에 들어가는 파일 가운데 가장 늦게 바뀐 때
function lastChange(): number {
  const files = ['src', 'public'].flatMap((dir) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && !f.name.includes('.test.') && !f.parentPath.includes('vendor'))
      .map((f) => join(f.parentPath, f.name)));
  return Math.max(...[...files, 'index.html', 'vite.config.ts', 'package-lock.json'].map((f) => statSync(f).mtimeMs));
}

async function doctor(): Promise<boolean> {
  const status = await readStatus();
  const checks: [string, boolean][] = [
    [`${URL_ROOT} 에 serve 로 띄운 앱이 있다`, status !== null],
    ['이 폴더에서 띄운 것이다', status?.root === ROOT],
    ['띄운 뒤에 코드가 바뀌지 않았다', status !== null && lastChange() < status.builtAt],
  ];
  for (const [what, ok] of checks) console.log(`${ok ? '예    ' : '아니오'} ${what}`);
  return checks.every(([, ok]) => ok);
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

// 고치는 창과 그 안의 입력칸은 이름이 같다
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator('input, textarea'));

function cell(page: Page, at: string) {
  const cut = at.lastIndexOf('!');
  return page.locator(`[data-sheet="${at.slice(0, cut)}"] td[data-cell="${at.slice(cut + 1)}"]`);
}

function pair(value: string): [string, string] {
  const cut = value.indexOf('=');
  if (cut < 0) throw new Error(`"이름=값" 으로 적어 주세요: ${value}`);
  return [value.slice(0, cut), value.slice(cut + 1)];
}

const rendered = (page: Page) => expect(page.locator('.doc-scroller')).toHaveAttribute('data-status', 'done', { timeout: 30_000 });

// 한글은 글자를 그림(SVG)으로 그려서 쪽 안의 좌표로 누른다
async function tapHwp(page: Page, value: string): Promise<void> {
  const [x, y] = value.split(',').map(Number);
  const svg = page.locator('.doc-page > svg').first();
  const position = await svg.evaluate((el, at) => {
    const view = (el as SVGSVGElement).viewBox.baseVal;
    const box = el.getBoundingClientRect();
    return { x: ((at.x - view.x) / view.width) * box.width, y: ((at.y - view.y) / view.height) * box.height };
  }, { x, y });
  await svg.click({ position });
}

const STEPS: Record<string, (page: Page, value: string, out: string) => Promise<void>> = {
  // 첫 화면에서 파일을 고른다. 열 수 없는 파일도 있어서 다 그려졌는지는 보지 않는다
  pick: async (page, path) => {
    const chooser = page.waitForEvent('filechooser');
    await button(page, '파일 열기').click();
    await (await chooser).setFiles({ name: basename(path), mimeType: 'application/octet-stream', buffer: readFileSync(path) });
  },
  open: async (page, path, out) => {
    await STEPS.pick(page, path, out);
    await rendered(page);
  },
  recent: async (page, name) => {
    await page.getByRole('listitem').filter({ hasText: name }).getByRole('button').first().click();
    await rendered(page);
  },
  tap: async (page, name) => button(page, name).click(),
  cell: async (page, at) => cell(page, at).click(),
  text: async (page, text) => page.locator('.doc-content').getByText(text, { exact: true }).first().click(),
  hwp: tapHwp,
  fill: async (page, value) => {
    const [label, text] = pair(value);
    await field(page, label).fill(text);
  },
  'scroll-to': async (page, text) => page.locator('.doc-content').getByText(text).first().scrollIntoViewIfNeeded(),
  see: async (page, text) => expect(page.getByText(text).first()).toBeInViewport(),
  gone: async (page, text) => expect(page.getByText(text)).toHaveCount(0),
  'see-cell': async (page, value) => {
    const [at, text] = pair(value);
    await expect(cell(page, at)).toHaveText(text);
  },
  'see-field': async (page, value) => {
    const [label, text] = pair(value);
    await expect(field(page, label)).toHaveValue(text);
  },
  // 브라우저에는 안드로이드 공유 창이 없어서 앱이 파일로 내려받는다
  send: async (page, name, out) => {
    const download = page.waitForEvent('download');
    await button(page, '저장해서 보내기').click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(name);
    await file.saveAs(join(out, name));
  },
  restart: async (page) => void (await page.goto('/')),
};

async function run(name: string, steps: string[]): Promise<boolean> {
  if (!/^[\w가-힣-]+$/.test(name)) throw new Error('이름은 글자, 숫자, - 로만 적어 주세요');
  if (!(await doctor())) return false;
  const out = join(EVIDENCE, name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const log: string[] = [];
  const say = (line: string) => {
    console.log(line);
    log.push(line);
  };

  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({
      baseURL: URL_ROOT, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul',
    });
    page.setDefaultTimeout(10_000);
    const wrong: string[] = [];
    page.on('pageerror', (e) => wrong.push(`화면 오류: ${e.message}`));
    page.on('request', (r) => {
      if (/^(https?|wss?):/.test(r.url()) && !r.url().startsWith(`${URL_ROOT}/`)) wrong.push(`바깥 주소 요청: ${r.url()}`);
    });
    await page.goto('/');

    let ok = true;
    for (const [i, step] of steps.entries()) {
      const [verb] = step.split(' ', 1);
      try {
        const act = STEPS[verb];
        if (!act) throw new Error(`없는 단계예요. 쓸 수 있는 것: ${Object.keys(STEPS).join(', ')}`);
        await act(page, step.slice(verb.length + 1), out);
        say(`됨   ${i + 1}. ${step}`);
      } catch (e) {
        ok = false;
        say(`안 됨 ${i + 1}. ${step}\n${e instanceof Error ? e.message : String(e)}`);
      }
      // 창이 열리는 움직임은 끝난 모습으로 찍는다
      await page.screenshot({ path: join(out, `${String(i + 1).padStart(2, '0')}.png`), animations: 'disabled' });
      if (!ok) break;
    }
    writeFileSync(join(out, 'screen.aria.txt'), await page.locator('body').ariaSnapshot());
    for (const line of wrong) say(line);
    say(ok && wrong.length === 0 ? '모두 됨' : '실패');
    return ok && wrong.length === 0;
  } finally {
    await browser.close();
    writeFileSync(join(out, 'log.txt'), `${log.join('\n')}\n`);
    console.log(`증거: ${out}`);
  }
}

process.chdir(ROOT);
const [command, name, ...steps] = process.argv.slice(2);
if (command === 'serve') await serve();
else if (command === 'doctor') process.exitCode = (await doctor()) ? 0 : 1;
else if (command === 'run' && name && steps.length > 0) process.exitCode = (await run(name, steps)) ? 0 : 1;
else if (command === 'stop') console.log((await readStatus({ method: 'POST', headers: { 'x-drive': 'stop' } })) ? '껐어요' : '떠 있지 않아요');
else {
  console.error('사용: node tools/drive-app.ts serve | doctor | run <이름> <단계>... | stop');
  process.exitCode = 1;
}
