// 에뮬레이터에 깔린 앱에 가짜 HTML 을 다른 앱이 여는 것처럼 넣고, 바깥으로 나간 통신과 화면을 본다.
// 사용: node tools/check-html.ts <adb 시리얼>   (adb 가 PATH 에 없으면 ADB 환경 변수로 경로를 준다)
// root 되는 에뮬레이터에서만 돌린다. Chrome 과 인터넷이 있어야 하고, 앱의 최근 문서에 tmp-check- 문서가 남는다.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import {
  EUC_KR_TEXT, HOMETAX, HTML_PASSWORD, LAST_CELL, STAYED,
  makeEucKrHtml, makeHometaxHtml, makeLeakHtml, makeNavigationHtml, makePlainHtml, makeSecureHtml, makeSecurePopupHtml, makeStorageHtml,
} from './make-test-html.ts';

const APP = 'io.github.readable_ko.docviewer';
const CHROME = 'com.android.chrome';
const CHROME_FLAGS = '/data/local/tmp/chrome-command-line';
const CAPTURE = '/data/local/tmp/check-html.pcap';
const FOLDER = '/sdcard/Download';
const PREFIX = 'tmp-check-';
const BLOCKED = '안전을 위해 막았어요';
const CAUTION = '진짜인지는 앱이 확인하지 못해요';

