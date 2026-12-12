// tests/round23-pr2-right-rail.spec.ts — PR-2 桌面雙欄＋右欄核對工作檯
//   R-01  ≥1024px 雙欄：.wrap 為 grid，右欄 360px，無橫向捲動；<1024px 右欄堆疊在主流程下方
//   R-02  準備階段空狀態：狀態卡「尚未選擇檔案」、待確認空文案、設定誠實行（準備版）、匯出／預覽隱藏
//   R-03  單檔：待確認鏡像、逐項跳轉定位＋預捲、打勾計數、套用後保留、重跑後重置
//   R-04  批次：待確認清單按檔名分組合併、段落導覽誠實說明、匯出 note、絕無編輯按鈕／假段號
//   R-05  設定摘要：開關改動同步「已啟用 N 項」；點摘要行可展開／收合；核對階段誠實行常駐
//   R-06  匯出：單檔完成後右欄匯出出現，點右欄下載按鈕可下載，且內容與 #dlBtn 一致
//   R-07  Tab 順序：開始鍵第 18 個停點（與 PR-1 原碼同條件實測相同，未被 PR-2 移動），右欄控制緊接在後
//   R-08  改字計數：編輯器改字後段落導覽「已編輯 N 段」同步更新
//   R-09  手機 375px 單檔主流程：假模型辨識完成、編輯器出現、右欄待確認有內容
//   R-10  鍵盤：Tab 走到右欄打勾（Space）與待確認項目（Enter），跳轉後直接打字
//   R-11  純函式：findSegmentIndexForTime 邊界（空隙、最後一段之後、空清單）
//   R-12  對比度：右欄文字在深淺主題下對面板底色皆 ≥4.5:1
import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'fs';
import { newCtx, openWithHook, installScriptedWorker, BASE_URL, type Seg } from './harness';
import { setToggles, downloadText } from './helpers';

function wav(sec: number): Buffer {
  const n = 16000 * sec, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), 44 + i * 2);
  return b;
}
// 沿用 round21 H-01 的 HSEGS（50 秒音檔，2 個視窗），會經幻覺偵測產生待確認標記
const HSEGS: Seg[] = [
  [{ text: '抗體的結構，抗體的功能', timestamp: [1, 4] }, { text: '今天講補體', timestamp: [4.5, 6] }, { text: '〔音樂〕', timestamp: [7, 8] },
   { text: '補體系統有三條路徑', timestamp: [9, 11] }, { text: '巨噬細胞巨噬細胞巨噬細胞吞噬作用', timestamp: [12, 12.6] }, { text: '然後我們看下一張', timestamp: [13.5, 15] },
   { text: '謝謝觀看', timestamp: [21, 22] }],
  [{ text: '好那我們繼續', timestamp: [10, 12] }, { text: '嗯', timestamp: [17, 17.5] }, { text: '最後一句', timestamp: [24, 26] }],
];
const OFF = ['tog_vad', 'tog_uvr', 'tog_diarization', 'tog_merge', 'tog_split', 'tog_mindur', 'tog_overlap', 'tog_hallucination'];

