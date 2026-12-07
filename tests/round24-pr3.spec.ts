// tests/round24-pr3.spec.ts — PR-3 辨識後整理（工作流 1+5／M7／M8+M9／M10+M11／M12+M13+M14）
//   P-01  M14 純函式：detectHallucinations——0.001 秒 8 字句不再印出「每秒 8000 字」
//   P-02  M12 純函式：progStageFromLabel 映射＋estimateRemaining 回傳樣本數 n
//   P-03  M1/M2/M3/M6 單檔流程：完成態細狀態列、左欄階段收合、完成摘要、動態底部留白
//   P-04  M7 Log 匯出：單檔下載檔名與內容、批次檔間分隔線、無 log 時按鈕 disabled
//   P-05  M5 焦點安全：切到 review 時焦點在操作列內會移往「重新辨識」
//   P-06  M8/M9 顏色：預覽改色即時反映、ASS 寫入 BGR、編輯器套用不洗掉顏色、VTT 提示補顏色
//   P-07  M10 Tier 0：燒入說明卡指令正確、ASS 下載內容正確
//   P-08  M11 Tier 1：6 秒影片實錄產出下載、閘門純函式（長片導向 Tier 0）
//   P-09  M12 UI：setProgress 同步三處 %、進度軌 ARIA、階段晶片、進度軌 9px
//   P-10  渲染：375/768/1024/1440＋1366@125% 無橫向捲動；完成後底部留白 ≥ 操作列高
//   P-11  對比度：PR-3 新增文字（階段提示、燒入卡、後處理誠實行、晶片）在深淺主題下 ≥4.5:1
import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { newCtx, openWithHook, installScriptedWorker, BASE_URL, type Seg } from './harness';
import { setToggles, downloadText } from './helpers';

function wav(sec: number): Buffer {
  const n = 16000 * sec, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), 44 + i * 2);
  return b;
}
// 沿用 round23 HSEGS（50 秒音檔，2 個視窗），會經幻覺偵測產生待確認標記
const HSEGS: Seg[] = [
  [{ text: '抗體的結構，抗體的功能', timestamp: [1, 4] }, { text: '今天講補體', timestamp: [4.5, 6] }, { text: '〔音樂〕', timestamp: [7, 8] },
   { text: '補體系統有三條路徑', timestamp: [9, 11] }, { text: '巨噬細胞巨噬細胞巨噬細胞吞噬作用', timestamp: [12, 12.6] }, { text: '然後我們看下一張', timestamp: [13.5, 15] },
   { text: '謝謝觀看', timestamp: [21, 22] }],
  [{ text: '好那我們繼續', timestamp: [10, 12] }, { text: '嗯', timestamp: [17, 17.5] }, { text: '最後一句', timestamp: [24, 26] }],
];
const OFF = ['tog_vad', 'tog_uvr', 'tog_diarization', 'tog_merge', 'tog_split', 'tog_mindur', 'tog_overlap', 'tog_hallucination'];

async function ctxWith(browser: Browser, width: number, height: number, deviceScaleFactor = 1) {
  return browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, deviceScaleFactor });
}
async function runFiles(page: Page, names: string[]) {
  await installScriptedWorker(page, { segments: HSEGS });
  await page.goto(BASE_URL);
  await page.locator('.model-btn[data-model="Xenova/whisper-base"]').click();
  await setToggles(page, [], OFF);
  await page.locator('#fileInput').setInputFiles(names.map((name) => ({ name, mimeType: 'audio/wav', buffer: wav(50) })));
  await page.locator('#startBtn').click();
  await expect(page.locator('.batch-item.done')).toHaveCount(names.length, { timeout: 60_000 });
}
async function openPreview(page: Page) {
  const id = await page.locator('.batch-item.done').first().getAttribute('data-id');
  // 必修 A1：單檔完成自動開預覽；批次維持手動點開
  if (await page.locator(`.item-preview-panel[data-id="${id}"]`).count() === 0) {
    await page.locator(`.batch-item-preview-btn[data-id="${id}"]`).click();
  }
  return page.locator(`.item-preview-panel[data-id="${id}"]`);
}