const serial = process.argv[2] ?? '';
const run = (...args: string[]) => execFileSync(process.env.ADB ?? 'adb', ['-s', serial, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const shell = (command: string) => run('shell', command).trim();

type Node = { text: string; type: string; left: number; top: number; right: number; bottom: number };

// 화면의 글과 자리. 웹 화면의 글은 두 번째로 읽을 때부터 나오고 가끔은 읽지 못한다. 그래서 늘 waitFor 로 되풀이해 읽는다
function readScreen(): Node[] {
  const xml = shell('uiautomator dump /data/local/tmp/ui.xml >/dev/null 2>&1; cat /data/local/tmp/ui.xml 2>/dev/null; rm -f /data/local/tmp/ui.xml');
  return [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => {
    const value = (name: string) => new RegExp(` ${name}="([^"]*)"`).exec(node)?.[1] ?? '';
    const [left, top, right, bottom] = (value('bounds').match(/-?\d+/g) ?? []).map(Number);
    return { text: value('text'), type: value('class'), left, top, right, bottom };
  });
}

const find = (screen: Node[], text: string) => screen.find((n) => n.text.includes(text) && n.right > n.left && n.bottom > n.top);

async function waitFor(what: string, ready: (screen: Node[]) => boolean): Promise<Node[]> {
  const end = Date.now() + 12_000;
  for (;;) {
    const screen = readScreen();
    if (ready(screen)) return screen;
    if (Date.now() > end) throw new Error(`화면에 나오지 않음: ${what}`);
  }
}
const waitText = (text: string) => waitFor(text, (screen) => !!find(screen, text));

function tap(node: Node | undefined): void {
  if (!node) throw new Error('누를 것이 없음');
  shell(`input tap ${Math.round((node.left + node.right) / 2)} ${Math.round((node.top + node.bottom) / 2)}`);
}

const results: { name: string; ok: boolean; seen: string }[] = [];
async function check(name: string, look: () => Promise<[ok: boolean, seen: string]>): Promise<void> {
  const [ok, seen] = await look().catch((e: unknown): [boolean, string] => [false, e instanceof Error ? e.message : String(e)]);
  results.push({ name, ok, seen });
  console.log(`${ok ? '됨    ' : '안 됨 '} ${name}: ${seen}`);
}

const ids = new Map<string, string>();

function install(files: Record<string, Uint8Array>): void {
  const local = mkdtempSync(join(tmpdir(), 'check-html-'));
  const paths = Object.entries(files).map(([name, bytes]) => {
    const path = join(local, PREFIX + name);
    writeFileSync(path, bytes);
    return path;
  });
  run('push', ...paths, FOLDER);
  rmSync(local, { recursive: true });
  shell('content call --uri content://media --method scan_volume --arg external_primary');
  const rows = shell(`content query --uri content://media/external/file --projection _id:_display_name --where "_display_name like '${PREFIX}%'"`);
  for (const [, id, name] of rows.matchAll(/_id=(\d+), _display_name=(\S+)/g)) ids.set(name.slice(PREFIX.length), id);
}

// 받는 앱을 -p 로만 정해서 매니페스트의 intent-filter 도 함께 본다. root 는 content 주소의 권한을 넘길 수 없어 shell 로 부른다
function view(name: string, target = APP, mime = 'text/html'): void {
  const id = ids.get(name);
  if (!id) throw new Error(`기기에 없는 파일: ${name}`);
  shell(`su shell am start -a android.intent.action.VIEW -d content://media/external/file/${id} -t ${mime} --grant-read-uri-permission -p ${target}`);
}

// 앱에서 열고 글이 나올 때까지 기다린다. 앞 문서의 창을 보지 않게 제목줄의 이름도 함께 본다
function open(name: string, text: string, mime?: string): Promise<Node[]> {
  view(name, APP, mime);
  return waitFor(`${name} 의 ${text}`, (screen) => !!find(screen, PREFIX + name) && !!find(screen, text));
}

// 통신 기록에 나온 시험 주소의 이름(t-...). DNS 에서는 점 자리에 길이가, TLS 와 HTTP 에서는 점이 적힌다
const leaked = (capture: string, nonce: string) => [...new Set([...capture.matchAll(new RegExp(`(t-[a-z]+)[^a-z]${nonce}`, 'g'))].map((m) => m[1]))];
// 이 기기가 찾아간 주소인지 본다. 서버가 보낸 인증서에도 이웃 주소가 적혀 있어서 DNS 질문과 TLS 인사말(SNI)의 모양으로만 찾는다
const sized = (text: string) => String.fromCharCode(text.length) + text;
const visited = (capture: string, host: string) => capture.includes(host.split('.').map(sized).join('')) || capture.includes(`\0${sized(host)}`);

async function main(): Promise<void> {
  if (!/^emulator-\d+$/.test(serial)) throw new Error('사용: node tools/check-html.ts emulator-5580');
  if (shell('id -u') !== '0') {
    run('root');
    run('wait-for-device');
    if (shell('id -u') !== '0') throw new Error('root 되는 에뮬레이터가 아님. Google Play 가 없는 이미지를 쓴다');
  }
  for (const name of [APP, CHROME]) if (!shell(`pm list packages ${name}`)) throw new Error(`${name} 이 깔려 있지 않음`);

  // 기기가 DNS 를 기억하므로 주소를 실행마다, 앱과 대조군마다 다르게 한다
  const nonce = Date.now().toString(36);
  const [appHost, chromeHost] = [`app${nonce}.leak.example`, `raw${nonce}.leak.example`];
  const attempts = new Set(new TextDecoder().decode(makeLeakHtml(appHost)).match(/\bt-[a-z]+/g)).size;
  install({
    // 한 번 여는 데 6~8초가 걸려서 함께 볼 수 있는 것은 이어 붙인다
    'bad.html': Buffer.concat([makeNavigationHtml(appHost), makeLeakHtml(appHost)]),
    'raw.html': makeLeakHtml(chromeHost),
    'hometax.html': Buffer.concat([makeHometaxHtml(), makeStorageHtml()]),
    'storage.html': Buffer.concat([makeStorageHtml(), makePlainHtml()]),
    'wrong.html': makeSecureHtml(),
    'secure.html': makeSecureHtml(),
    'popup.html': makeSecurePopupHtml(),
    'erp.xls': makeEucKrHtml(),
  });

  shell(`am force-stop ${APP}; am force-stop ${CHROME}`);
  shell(`echo "chrome --disable-fre --no-first-run" > ${CHROME_FLAGS}; chmod 644 ${CHROME_FLAGS}`);
  shell(`rm -f ${CAPTURE}; nohup tcpdump -i any -U -s 0 -w ${CAPTURE} >/dev/null 2>&1 & echo $! > ${CAPTURE}.pid`);
  await wait(800);

  try {
    view('raw.html', CHROME);
    await wait(4000);
    const lastCell = (screen: Node[]) => {
      const cell = find(screen, LAST_CELL);
      const width = Math.max(...screen.map((n) => n.right));
      return cell ? ([cell.right <= width && cell.right - cell.left > width / 10, `마지막 칸 ${cell.left}~${cell.right}, 화면 폭 ${width}`] as [boolean, string]) : ([false, '마지막 칸이 화면 밖'] as [boolean, string]);
    };
    await check('나쁜 파일은 막혔다고 알리고, 화면을 바깥으로 옮기지 못한다', async () => {
      const screen = await open('bad.html', STAYED);
      // 막힌 주소를 띄우려던 빈 새 창이 문서를 가리면 안 된다
      const windows = screen.filter((n) => n.type === 'android.webkit.WebView' && !n.text).length;
      return [!!find(screen, BLOCKED) && !!find(screen, CAUTION) && windows === 1, `${find(screen, CAUTION) ? '주의 문구 보임' : '주의 문구 없음'}, ${find(screen, 'location ')?.text ?? ''}를 해 봄, ${find(screen, BLOCKED) ? '안내 보임' : '안내 없음'}, 창 ${windows}개`];
    });
    // 인쇄할 글도 문서가 준 것이라 바깥 주소가 그대로 들어 있다. 새는지는 끝에서 통신 기록으로 본다
    await check('나쁜 파일도 PDF 로 만들어진다', async () => {
      tap(find(readScreen(), 'PDF'));
      return [true, find(await waitText('쪽을 만들었어요'), '쪽을 만들었어요')?.text ?? ''];
    });
    await check('홈택스는 정확한 https 주소의 GET 만 받는다', async () => {
      const answers = (screen: Node[]) => screen.map((n) => n.text).filter((t) => / (받음|막힘)/.test(t));
      await open('hometax.html', '저장하고 다시 읽은 것'); // 뒤에 붙인 저장소 문서가 저장을 마칠 때까지
      const said = answers(await waitFor('여섯 가지 답', (screen) => answers(screen).length === 6));
      return [said.filter((t) => t.includes('받음')).join() === '정확한 주소 받음 object', said.join(', ')];
    });
    await check('앞 문서가 저장한 것이 다음 문서에 보이지 않는다', async () => {
      const said = find(await open('storage.html', '저장하고 다시 읽은 것'), '저장하고')?.text ?? '';
      return [said === '처음에 남아 있던 것 0가지, 저장하고 다시 읽은 것 5가지', said];
    });
    await check('처음부터 폭 654px 인 문서도 화면에 다 들어온다', async () => lastCell(await waitText(LAST_CELL)));
    await check('EUC-KR 로 적은 가짜 엑셀이 읽힌다', async () => {
      return [true, find(await open('erp.xls', EUC_KR_TEXT, 'application/vnd.ms-excel'), EUC_KR_TEXT)?.text ?? ''];
    });

    const unlock = async (file: string, password: string) => {
      view(file);
      const box = (screen: Node[]) => screen.find((n) => n.type === 'android.widget.EditText');
      tap(box(await waitFor(`${file} 의 비밀번호 칸`, (screen) => !!find(screen, PREFIX + file) && !!box(screen))));
      await wait(500);
      // 자판이 올라오면 단추가 옮겨 가서 Tab 과 Enter 로 누른다
      shell(`input text ${password}; input keyevent KEYCODE_TAB KEYCODE_ENTER`);
    };
    await check('틀린 비밀번호는 문서의 알림이 뜬다', async () => {
      await unlock('wrong.html', '9999');
      const screen = await waitText('비밀번호가 맞지 않습니다');
      return [!screen.some((n) => n.text.includes('doc.invalid')), '알림 보임'];
    });
    // 앞 문서의 알림이 떠 있는 채로 연다. 앞 문서가 다음 문서를 멈추게 하면 여기서 걸린다
    await check('맞는 비밀번호로 풀면 폭 654px 문서가 화면에 다 들어온다', async () => {
      await unlock('secure.html', HTML_PASSWORD);
      return lastCell(await waitText('풀린 가짜 세금계산서'));
    });
    await check('푼 문서만 A4 두 쪽 PDF 가 된다', async () => {
      tap(find(readScreen(), 'PDF'));
      const said = find(await waitText('쪽을 만들었어요'), '쪽을 만들었어요')?.text ?? '';
      return [said.includes('PDF 2쪽'), said];
    });
    await check('푼 문서를 새 창에 띄우는 문서도 폭이 맞는다', async () => {
      await unlock('popup.html', HTML_PASSWORD);
      return lastCell(await waitText('새 창의 가짜 문서'));
    });
  } finally {
    shell(`kill $(cat ${CAPTURE}.pid)`);
    const local = join(tmpdir(), `check-html-${nonce}.pcap`);
    run('pull', CAPTURE, local);
    const capture = readFileSync(local, 'latin1');
    rmSync(local);
    shell(`am force-stop ${CHROME}; am force-stop ${APP}; rm -f ${CAPTURE} ${CAPTURE}.pid ${CHROME_FLAGS} ${FOLDER}/${PREFIX}*; content call --uri content://media --method scan_volume --arg external_primary`);

    const raw = leaked(capture, `raw${nonce}`);
    const app = leaked(capture, `app${nonce}`);
    await check('대조군: 보호 없는 Chrome 에서는 같은 파일이 샌다', async () => [raw.length > 0, `${attempts}가지 가운데 ${raw.length}가지`]);
    await check('이 앱에서는 아무것도 새지 않는다', async () => [app.length === 0 && !capture.includes(`app${nonce}`), app.length ? app.join(' ') : `${attempts}가지 가운데 0가지`]);
    await check('홈택스로 나간 통신은 허락한 주소뿐이다', async () => {
      const [allowed, sibling] = [visited(capture, HOMETAX), visited(capture, 'www.hometax.go.kr')];
      return [allowed && !sibling, `${HOMETAX} ${allowed ? '있음' : '없음'}, www.hometax.go.kr ${sibling ? '있음' : '없음'}`];
    });
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log(`${results.length}가지 가운데 ${results.length - failed}가지 됨`);
  if (failed) process.exitCode = 1;
}

const started = Date.now();
await main();
console.log(`${Math.round((Date.now() - started) / 1000)}초`);
