// Play 스토어용 아이콘(512x512)과 대표 이미지(1024x500)를 만든다.
// 그림은 앱 아이콘 벡터(ic_launcher_foreground.xml)에서 읽어 앱과 늘 같다. PNG는 설치된 Chrome을 화면 없이 띄워 찍는다.
// Edge는 파일을 쓰기 전에 먼저 종료해서 쓰지 않는다.
// 사용: node tools/make-store-assets.mjs   (Chrome이 다른 곳에 있으면 CHROME 환경 변수로 경로를 준다)
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'store');
const NAVY = '#1E3A8A'; // res/values 의 아이콘 바탕색과 같다

const vector = readFileSync(join(root, 'android/app/src/main/res/drawable/ic_launcher_foreground.xml'), 'utf8');
const paths = [...vector.matchAll(/fillColor="(#\w+)" android:pathData="([^"]+)"/g)]
  .map(([, fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('');
if (!paths) throw new Error('아이콘 벡터에서 그림을 찾지 못함');

// 적응형 아이콘은 108 캔버스 가운데 72만 보인다. 모서리는 스토어가 둥글게 자르므로 꽉 채운다
const iconSvg = (size) => `<svg width="${size}" height="${size}" viewBox="18 18 72 72">${paths}</svg>`;
const font = (weight) => ['korean', 'latin'].map((subset) => {
  const url = pathToFileURL(join(root, `node_modules/@fontsource/noto-sans-kr/files/noto-sans-kr-${subset}-${weight}-normal.woff2`));
  return `@font-face{font-family:Store;font-weight:${weight};src:url("${url}")}`;
}).join('');

// 아이콘은 32비트(투명도 있음), 대표 이미지는 24비트여야 한다. Chrome은 투명한 점이 있을 때만 32비트로 저장하므로
// 아이콘은 모서리를 2px만 둥글린다. 스토어가 더 크게 둥글리기 때문에 보이지 않는다
const page = (body, radius = 0) => `<!doctype html><meta charset="utf-8"><style>${font(400)}${font(700)}
*{margin:0;box-sizing:border-box}body{color:#fff;font-family:Store;overflow:hidden}svg{display:block}</style><div style="background:${NAVY};border-radius:${radius}px">${body}</div>`;

const ASSETS = [
  { file: 'icon-512.png', width: 512, height: 512, html: page(iconSvg(512), 2), colorType: 6 },
  {
    file: 'feature-1024x500.png', width: 1024, height: 500, colorType: 2,
    html: page(`<div style="height:500px;display:flex;align-items:center;gap:28px;padding:0 64px">${iconSvg(340)}
      <div><div style="font-size:60px;font-weight:700;line-height:1.25">영광의<br>모든 문서 보기</div>
      <div style="font-size:28px;margin-top:22px;opacity:.9">한글, 워드, 엑셀, PPT, PDF를 한 앱에서</div></div></div>`),
  },
];

mkdirSync(out, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), 'store-'));
try {
  for (const { file, width, height, html, colorType } of ASSETS) {
    const source = join(temp, `${file}.html`);
    writeFileSync(source, html);
    execFileSync(CHROME, [
      '--headless=new', '--disable-gpu', '--default-background-color=00000000', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files',
      '--virtual-time-budget=3000', `--user-data-dir=${join(temp, 'profile')}`, `--window-size=${width},${height}`,
      `--screenshot=${join(out, file)}`, pathToFileURL(source).href,
    ], { stdio: 'ignore', timeout: 30000 });
    const png = readFileSync(join(out, file));
    const size = `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
    if (size !== `${width}x${height}`) throw new Error(`${file} 크기가 ${size}`);
    // PNG 색 형식 2는 24비트 RGB, 6은 32비트 RGBA다
    if (png[25] !== colorType) throw new Error(`${file} 색 형식이 ${png[25]}`);
    console.log(`${file} ${size}, ${colorType === 6 ? 32 : 24}비트, ${Math.round(png.length / 1024)}KB`);
  }
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
