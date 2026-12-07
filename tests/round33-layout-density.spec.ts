// tests/round33-layout-density.spec.ts — 第三步 3a：密度分級/鍵盤/skip/預留位
import { test, expect, type Browser } from '@playwright/test';
import { openWithHook, BASE_URL } from './harness';

async function open(browser: Browser, width: number, opts: any = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 900 }, ...opts });
  const page = await openWithHook(ctx, ['initEditor'], 'new');
  await page.evaluate(() => {
    document.body.dataset.stage = 'review';
    document.getElementById('resultCard')?.classList.add('show');
    (window as any).__t.initEditor([
      { timestamp: [0, 3], text: '免疫系統很重要免疫' },
      { timestamp: [3.2, 6], text: '第二段免疫文字' },
      { timestamp: [6.2, 9], text: '第三段文字內容' },
    ], 'srt');
  });
  return { ctx, page };
}
const rows = (page: any) => page.evaluate(() => {
  const tops = [...document.querySelectorAll('.editor-toolbar-ops > *')]
    .filter((e: any) => e.offsetParent !== null).map((e: any) => Math.round(e.getBoundingClientRect().top));
  return new Set(tops).size;
});

test.describe('第三步 3a 密度', () => {
  test('D-01 桌機 fine：T3 36px、T2/T1 不誤縮、取消拉寬、加入詞典真鈕不增列', async ({ browser }) => {
    const { ctx, page } = await open(browser, 1440);
    try {
      await page.locator('#editorMoreBtn').click(); // PR-B 門檻 select 在更多面板內量高
      const m = await page.evaluate(() => {
        const h = (id: string) => document.getElementById(id)!.getBoundingClientRect().height;
        const ops = document.querySelector('.editor-toolbar-ops')!.getBoundingClientRect();
        return { undo: h('editorUndoBtn'), sel: h('editorCpsThresholdSel'), apply: h('editorApplyBtn'),
          declare: h('btnDeclareComplete'), undoW: document.getElementById('editorUndoBtn')!.getBoundingClientRect().width, opsW: ops.width,
          font: parseFloat(getComputedStyle(document.getElementById('editorUndoBtn')!).fontSize) };
      });
      expect(m.undo).toBeGreaterThanOrEqual(36); expect(m.undo).toBeLessThanOrEqual(40);
      expect(m.sel).toBeLessThanOrEqual(40); expect(m.apply).toBeGreaterThanOrEqual(44);
      expect(m.declare).toBeGreaterThanOrEqual(48); expect(m.undoW).toBeLessThan(m.opsW / 2);
      expect(m.font).toBeGreaterThanOrEqual(12);
      // 案二之二②：真鈕在搜尋後、自動合併前，1440 不增列（原假鈕占位驗證改真鈕斷言）
      const order = await page.evaluate(() => [...document.querySelectorAll('.editor-toolbar-ops > *')]
        .map((e: any) => e.id).filter(Boolean));
      expect(order.indexOf('editorAddDictBtn')).toBe(order.indexOf('editorSearchBtn') + 1);
      // PR-B：加入詞典後是「更多」收納，自動合併在面板內（DOM 序仍在加入詞典之後）
      const domOrder = await page.evaluate(() => {
        const ids = ['editorSearchBtn', 'editorAddDictBtn', 'editorMoreBtn', 'editorAutoMergeBtn'];
        return ids.map((id) => [...document.querySelectorAll('#editorToolbar *')].indexOf(document.getElementById(id)!));
      });
      expect(domOrder).toEqual([...domOrder].sort((a, b) => a - b));
      expect(await rows(page)).toBeLessThanOrEqual(3);
    } finally { await ctx.close(); }
  });

  test('D-02 手機 hasTouch 375：工具列與模型鈕 ≥44、無橫捲、總高預算', async ({ browser }) => {
    const { ctx, page } = await open(browser, 375, { hasTouch: true, isMobile: true });
    try {
      const m = await page.evaluate(() => {
        const hs = [...document.querySelectorAll('#editorToolbar .editor-btn')]
          .filter((b: any) => b.offsetParent !== null).map((b: any) => b.getBoundingClientRect().height);
        return { min: Math.min(...hs), sw: document.documentElement.scrollWidth,
          tbH: document.getElementById('editorToolbar')!.getBoundingClientRect().height };
      });
      expect(m.min).toBeGreaterThanOrEqual(44); expect(m.sw).toBeLessThanOrEqual(375);
      expect(m.tbH).toBeLessThanOrEqual(560);
      await page.evaluate(() => { document.body.dataset.stage = 'prep'; });
      const mh = await page.evaluate(() => document.querySelector('.model-btn')!.getBoundingClientRect().height);
      expect(mh).toBeGreaterThanOrEqual(44);
    } finally { await ctx.close(); }
  });

  test('D-03 進階標題鍵盤、skip links、搜尋 Esc/IME 與焦點留搜尋框', async ({ browser }) => {
    const { ctx, page } = await open(browser, 1280);
    try {
      await page.evaluate(() => { document.body.dataset.stage = 'prep'; });
      for (const id of ['audioEnhanceHeader', 'postPanelHeader']) {
        await page.locator('#' + id).focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#' + id)).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Space');
        await expect(page.locator('#' + id)).toHaveAttribute('aria-expanded', 'false');
      }
      await page.evaluate(() => { document.body.dataset.stage = 'review'; });
      await page.locator('#skipToEditor').focus();
      await expect(page.locator('#skipToEditor')).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(page.locator('.editor-text').first()).toBeFocused();
      await page.locator('#editorSearchBtn').click();
      await page.locator('#editorSearchFind').fill('免疫');
      await page.keyboard.press('Enter');
      await expect(page.locator('#editorSearchFind')).toBeFocused();
      await expect(page.locator('#editorSearchCount')).toContainText('1／');
      // IME 組字中 Esc 不關
      await page.evaluate(() => document.getElementById('editorSearchBar')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })));
      await expect(page.locator('#editorSearchBar')).toBeVisible();
      await page.locator('#editorSearchReplace').focus();
      await page.keyboard.press('Escape');
      await expect(page.locator('#editorSearchBar')).toBeHidden();
      await expect(page.locator('#editorSearchBtn')).toBeFocused();
    } finally { await ctx.close(); }
  });

  test('D-04 四寬度＋1366@125% 無橫捲、操作列列數預算', async ({ browser }) => {
    for (const [w, dsf] of [[768, 1], [1024, 1], [1366, 1.25], [1440, 1]] as const) {
      const { ctx, page } = await open(browser, w, { deviceScaleFactor: dsf });
      try {
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
        expect(await rows(page)).toBeLessThanOrEqual(3);
      } finally { await ctx.close(); }
    }
  });
});
