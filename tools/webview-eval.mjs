// 에뮬레이터나 기기에서 돌고 있는 앱 WebView에 JS 식을 보내 결과를 받는다(디버그 빌드 전용).
// 사용: node tools/webview-eval.mjs "<식>"   (adb가 PATH에 없으면 ADB 환경 변수로 경로를 준다)
import { execFileSync } from 'node:child_process';

const adb = process.env.ADB ?? 'adb';
const expr = process.argv[2] ?? 'document.title';
const PORT = 9333;

const sockets = execFileSync(adb, ['shell', 'cat', '/proc/net/unix'], { encoding: 'utf8' })
  .split('\n')
  .map((l) => /@(webview_devtools_remote_\d+)/.exec(l)?.[1])
  .filter(Boolean);
if (sockets.length === 0) throw new Error('WebView 디버그 소켓이 없음. 앱이 켜져 있는지 확인');
execFileSync(adb, ['forward', `tcp:${PORT}`, `localabstract:${sockets.at(-1)}`]);

const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
const page = pages.find((p) => p.type === 'page');
if (!page) throw new Error('페이지 없음');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
const msg = await new Promise((r) => ws.addEventListener('message', (e) => r(JSON.parse(e.data)), { once: true }));
ws.close();
const result = msg.result?.result;
console.log(result?.value ?? result?.description ?? JSON.stringify(msg));