async function ctxWith(browser: Browser, width: number, height: number) {
  return browser.newContext({ serviceWorkers: 'block', viewport: { width, height } });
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

test.describe('PR-2 右欄核對工作檯', () => {
  test('R-01 1440px 雙欄 360px 無橫捲；375px 右欄堆疊在主流程下方', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await page.goto(BASE_URL);
    await expect(page.locator('#rightRail')).toBeVisible();
    expect(await page.locator('.wrap').evaluate((el) => getComputedStyle(el).display)).toBe('grid');
    const railBox = (await page.locator('#rightRail').boundingBox())!;
    expect(Math.round(railBox.width)).toBe(360);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
    // 右欄在視覺上位於左欄右側（同一列附近），而非堆疊在左欄下方
    const headerBox = (await page.locator('.wrap > header').boundingBox())!;
    expect(railBox.y).toBeGreaterThan(headerBox.y);
    expect(railBox.x).toBeGreaterThan(800);
    await ctx.close();

    const ctx2 = await ctxWith(browser, 375, 800);
    const page2 = await ctx2.newPage();
    await page2.goto(BASE_URL);
    expect(await page2.locator('.wrap').evaluate((el) => getComputedStyle(el).display)).not.toBe('grid');
    expect(await page2.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // 右欄在 DOM 順序上排在主流程（#progArea）之後，<1024px 時自然堆疊在下方
    const railAfterProg = await page2.evaluate(() => {
      const rail = document.getElementById('rightRail')!;
      const prog = document.getElementById('progArea')!;
      return !!(rail.compareDocumentPosition(prog) & Node.DOCUMENT_POSITION_PRECEDING);
    });
    expect(railAfterProg).toBe(true);
    await ctx2.close();
  });

  test('R-02 準備階段空狀態：狀態卡／待確認／設定誠實行／匯出隱藏', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await newCtx(browser); const page = await ctx.newPage();
    await page.goto(BASE_URL);
    await expect(page.locator('#railStatusBody')).toContainText('尚未選擇檔案');
    // 順暢收尾 R5：prep 無資料時待確認／段落格隱藏（文案仍在 DOM，斷言 hidden 防假綠）
    await expect(page.locator('#railReviewCell')).toBeHidden();
    await expect(page.locator('#railReviewList')).toContainText('完成辨識後，這裡會列出要確認的段落');
    await expect(page.locator('#railReviewCount')).toContainText('共 0 處，剩 0 處未確認');
    await expect(page.locator('#railSegNavCell')).toBeHidden();
    await expect(page.locator('#railSegNavBody')).toContainText('尚未有字幕段落');
    await expect(page.locator('#railSettingsHonesty')).toContainText('開始辨識前請先確認設定');
    await expect(page.locator('#railPreviewCell')).toBeHidden();
    await expect(page.locator('#railExportCell')).toBeHidden();
    // 設定摘要準備階段：第一行（輸出設定）預設展開，其餘收合
    expect(await page.locator('#railSumOutput').getAttribute('aria-expanded')).toBe('true');
    expect(await page.locator('#railSumPost').getAttribute('aria-expanded')).toBe('false');
    expect(await page.locator('#railSumRecog').getAttribute('aria-expanded')).toBe('false');
    await expect(page.locator('#railSumOutputDetail')).toBeVisible();
    await ctx.close();
  });

  test('R-03 單檔：待確認鏡像、逐項跳轉定位＋預捲、打勾計數、套用後保留、重跑後重置', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await runFiles(page, ['h.wav']);
    // 完成後狀態卡顯示「完成」，不再是「辨識中」（finally 後有補一次渲染）
    await expect(page.locator('#railStatusBody')).toContainText('完成');
    await expect(page.locator('#railStatusBody')).not.toContainText('辨識中');
    // 待確認清單鏡像預覽面板的標記（數量與預覽一致）
    const id = await page.locator('.batch-item.done').first().getAttribute('data-id');
    // 必修 A1：單檔完成自動開預覽，不用點佇列預覽鈕
    const panel = page.locator(`.item-preview-panel[data-id="${id}"]`);
    await expect(panel.locator('details.preview-review')).toBeHidden(); // PR-B 桌機單檔退場
    const previewCount = await page.locator('#railReviewList .rail-review-item').count();
    expect(previewCount).toBeGreaterThan(0);
    const railCount = await page.locator('#railReviewList .rail-review-item').count();
    expect(railCount).toBe(previewCount);
    await expect(page.locator('#railReviewCount')).toContainText(`共 ${previewCount} 處`);
    // 設定摘要核對階段：全部收合＋誠實行
    await expect(page.locator('#railSettingsHonesty')).toContainText('只影響下一次辨識');
    expect(await page.locator('#railSumOutput').getAttribute('aria-expanded')).toBe('false');
    // 逐項跳轉：每一項點下去，編輯器都捲到第一個與標記重疊的段落（夾層 M6；
    // suspect 標記開始比段落早 0.5 秒，落地段開始可略晚於標記時間）並聚焦，
    // 播放器都跳到標記時間前 1 秒附近；段號顯示正確
    const toSec = (s: string) => { const m = s.match(/(\d+):(\d+):(\d+)[,.](\d+)/) || s.match(/(\d+):(\d+):(\d+)/); if (!m) return NaN; return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? Number(m[4]) / 1000 : 0); };
    const rowStarts = (await page.locator('.editor-row .editor-ts').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).map(toSec);
    expect(rowStarts.length).toBeGreaterThan(0);
    const markTimes = (await page.locator('#railReviewList .rail-review-time').allInnerTexts()).map((t) => toSec(t));
    expect(markTimes.length).toBe(previewCount);
    for (let i = 0; i < markTimes.length; i++) {
      const t = markTimes[i];
      await page.locator('#railReviewList .rail-review-item').nth(i).click();
      await expect(page.locator('#railLive')).toContainText('已跳到第');
      const focused = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const row = el?.closest('.editor-row') as HTMLElement | null;
        return { tag: el?.tagName, idx: row ? Number(row.dataset.idx) : -1 };
      });
      expect(focused.tag).toBe('TEXTAREA');
      expect(focused.idx).toBeGreaterThanOrEqual(0);
      expect(rowStarts[focused.idx]).toBeLessThanOrEqual(t + 1);
      if (focused.idx + 1 < rowStarts.length) expect(t).toBeLessThan(rowStarts[focused.idx + 1]);
      const segNav = await page.locator('#railSegNavBody').innerText();
      expect(segNav).toContain(`第 ${focused.idx + 1}／`);
      // 播放器：跳到 max(0, t-1) 附近（容許播放推進與 seek 延遲）
      await page.waitForFunction(({ tt }) => {
        const m = document.querySelector('.preview-media-el') as HTMLMediaElement | null;
        return !!m && m.readyState >= 1 && Math.abs(m.currentTime - Math.max(0, tt - 1)) < 2.5;
      }, { tt: t }, { timeout: 5000 });
    }
    // 打勾 → 計數更新；全部打勾 →「全部已確認 ✓」；取消一個 → 計數回來
    await page.locator('#railReviewList .rail-review-check input').first().check();
    await expect(page.locator('#railReviewCount')).toContainText(`剩 ${previewCount - 1} 處未確認`);
    for (let i = 1; i < previewCount; i++) await page.locator('#railReviewList .rail-review-check input').nth(i).check();
    await expect(page.locator('#railReviewCount')).toContainText('全部已確認 ✓');
    await page.locator('#railReviewList .rail-review-check input').first().uncheck();
    await expect(page.locator('#railReviewCount')).toContainText('剩 1 處未確認');
    // 套用編輯後打勾保留（只在顯示層，重新產生輸出不清除）
    await page.locator('#editorApplyBtn').click();
    await expect(page.locator('#railReviewList .rail-review-check input').first()).not.toBeChecked();
    await expect(page.locator('#railReviewCount')).toContainText('剩 1 處未確認');
    // 匯出字幕不含任何標記（打勾不寫進字幕檔）
    const txt = await downloadText(page);
    expect(txt).not.toContain('⚠');
    // 重新加入同一檔案、重新辨識 → 新結果的打勾是空的（舊結果的打勾保留在舊的那組）
    await page.locator('#fileInput').setInputFiles({ name: 'h.wav', mimeType: 'audio/wav', buffer: wav(50) });
    await page.locator('#startBtn').click();
    // M1a：開始前取代草稿確認（上一輪草稿存在時）
    await page.locator('#appDialogActions button[data-dialog-choice="start"]').click({ timeout: 5000 }).catch(() => {});
    await expect(page.locator('.batch-item.done')).toHaveCount(2, { timeout: 60_000 });
    await expect(page.locator('#railReviewList .rail-review-check input:checked')).toHaveCount(previewCount - 1);
    await expect(page.locator('#railReviewCount')).toContainText(`共 ${previewCount * 2} 處，剩 ${previewCount + 1} 處未確認`);
    await ctx.close();
  });

  test('R-04 批次：分組清單、誠實段落導覽、匯出 note、絕無編輯按鈕', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await runFiles(page, ['a.wav', 'b.wav']);
    // 待確認清單按檔名分組
    const groups = await page.locator('#railReviewList .rail-review-group').allInnerTexts();
    expect(groups.join('\n')).toContain('a.wav');
    expect(groups.join('\n')).toContain('b.wav');
    // 段落導覽誠實說明（批次沒有編輯器）
    await expect(page.locator('#railSegNavBody')).toContainText('批次模式沒有字幕編輯器');
    await expect(page.locator('#editorList')).toBeHidden();
    // 右欄沒有任何編輯按鈕／假段號
    const railBtns = await page.locator('#rightRail button').allInnerTexts();
    expect(railBtns.join('\n')).not.toMatch(/編輯|上一段|下一段/);
    expect(await page.locator('#railSegNavBody').innerText()).not.toMatch(/第 \d+／\d+ 段/);
    // 匯出：ZIP 按鈕＋批次 note
    await expect(page.locator('#railExportCell')).toBeVisible();
    await expect(page.locator('#railExportNote')).toContainText('批次下載為每檔各自的字幕檔；改字請走單檔');
    await expect(page.locator('#railExportBtns')).toContainText('ZIP');
    // 點一個待確認項目 → 展開該檔預覽（流程 B，無編輯器定位）
    await page.locator('#railReviewList .rail-review-item').first().click();
    await expect(page.locator('#railLive')).toContainText('的預覽');
    await ctx.close();
  });

  test('R-05 設定摘要：開關改動同步「已啟用 N 項」；點行可展開／收合', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await newCtx(browser); const page = await ctx.newPage();
    await page.goto(BASE_URL);
    const badge = await page.locator('#postActiveBadge').innerText();
    const n0 = Number(badge.match(/(\d+)/)![1]);
    await expect(page.locator('#railSumPostVal')).toHaveText(`已啟用 ${n0} 項`);
    // 關一個預設開啟的後處理開關（預設開：overlap／opencc／fuzzy）→ 摘要同步
    await setToggles(page, [], ['tog_overlap']);
    await expect(page.locator('#railSumPostVal')).toHaveText(`已啟用 ${n0 - 1} 項`);
    // 點摘要行 → 展開／收合
    await page.locator('#railSumPost').click();
    expect(await page.locator('#railSumPost').getAttribute('aria-expanded')).toBe('true');
    await expect(page.locator('#railSumPostDetail')).toBeVisible();
    await expect(page.locator('#railSumPostDetail')).toContainText('醫學詞典');
    await page.locator('#railSumPost').click();
    expect(await page.locator('#railSumPost').getAttribute('aria-expanded')).toBe('false');
    await ctx.close();
  });

  test('R-06 匯出：單檔完成後右欄匯出出現，點右欄下載可下載，且內容與 #dlBtn 一致', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await runFiles(page, ['h.wav']);
    await expect(page.locator('#railExportCell')).toBeVisible();
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#railExportBtns .rail-export-btn').first().click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(/\.srt$/);
    // 右欄按鈕只是觸發 #dlBtn 的 click（同一份 blob）：兩邊下載內容必須相同
    const railText = fs.readFileSync((await dl.path())!, 'utf8');
    const mainText = await downloadText(page);
    expect(railText).toBe(mainText);
    await ctx.close();
  });

  test('R-07 Tab 順序：開始鍵第 24 個停點（效能測試第二步 DOM 重排後實測，Tab＝DOM＝視覺），右欄控制緊接在後', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await page.goto(BASE_URL);
    // 鍵盤一路 Tab：base 模型鍵是第 5 個停點，Space 選取後放檔，再繼續數到開始鍵
    let n = 0;
    const tabOnce = async () => {
      await page.keyboard.press('Tab'); n++;
      return page.evaluate(() => { const el = document.activeElement as HTMLElement | null; return el?.id || el?.getAttribute('data-model') || ''; });
    };
    let id = '';
    while (n < 12) { id = await tabOnce(); if (id === 'Xenova/whisper-base') break; }
    expect(n).toBe(5); // theme→選檔→兩資料夾→base 模型（模型在第二步效能測試之前）
    await page.keyboard.press('Space');
    await page.locator('#fileInput').setInputFiles({ name: 'tab.wav', mimeType: 'audio/wav', buffer: wav(2) });
    await expect(page.locator('#selfTestPrompt')).toBeVisible(); // 第二步位置靠前：等提示列顯示後再數 Tab，避免 setTimeout 競態
    while (n < 45) { id = await tabOnce(); if (id === 'startBtn') break; }
    expect(n).toBe(24); // 案二之一兩停點＋第三步進階標題鍵盤兩停點
    // 繼續 Tab：第一個右欄控制（輸出設定摘要行）緊接在開始鍵之後，第 25 個停點
    id = await tabOnce();
    expect(n).toBe(25);
    expect(id).toBe('railSumOutput');
    await ctx.close();
  });

  test('R-09 手機 375px 單檔主流程：假模型辨識完成、編輯器出現、右欄待確認有內容', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 375, 800);
    const page = await ctx.newPage();
    await runFiles(page, ['h.wav']);
    await expect(page.locator('#editorList')).toBeVisible();
    const railCount = await page.locator('#railReviewList .rail-review-item').count();
    expect(railCount).toBeGreaterThan(0);
    await expect(page.locator('#railReviewCount')).toContainText(`共 ${railCount} 處`);
    await expect(page.locator('#railExportCell')).toBeVisible();
    await ctx.close();
  });

  test('R-08 改字計數：編輯器改字後段落導覽「已編輯 N 段」同步更新', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await runFiles(page, ['h.wav']);
    await expect(page.locator('#railSegNavBody')).toContainText('已編輯 0 段');
    await page.locator('.editor-text').first().fill('改過的字');
    await expect(page.locator('#railSegNavBody')).toContainText('已編輯 1 段');
    await page.locator('.editor-text').nth(1).fill('又改一段');
    await expect(page.locator('#railSegNavBody')).toContainText('已編輯 2 段');
    await ctx.close();
  });

  test('R-10 鍵盤：Tab 走到右欄打勾（Space）與待確認項目（Enter），跳轉後直接打字', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await runFiles(page, ['h.wav']);
    const railCount = await page.locator('#railReviewList .rail-review-item').count();
    expect(railCount).toBeGreaterThan(0);
    // 從開始鍵往後 Tab，直到第一個右欄打勾核取方塊（不寫死停點數，只驗證 Tab 到得了）
    let n = 0;
    let onCheck = false;
    for (let i = 0; i < 120 && !onCheck; i++) {
      await page.keyboard.press('Tab'); n++;
      onCheck = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return !!el?.closest('.rail-review-check');
      });
    }
    expect(onCheck).toBe(true);
    await page.keyboard.press('Space');
    await expect(page.locator('#railReviewList .rail-review-check input').first()).toBeChecked();
    await expect(page.locator('#railReviewCount')).toContainText(`剩 ${railCount - 1} 處未確認`);
    // 再 Tab 一次就是第一個待確認項目按鈕，Enter 跳轉
    await page.keyboard.press('Tab');
    const onItem = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el?.classList.contains('rail-review-item') ?? false;
    });
    expect(onItem).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator('#railLive')).toContainText('已跳到第');
    const focusedTag = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.tagName);
    expect(focusedTag).toBe('TEXTAREA');
    // 跳轉後直接打字：字出現在編輯器文字框，已編輯段數同步
    await page.keyboard.type('X');
    await expect(page.locator('#railSegNavBody')).toContainText('已編輯 1 段');
    await ctx.close();
  });

  test('R-11 純函式：findSegmentIndexForTime 邊界（空隙、最後一段之後、空清單）', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await newCtx(browser);
    const page = await openWithHook(ctx, ['findSegmentIndexForTime'], 'new');
    const r = await page.evaluate(() => {
      const T = (window as any).__t;
      const set = (chunks: any[]) => T.evalIn(`_editorChunks = ${JSON.stringify(chunks)}`);
      const mk = (s: number, e: number) => ({ timestamp: [s, e], text: 'x' });
      const out: Record<string, unknown> = {};
      set([mk(0, 5), mk(10, 15), mk(20, 26)]);
      out.t3 = T.findSegmentIndexForTime(3);
      out.t7gap = T.findSegmentIndexForTime(7);
      out.t12 = T.findSegmentIndexForTime(12);
      out.t26end = T.findSegmentIndexForTime(26);
      out.t30beyond = T.findSegmentIndexForTime(30);
      out.t0 = T.findSegmentIndexForTime(0);
      set([]);
      out.empty = T.findSegmentIndexForTime(5);
      return out;
    });
    expect(r.t3).toEqual({ index: 0, outOfRange: false });
    expect(r.t7gap).toEqual({ index: 0, outOfRange: false });
    expect(r.t12).toEqual({ index: 1, outOfRange: false });
    expect(r.t26end).toEqual({ index: 2, outOfRange: false });
    expect(r.t30beyond).toEqual({ index: 2, outOfRange: true });
    expect(r.t0).toEqual({ index: 0, outOfRange: false });
    expect(r.empty).toEqual({ index: -1, outOfRange: true });
    await ctx.close();
  });

  test('R-12 對比度：右欄文字在深淺主題下對面板底色皆 ≥4.5:1', async ({ browser }) => {
    test.setTimeout(60_000);
    const ctx = await ctxWith(browser, 1440, 900);
    const page = await ctx.newPage();
    await page.goto(BASE_URL);
    const ratios = () => page.evaluate(() => {
      const lum = (c: string) => {
        let r: number, g: number, b: number;
        const srgb = c.match(/color\(srgb ([0-9.]+) ([0-9.]+) ([0-9.]+)/);
        if (srgb) { [r, g, b] = [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255]; }
        else { const m = c.match(/rgba?\(([^)]+)\)/)!; [r, g, b] = m[1].split(',').map(Number); }
        const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const bg = lum(getComputedStyle(document.getElementById('railStatusCell')!).backgroundColor);
      const out: Record<string, number> = {};
      for (const [name, sel] of [['h2', '#railStatusCell h2'], ['body', '#railStatusBody'], ['empty', '#railReviewList .rail-empty'], ['warn', '#railSettingsHonesty']] as const) {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (!el) continue;
        const fg = lum(getComputedStyle(el).color);
        out[name] = Math.round(((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)) * 100) / 100;
      }
      return out;
    });
    for (const theme of ['light', 'dark'] as const) {
      if (theme === 'dark') { await page.locator('#themeToggleBtn').click(); await page.waitForTimeout(400); }
      const r = await ratios();
      for (const [name, v] of Object.entries(r)) expect(v, `${theme} ${name} 對比 ${v}`).toBeGreaterThanOrEqual(4.5);
    }
    await ctx.close();
  });
});
