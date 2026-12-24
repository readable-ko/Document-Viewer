import { defineConfig } from '@playwright/test';

// 화면 테스트. 앱에 넣는 것과 같은 빌드를 띄우고 휴대폰 크기의 Chrome 으로 누른다.
// 앱에 들어가는 dist 와 섞이지 않게 .screen 폴더에 따로 빌드한다. 브라우저는 PC 에 깔린 Chrome 을 쓴다
const PORT = 4179;
const DIST = '.screen/dist';

export default defineConfig({
  testDir: 'tests/screen',
  outputDir: '.screen/results',
  // GitHub 에서는 실패한 까닭을 실행 화면에도 적는다
  reporter: [...(process.env.CI ? [['github'] as const] : []), ['list'], ['html', { outputFolder: '.screen/report', open: 'never' }]],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run vendor && npx vite build --outDir ${DIST} && npx vite preview --outDir ${DIST} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
