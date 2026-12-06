// tests/round32-vocab-persistence.spec.ts — 案二之一：詞彙解耦＋持久化
import { test, expect, type Browser } from '@playwright/test';
import { newCtx, openWithHook, BASE_URL } from './harness';

const HOOKS = ['composeWhisperPrompt', 'applyMedicalDict', 'buildDictMap', 'medicalDict'];
async function open(browser: Browser, width = 1280) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 900 } });
  const page = await openWithHook(ctx, HOOKS, 'new');
  return { ctx, page };
}

test.describe('案二之一 詞彙解耦與持久化', () => {
  test('V-01 預設零行為改變＋三態：未碰開關不寫入；改提示詞與開關後重開還原', async ({ browser }) => {
    const { ctx, page } = await open(browser);
    try {
      await expect(page.locator('#tog_prompt_terms')).not.toBeChecked();
      await expect(page.locator('#tog_medical')).not.toBeChecked();
      await expect(page.locator('#tog_fuzzy')).toBeChecked();
      expect(await page.evaluate(() => localStorage.getItem('whisper-vocab-settings'))).toBeNull();
      await page.locator('#initialPrompt').fill('今天講抗體');
      await page.locator('#tog_prompt_terms').check();
      await page.evaluate(() => (document.getElementById('tog_fuzzy') as HTMLInputElement).click());
      await page.waitForFunction(() => (localStorage.getItem('whisper-vocab-settings') || '').includes('今天講抗體'));
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('whisper-vocab-settings')!));
      expect(saved.version).toBe(1);
      expect(saved.settings).toMatchObject({ promptTerms: true, fuzzy: false });
      expect(saved.settings).not.toHaveProperty('medical');
      await page.reload(); await page.waitForFunction(() => !!(window as any).__t);
      await expect(page.locator('#initialPrompt')).toHaveValue('今天講抗體');
      await expect(page.locator('#tog_prompt_terms')).toBeChecked();
      await expect(page.locator('#tog_fuzzy')).not.toBeChecked();
      await expect(page.locator('#vocabSaveStatus')).toContainText('已還原');
    } finally { await ctx.close(); }
  });

  test('V-02 解耦矩陣：名詞提示與精確標注互不綁定；英文可空不產出空括號', async ({ browser }) => {
    const { ctx, page } = await open(browser);
    try {
      const r = await page.evaluate(async () => {
        const T = (window as any).__t;
        const dict = [{ raw: '誤辨自訂甲', zh: '免疫系統', en: '' }];
        const withTerms = T.composeWhisperPrompt('', dict, true);
        const withoutTerms = T.composeWhisperPrompt('', dict, false);
        const exact = await T.applyMedicalDict([{ text: '誤辨自訂甲很重要' }], T.buildDictMap(dict));
        return { withTerms, withoutTerms, exact: exact[0].text,
          promptChecked: (document.getElementById('tog_prompt_terms') as HTMLInputElement).checked,
          medicalChecked: (document.getElementById('tog_medical') as HTMLInputElement).checked };
      });
      expect(r.withTerms).toContain('微生物免疫學');
      expect(r.withoutTerms ?? '').toBe('');
      expect(r.exact).toBe('免疫系統很重要');
      expect(r.promptChecked).toBe(false); expect(r.medicalChecked).toBe(false);
      await expect(page.locator('#postPanel')).toContainText('命中時改為標準術語並加上 (英文對照)');
    } finally { await ctx.close(); }
  });

  test('V-03 詞典 pop-up：單一入口、搜尋、新增去重、空詞典重開不復活', async ({ browser }) => {
    test.setTimeout(180_000);
    const { ctx, page } = await open(browser);
    try {
      await expect(page.locator('#btnOpenDictEditor')).toContainText('編輯詞典（');
      await page.locator('#btnOpenDictEditor').click();
      await expect(page.locator('#dictDialog')).toBeVisible();
      await page.locator('#dictSearch').fill('抗體');
      expect(await page.locator('#dictTableBody tr').count()).toBeLessThan(304);
      expect(await page.evaluate(() => [...document.querySelectorAll('#dictTableBody input')].some((i: any) => i.value.includes('抗體')))).toBe(true);
      await page.locator('#dictSearch').fill('');
      await page.locator('#dictAddRaw').fill('誤辨自訂甲');
      await page.locator('#dictAddZh').fill('標準自訂甲');
      await page.evaluate(() => (document.getElementById('btnDictAdd') as HTMLButtonElement).click());
      await expect.poll(() => page.evaluate(() => localStorage.getItem('whisper-vocab-settings') || '')).toContain('誤辨自訂甲');
      await page.keyboard.press('Escape');
      await expect(page.locator('#dictDialog')).toBeHidden();
      await page.reload(); await page.waitForFunction(() => !!(window as any).__t);
      expect(await page.evaluate(() => (window as any).__t.evalIn('medicalDict.some(e => e.raw === "誤辨自訂甲" && e.zh === "標準自訂甲" && e.en === "")'))).toBe(true);
      // 保存空詞典後重開仍為空
      await page.evaluate(() => {
        localStorage.setItem('whisper-vocab-settings', JSON.stringify({ version: 1, baseDictVersion: 1, settings: {}, dict: [] }));
      });
      await page.reload(); await page.waitForFunction(() => !!(window as any).__t);
      expect(await page.evaluate(() => (window as any).__t.evalIn('medicalDict.length'))).toBe(0);
      await expect(page.locator('#btnOpenDictEditor')).toContainText('編輯詞典（0 條）');
    } finally { await ctx.close(); }
  });

  test('V-04 遷移、損壞與保存失敗誠實提示', async ({ browser }) => {
    const { ctx, page } = await open(browser);
    try {
      await page.evaluate(() => localStorage.setItem('whisper-vocab-settings',
        JSON.stringify({ version: 1, settings: { medical: true } })));
      await page.reload(); await page.waitForFunction(() => !!(window as any).__t);
      await expect(page.locator('#tog_medical')).toBeChecked();
      await expect(page.locator('#tog_prompt_terms')).toBeChecked();
      await page.evaluate(() => localStorage.setItem('whisper-vocab-settings', '{壞掉'));
      await page.reload(); await page.waitForFunction(() => !!(window as any).__t);
      await expect(page.locator('#vocabSaveStatus')).toContainText('損壞');
      await expect(page.locator('#tog_prompt_terms')).not.toBeChecked();
      await page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        (window as any).__origSetItem = orig;
        Storage.prototype.setItem = function (k: string, v: string) {
          if (k === 'whisper-vocab-settings') throw new Error('quota');
          return orig.call(this, k, v);
        };
      });
      await page.locator('#tog_prompt_terms').check();
      await expect(page.locator('#vocabSaveStatus')).toContainText('未能保存');
    } finally { await ctx.close(); }
  });

  test('V-05 四寬度無橫捲，詞典入口可見', async ({ browser }) => {
    for (const width of [375, 768, 1024, 1440]) {
      const { ctx, page } = await open(browser, width);
      try {
        await expect(page.locator('#btnOpenDictEditor')).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(1);
      } finally { await ctx.close(); }
    }
  });
});
