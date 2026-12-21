import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

type SampleConfig = { dir: string; files: string[] };

// 개발 서버 전용. samples.local.json 에 적힌 파일만 번호로 내보낸다.
// 경로를 요청으로 받지 않으므로 목록 밖의 파일은 열 수 없다.
function localSamples(): Plugin {
  const configPath = new URL('./samples.local.json', import.meta.url);
  return {
    name: 'local-samples',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__samples', (req, res) => {
        if (!existsSync(configPath)) {
          res.statusCode = 404;
          res.end('samples.local.json 없음');
          return;
        }
        const config = JSON.parse(readFileSync(configPath, 'utf8')) as SampleConfig;
        const url = req.url ?? '/';
        if (url === '/' || url === '/list') {
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(config.files));
          return;
        }
        const match = /^\/file\/(\d+)$/.exec(url);
        const name = match ? config.files[Number(match[1])] : undefined;
        if (!name) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader('content-type', 'application/octet-stream');
        res.setHeader('cache-control', 'no-store');
        res.end(readFileSync(join(config.dir, name)));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localSamples()],
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
  server: { port: 5178, strictPort: true },
  // 늦게 불러오는 변환기도 미리 묶어 둔다. 안 그러면 처음 쓸 때 개발 서버가 다시 묶으며 불러오기가 실패한다.
  optimizeDeps: { include: ['emf-converter', 'fast-formula-parser'] },
});
