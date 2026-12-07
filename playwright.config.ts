import { defineConfig } from '@playwright/test';
import fs from 'fs';

// 3 個專案：
//   functional：離線、可在任何機器跑（含 dist-csp；dist 需先 npm run build）
//   perf：長媒體與效能／記憶體（需 --enable-precise-memory-info；單工、長逾時）
//   network：preview-panel.spec.ts（會下載真實模型，需要網路；沙盒無法執行）
const servers = [
  { command: 'npx serve -l 8080 .', url: 'http://localhost:8080/index.html', reuseExistingServer: true, timeout: 120_000 },
  { command: 'npx serve -l 8082 tests/baseline/v23_2', url: 'http://localhost:8082/index.html', reuseExistingServer: true, timeout: 120_000 },
];
if (fs.existsSync('dist/index.html')) {
  servers.push({ command: 'npx serve dist -l 8081', url: 'http://localhost:8081/index.html', reuseExistingServer: true, timeout: 120_000 });
}

export default defineConfig({
  workers: 1,
  // 環境型 flake（共享 CPU 沙箱下等狀態逾時）自動重跑一次：通過標記為 flaky 仍可見，
  // 確定性失敗重跑仍失敗照樣擋下。CI 用 2 次。
  retries: process.env.CI ? 2 : 1,
  webServer: servers,
  projects: [
    // 命名慣例：round<數字>- 前綴保留給 functional（通配全收，避免新 round 假綠燈）；
    // perf-／preview-panel 各有專案，不可被 glob 全收誤納。
    { name: 'functional', testMatch: /(dist-csp|round\d+-.*)\.spec\.ts/, timeout: 120_000 },
    { name: 'perf', testMatch: /perf-.*\.spec\.ts/, timeout: 900_000,
      use: { launchOptions: { args: ['--enable-precise-memory-info'] } } },
    { name: 'network', testMatch: /preview-panel\.spec\.ts/, timeout: 180_000 },
  ],
});
