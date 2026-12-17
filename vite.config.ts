import { defineConfig } from 'vite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default defineConfig({
  base: './',
  // OneDrive 資料夾會擋下 Vite 的快取寫入，改放系統暫存
  cacheDir: join(tmpdir(), 'kou-xian-men-vite'),
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