test.describe('PR-3 辨識後整理', () => {
  test('P-01 M14：0.001 秒 8 字句不再印出「每秒 8000 字」', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await newCtx(browser);
    const page = await openWithHook(ctx, ['detectHallucinations'], 'new');
    const out = await page.evaluate(() => {
      const dh = (window as any).__t.detectHallucinations;
      const texts = (subs: any[]) => dh(subs).flatMap((s: any) => (s._halluReasons || []).map((r: any) => r.text));
      return {
        // 8000 bug 原案：8 字、dur 被夾成 0.001 秒
        zeroDur: texts([{ text: '巨噬細胞吞噬作用', start: 12, end: 12.001 }]),
        // 真的很快的句子：30 字／1 秒
        fast: texts([{ text: '補體系統有三條路徑而且每一條路徑都很重要請大家記住', start: 0, end: 1 }]),
        // 正常速度：8 字／2 秒
        normal: texts([{ text: '巨噬細胞吞噬作用', start: 0, end: 2 }]),
      };
    });
    for (const [name, arr] of Object.entries(out)) {
      for (const t of arr as string[]) {
        expect(t, `${name} 不應含數字：${t}`).not.toMatch(/\d/);
        expect(t, `${name} 不應含「每秒」：${t}`).not.toContain('每秒');
      }
    }
    expect(out.zeroDur.join('')).not.toContain('8000');
    expect(out.fast.length).toBeGreaterThan(0); // 真的很快仍要被標記（文字去數字而已）
    expect(out.normal.length).toBe(0); // 正常速度不標記
    await ctx.close();
  });

  test('P-02 M12：progStageFromLabel 映射＋estimateRemaining 回傳樣本數', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await newCtx(browser);
    const page = await openWithHook(ctx, ['progStageFromLabel', 'estimateRemaining'], 'new');
    const r = await page.evaluate(() => {
      const t = (window as any).__t;
      return {
        stages: [
          t.progStageFromLabel('模型載入中…', 10),
          t.progStageFromLabel('人聲分離…', 52),
          t.progStageFromLabel('解碼中…', 55),
          t.progStageFromLabel('找出說話段落…', 58),
          t.progStageFromLabel('辨識中 · 已處理 10 秒／共 100 秒音訊 · 第 1／2 窗', 70),
          t.progStageFromLabel('說話者分割中…', 96),
          t.progStageFromLabel('完成！', 100),
        ],
        fallback: [t.progStageFromLabel('', 96), t.progStageFromLabel('', 60), t.progStageFromLabel('', 30)],
        est: t.estimateRemaining(
          [{ audioSec: 60, ms: 6000 }, { audioSec: 60, ms: 6000 }, { audioSec: 60, ms: 6000 }], 600),
      };
    });
    expect(r.stages).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(r.fallback).toEqual([5, 4, 0]);
    expect(r.est.n).toBe(3);
    expect(r.est.remainSec).toBeGreaterThan(0);
    await ctx.close();
  });

  test('P-03 M1/M2/M3/M6：完成態細狀態列、左欄階段收合、完成摘要、動態底部留白', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await runFiles(page, ['h.wav']);
    // M2：完成態——操作列收成細列，開始鍵隱藏、「重新辨識」出現
    await expect(page.locator('#actionBar')).toHaveClass(/is-done/);
    await expect(page.locator('#btnRerun')).toBeVisible();
    await expect(page.locator('#startBtn')).toBeHidden();
    await expect(page.locator('#actionBarDone')).toContainText('已完成');
    // M3：設定／模型／自測區收合，階段提示出現
    await expect(page.locator('.model-strip')).toBeHidden();
    await expect(page.locator('#postPanel')).toBeHidden();
    await expect(page.locator('.options-row')).toBeHidden();
    await expect(page.locator('#stageSettingsNote')).toBeVisible();
    // M6：完成摘要行（段數・總時長・剩餘待確認數），與右欄計數一致
    const label = await page.locator('#progLabel').innerText();
    expect(label).toMatch(/^✓ 完成・\d+ 段・\d{2}:\d{2}:\d{2}・剩 \d+ 處未確認(・用時.+)?$/); // PR-4 S3 用時尾綴
    const railCount = await page.locator('#railReviewCount').innerText();
    const m = railCount.match(/剩 (\d+) 處未確認/);
    expect(m).not.toBeNull();
    expect(label).toContain(`剩 ${m![1]} 處未確認`);
    // M5：階段切換播報
    await expect(page.locator('#railLive')).toContainText('辨識完成');
    // M1：動態底部留白——--actionbar-h 有值，且 body padding-bottom ≥ 操作列高度
    const pad = await page.evaluate(() => {
      const cs = getComputedStyle(document.body);
      const bar = document.getElementById('actionBar')!.getBoundingClientRect().height;
      const h = getComputedStyle(document.documentElement).getPropertyValue('--actionbar-h').trim();
      return { padding: parseFloat(cs.paddingBottom), bar, var: h };
    });
    expect(pad.var).toMatch(/^\d+px$/);
    expect(pad.padding).toBeGreaterThanOrEqual(pad.bar);
    // 進度軌 9px（M12）
    expect(await page.locator('.prog-track').evaluate((el) => getComputedStyle(el).height)).toBe('9px');
    // M3：點「展開設定」→設定區恢復、按鈕變「收合設定」；再點→恢復收合
    await page.locator('#btnStageSettingsToggle').click();
    await expect(page.locator('body')).toHaveClass(/stage-settings-open/);
    await expect(page.locator('#postPanel')).toBeVisible();
    await expect(page.locator('#btnStageSettingsToggle')).toHaveText('收合設定');
    await page.locator('#btnStageSettingsToggle').click();
    await expect(page.locator('#postPanel')).toBeHidden();
    // M2：點「重新辨識」→回準備階段、操作列恢復完整、開始鍵可按
    await page.locator('#btnRerun').click();
    await expect(page.locator('#actionBar')).not.toHaveClass(/is-done/);
    await expect(page.locator('#startBtn')).toBeVisible();
    await expect(page.locator('#startBtn')).toBeEnabled();
    await expect(page.locator('.model-strip')).toBeVisible();
    await expect(page.locator('#stageSettingsNote')).toBeHidden();
    await ctx.close();
  });

  test('P-04 M7：Log 匯出——檔名、內容、批次分隔線、無 log 時 disabled', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    // 尚未辨識：無 log，按鈕 disabled
    await page.goto(BASE_URL);
    await expect(page.locator('#btnExportLog')).toBeDisabled();
    await runFiles(page, ['a.wav', 'b.wav']);
    await expect(page.locator('#btnExportLog')).toBeEnabled();
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#btnExportLog').click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(/^whisper-log-\d{8}-\d{6}\.txt$/);
    const text = fs.readFileSync((await dl.path())!, 'utf8');
    expect(text).toContain('Whisper-srt-convertor-beta 處理紀錄');
    expect(text).toContain('瀏覽器：');
    expect(text).toContain('模型：');
    expect(text).toContain('a.wav');
    expect(text).toContain('b.wav');
    expect(text).toContain('── 檔案：'); // 批次檔間分隔線
    expect(text).toMatch(/── 共 \d+ 行，匯出於/);
    await ctx.close();
  });

  test('P-05 M5：切到 review 時焦點在操作列內會移往「重新辨識」', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await newCtx(browser);
    const page = await openWithHook(ctx, ['syncStage'], 'new');
    await page.evaluate(() => {
      const t = (window as any).__t;
      t.evalIn(`batchQueue.push({ id: 999, status: 'done', file: { name: 't.wav' }, chunks: [{ timestamp: [0, 10], text: '你好' }], reviewMarks: [] })`);
      t.evalIn(`_pr3Stage = 'running'`);
      const startBtn = document.getElementById('startBtn') as HTMLButtonElement;
      startBtn.disabled = false;
      startBtn.focus();
    });
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('startBtn');
    await page.evaluate(() => (window as any).__t.syncStage());
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('btnRerun');
    await ctx.close();
  });

  test('P-06 M8/M9：預覽改色、ASS 寫入 BGR、編輯器套用不洗掉顏色、VTT 提示補顏色', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await installScriptedWorker(page, { segments: HSEGS });
    await page.goto(BASE_URL);
    await page.locator('.model-btn[data-model="Xenova/whisper-base"]').click();
    await setToggles(page, [], OFF);
    await page.selectOption('#outFormat', 'ass');
    await page.locator('#fileInput').setInputFiles({ name: 'c.wav', mimeType: 'audio/wav', buffer: wav(50) });
    await page.locator('#startBtn').click();
    await expect(page.locator('.batch-item.done')).toHaveCount(1, { timeout: 60_000 });
    const panel = await openPreview(page);
    // M8：顏色選擇器存在，改紅色 → overlay 即時變紅、右欄預覽摘要同步
    await page.locator('#btnDeclareComplete').click(); // 夾層 C1：外觀宣告後才出現
    await panel.locator('.preview-style-details > summary').click();
    await expect(panel.locator('.preview-color-picker')).toBeVisible();
    await panel.locator('.preview-color-picker').evaluate((el: HTMLInputElement) => {
      el.value = '#ff0000';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(panel.locator('.preview-overlay')).toHaveCSS('color', 'rgb(255, 0, 0)');
    await expect(panel.locator('.preview-color-val')).toHaveText('#FF0000');
    await expect(page.locator('#railPreviewLine')).toContainText('#FF0000');
    // M9：ASS 下載含紅色 PrimaryColour（#FF0000 → ASS BGR &H000000FF），字級為預覽 24px
    const ass = await downloadText(page);
    expect(ass).toContain('[Script Info]');
    expect(ass).toMatch(/Style: Default,Noto Sans TC,24,&H000000FF,/);
    // M9 陷阱：編輯器套用後，顏色不洗回白色
    await page.locator('#editorApplyBtn').click();
    const ass2 = await downloadText(page);
    expect(ass2).toMatch(/Style: Default,Noto Sans TC,24,&H000000FF,/);
    // M9：VTT 提示補上顏色說明（核對階段輸出面板預設收合，先點「展開設定」）
    await page.locator('#btnStageSettingsToggle').click();
    await page.selectOption('#outFormat', 'vtt');
    await expect(panel.locator('.preview-format-notice')).toContainText('顏色');
    await ctx.close();
  });

  test('P-07 M10：燒入說明卡指令正確、ASS 下載內容正確', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    const mp4 = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.mp4'));
    await installScriptedWorker(page, { segments: [HSEGS[0]] });
    await page.goto(BASE_URL);
    await page.locator('.model-btn[data-model="Xenova/whisper-base"]').click();
    await setToggles(page, [], OFF);
    await page.locator('#fileInput').setInputFiles({ name: 'sample.mp4', mimeType: 'video/mp4', buffer: mp4 });
    await page.locator('#startBtn').click();
    await expect(page.locator('.batch-item.done')).toHaveCount(1, { timeout: 60_000 });
    const panel = await openPreview(page);
    // 第二步：燒入編輯時不出現；宣告完成後在完成區，指令正確
    await expect(panel.locator('.burnin-details')).toHaveCount(0);
    await page.locator('#btnDeclareComplete').click();
    const burnin = page.locator('#completionBurninList .burnin-row');
    await expect(burnin).toBeVisible();
    await expect(page.locator('#completionBurninCondition')).toContainText('桌機 10 分鐘內、手機 2 分鐘內');
    const cmd = await burnin.locator('.burnin-cmd-text').innerText();
    expect(cmd).toBe(`ffmpeg -i "sample.mp4" -vf "subtitles='sample.ass'" -c:a copy "sample_含字幕.mp4"`);
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      burnin.locator('.burnin-ass-btn').click(),
    ]);
    expect(dl.suggestedFilename()).toBe('sample.ass');
    const ass = fs.readFileSync((await dl.path())!, 'utf8');
    expect(ass).toContain('[Script Info]');
    expect(ass).toMatch(/Style: Default,Noto Sans TC,\d+,&H00FFFFFF,/);
    // 右欄匯出區有燒入說明入口
    await expect(page.locator('#railExportBtns')).toContainText('燒入影片');
    await ctx.close();
  });

  test('P-08 M11：6 秒影片實錄產出下載、閘門長片導向 Tier 0', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    const mp4 = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.mp4'));
    await installScriptedWorker(page, { segments: [HSEGS[0]] });
    await page.goto(BASE_URL);
    await page.locator('.model-btn[data-model="Xenova/whisper-base"]').click();
    await setToggles(page, [], OFF);
    await page.locator('#fileInput').setInputFiles({ name: 'sample.mp4', mimeType: 'video/mp4', buffer: mp4 });
    await page.locator('#startBtn').click();
    await expect(page.locator('.batch-item.done')).toHaveCount(1, { timeout: 60_000 });
    await openPreview(page);
    // 第二步：宣告完成後完成區錄製；6 秒短片錄製鍵可用
    await page.locator('#btnDeclareComplete').click();
    const recBtn = page.locator('#completionBurninList .burnin-record-btn');
    await expect(recBtn).toBeEnabled();
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      recBtn.click(),
    ]);
    // headless Chrome 下 CJK 檔名會被回報為 "download"（環境特性；既有字幕下載同一機制
    // 亦然，真實桌面 Chrome 會用 download 屬性值）。檔名正確性改以 log 驗證。
    expect(['sample_含字幕.webm', 'sample_含字幕.mp4', 'download']).toContain(dl.suggestedFilename());
    await expect(page.locator('#logBox')).toContainText('✓ 已錄製含字幕影片：sample_含字幕.');
    const size = fs.statSync((await dl.path())!).size;
    expect(size).toBeGreaterThan(1000);
    await ctx.close();
  });

  test('P-08b M11：閘門純函式——長片與不支援瀏覽器皆導向 Tier 0', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await newCtx(browser);
    const page = await openWithHook(ctx, ['burninRecordGate'], 'new');
    const r = await page.evaluate(() => {
      const g = (window as any).__t.burninRecordGate;
      const fake = (dur: number) => ({ file: { name: 'x.mp4' }, chunks: [{ timestamp: [0, dur], text: '你好' }] });
      return {
        long55: g(fake(3302), { duration: NaN }),
        exactly10: g(fake(600), { duration: NaN }),
        short: g(fake(300), { duration: NaN }),
      };
    });
    expect(r.long55.ok).toBe(false);
    expect(r.long55.reason).toContain('較長');
    expect(r.exactly10.ok).toBe(true); // 剛好 10 分鐘可錄
    expect(r.short.ok).toBe(true);
    await ctx.close();
  });

  test('P-09 M12：setProgress 同步三處 %、進度軌 ARIA、階段晶片', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await newCtx(browser);
    const page = await openWithHook(ctx, ['setProgress'], 'new');
    await page.evaluate(() => (window as any).__t.setProgress(70, '辨識中 · 已處理 10 秒／共 100 秒音訊 · 第 1／2 窗'));
    await expect(page.locator('#progAreaPct')).toHaveText('70%');
    await expect(page.locator('#progPct')).toHaveText('70%');
    const track = page.locator('.prog-track');
    expect(await track.getAttribute('role')).toBe('progressbar');
    expect(await track.getAttribute('aria-valuenow')).toBe('70');
    expect(await track.getAttribute('aria-valuetext')).toContain('辨識中');
    const chips = page.locator('#progChips .prog-chip');
    await expect(chips).toHaveCount(7);
    await expect(chips.nth(4)).toHaveClass(/current/); // 辨識
    for (let i = 0; i < 4; i++) await expect(chips.nth(i)).toHaveClass(/done/);
    await page.evaluate(() => (window as any).__t.setProgress(58, '找出說話段落…'));
    await expect(chips.nth(3)).toHaveClass(/current/); // VAD
    await ctx.close();
  });

  test('P-10 渲染：375/768/1024/1440＋1366@125% 無橫向捲動；完成後底部留白 ≥ 操作列高', async ({ browser }) => {
    test.setTimeout(180_000);
    for (const [w, h, dsf] of [[375, 800, 1], [768, 1024, 1], [1024, 768, 1], [1440, 900, 1], [1366, 768, 1.25]] as const) {
      const ctx = await ctxWith(browser, w, h, dsf);
      const page = await ctx.newPage();
      await page.goto(BASE_URL);
      expect(await page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(w);
      await ctx.close();
    }
    // 完成後：底部留白 ≥ 操作列高度（M1 驗收）
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await runFiles(page, ['h.wav']);
    const pad = await page.evaluate(() => {
      const bar = document.getElementById('actionBar')!.getBoundingClientRect();
      return { padding: parseFloat(getComputedStyle(document.body).paddingBottom), bar: bar.height, barBottom: bar.bottom };
    });
    expect(pad.padding).toBeGreaterThanOrEqual(pad.bar);
    await ctx.close();
  });

  test('P-11 對比度：PR-3 新增文字在深淺主題下皆 ≥4.5:1', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await runFiles(page, ['h.wav']);
    // 讓各元素可見：展開設定（後處理誠實行）、開預覽（燒入卡在影片面板無此測試；改測 log 工具列與階段提示）
    await page.locator('#btnStageSettingsToggle').click();
    const ratios = () => page.evaluate(() => {
      const lum = (c: string) => {
        let r: number, g: number, b: number;
        const srgb = c.match(/color\(srgb ([0-9.]+) ([0-9.]+) ([0-9.]+)/);
        if (srgb) { [r, g, b] = [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255]; }
        else { const m = c.match(/rgba?\(([^)]+)\)/)!; [r, g, b] = m[1].split(',').map(Number); }
        const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (fgEl: Element | null) => {
        if (!fgEl) return null;
        // 背景色往上找第一個夠不透明（alpha ≥ 0.5）的祖先（面板／body）；
        //   6% 這類近乎透明的 tint（如 .post-honesty 的綠底）不算，否則會誤算
        let bgEl: Element | null = fgEl;
        let bg = '';
        while (bgEl) {
          bg = getComputedStyle(bgEl).backgroundColor;
          const m = bg.match(/rgba?\(([^)]+)\)/);
          const parts = m ? m[1].split(',').map(Number) : [];
          const alpha = parts.length === 4 ? parts[3] : 1;
          if (bg && alpha >= 0.5) break;
          bgEl = bgEl.parentElement;
        }
        if (!bgEl) return null;
        const fg = lum(getComputedStyle(fgEl).color);
        const bgl = lum(bg);
        return Math.round(((Math.max(fg, bgl) + 0.05) / (Math.min(fg, bgl) + 0.05)) * 100) / 100;
      };
      return {
        postHonesty: ratio(document.querySelector('.post-honesty')),
        stageNote: ratio(document.querySelector('#stageSettingsNote span')),
        logNote: ratio(document.querySelector('.log-toolbar-note')),
        progLabel: ratio(document.getElementById('progLabel')),
        actionBarDone: ratio(document.getElementById('actionBarDone')),
      };
    });
    for (const theme of ['light', 'dark'] as const) {
      if (theme === 'dark') { await page.locator('#themeToggleBtn').click(); await page.waitForTimeout(400); }
      const r = await ratios();
      for (const [name, v] of Object.entries(r)) {
        expect(v, `${theme} ${name} 對比 ${v}`).not.toBeNull();
        expect(v!, `${theme} ${name} 對比 ${v}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    await ctx.close();
  });
});
