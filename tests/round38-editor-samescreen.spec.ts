// tests/round38-editor-samescreen.spec.ts — PR-B 同屏主體
// E-01 左清單桌機單檔退場/手機批次保留/resize；E-02 身分行瘦身；
// E-03 更多收納（disclosure/Esc/外點/門檻/自動合併焦點/順序）；E-04 同屏 rect 預算
// 注意：E-04 媒體高度為版面替身（固定 wrap 高），非真機像素驗證。
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail', 'togglePreviewPanel', 'syncStage', 'syncPreviewReviewVisibility'];

async function setup(page: Page, items = 1) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate((n) => {
		document.getElementById('resultCard')?.classList.add('show');
		const T = (window as any).__t;
		const chunks = Array.from({ length: 30 }, (_, i) => ({
			timestamp: [i * 4, i * 4 + (i % 5 === 0 ? 0.5 : 3)], text: `第${i + 1}段辨識文字內容`,
		}));
		for (let k = 0; k < n; k++) {
			T.batchQueue.push({
				id: 901 + k, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
				file: new File(['x'], `t${k}.mp4`, { type: 'video/mp4' }),
				chunks: JSON.parse(JSON.stringify(chunks)),
				reviewMarks: [{ startSec: 40, endSec: 43, reason: '這段可能漏字' }],
			});
		}
		T.initEditor(chunks, 'srt', 901);
		T.renderBatchQueue();
		T.togglePreviewPanel(901);
		T.renderRightRail();
		T.syncStage();
	}, items);
	await expect(page.locator('#editorToolbar')).toBeVisible();
}
async function ctxWith(browser: Browser, width: number, height = 900, opts: any = {}) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, ...opts });
}

test.describe('PR-B 同屏主體', () => {
	test('E-01 左清單：桌機單檔 hidden、手機保留、批次保留、resize 跨斷點', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1440);
		const page = await ctx.newPage();
		await setup(page);
		await expect(page.locator('details.preview-review')).toBeHidden();
		const h = await page.evaluate(() => document.querySelector('details.preview-review')!.getBoundingClientRect().height);
		expect(h).toBe(0);
		// 右欄等價功能在場
		await expect(page.locator('#railReviewList .rail-review-item').first()).toBeVisible();
		// resize 到手機：左清單回來且可展開跳轉
		await page.setViewportSize({ width: 800, height: 900 });
		await expect(page.locator('details.preview-review')).toBeVisible();
		await page.locator('.preview-review-title').click();
		await expect(page.locator('.preview-review-item').first()).toBeVisible();
		// 焦點在左清單內 resize 回桌機：焦點不落 hidden
		await page.locator('.preview-review-item').first().focus();
		await page.setViewportSize({ width: 1440, height: 900 });
		await expect(page.locator('details.preview-review')).toBeHidden();
		const focusInHidden = await page.evaluate(() =>
			!!document.querySelector('details.preview-review')!.contains(document.activeElement));
		expect(focusInHidden).toBe(false);
		await ctx.close();
		// 批次桌機保留
		const ctx2 = await ctxWith(browser, 1440);
		const page2 = await ctx2.newPage();
		await setup(page2, 2);
		await expect(page2.locator('details.preview-review').first()).toBeVisible();
		await ctx2.close();
	});

	test('E-02 身分行瘦身：無段數欄、目前段只段號＋秒數', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1440);
		const page = await ctx.newPage();
		await setup(page);
		await expect(page.locator('#editorSegCount')).toHaveCount(0);
		const info = await page.locator('#editorCurrentInfo').textContent();
		expect(info).toMatch(/^第 1／30 段・0\.5 秒$/);
		expect(info).not.toContain('含待確認');
		await ctx.close();
	});

	test('E-03 更多收納：順序、開關/Esc/外點、門檻、自動合併焦點歸還', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1440);
		const page = await ctx.newPage();
		await setup(page);
		// 加入詞典位置不動：搜尋→加入詞典→更多；自動合併在面板內
		const order = await page.evaluate(() => [...document.querySelectorAll('.editor-toolbar-ops > *')]
			.map((e: any) => e.id).filter(Boolean));
		expect(order.indexOf('editorAddDictBtn')).toBe(order.indexOf('editorSearchBtn') + 1);
		// 過短訊號在鈕面（30 段中 6 段 0.5 秒）
		await expect(page.locator('#editorMoreBtn')).toContainText('過短 6');
		await expect(page.locator('#editorMorePanel')).toBeHidden();
		await page.locator('#editorMoreBtn').click();
		await expect(page.locator('#editorMorePanel')).toBeVisible();
		await expect(page.locator('#editorMoreBtn')).toHaveAttribute('aria-expanded', 'true');
		await expect(page.locator('#editorShortThresholdSel')).toBeFocused();
		// 門檻改值不關面板、計數同步
		await page.locator('#editorShortThresholdSel').selectOption('0.8');
		await expect(page.locator('#editorMorePanel')).toBeVisible();
		await expect(page.locator('#editorAutoMergeBtn')).toContainText('（6 段）');
		// Esc 關閉歸還更多鈕
		await page.keyboard.press('Escape');
		await expect(page.locator('#editorMorePanel')).toBeHidden();
		await expect(page.locator('#editorMoreBtn')).toBeFocused();
		// 自動合併：開面板點自動合併→面板關、預覽開；取消焦點歸還更多鈕
		await page.locator('#editorMoreBtn').click();
		await page.locator('#editorAutoMergeBtn').click();
		await expect(page.locator('#editorMorePanel')).toBeHidden();
		await expect(page.locator('#editorAutoMergePanel')).toBeVisible();
		await page.locator('#editorAutoMergeCancelBtn').click();
		await expect(page.locator('#editorMoreBtn')).toBeFocused();
		// 外點關閉
		await page.locator('#editorMoreBtn').click();
		await expect(page.locator('#editorMorePanel')).toBeVisible();
		await page.locator('#editorCurrentInfo').click();
		await expect(page.locator('#editorMorePanel')).toBeHidden();
		await ctx.close();
	});

	test('E-04 同屏 rect：四視窗工具列列數預算與夾層距離', async ({ browser }) => {
		for (const [w, hgt, maxTb] of [[1551, 757, 110], [1440, 900, 110], [1280, 800, 150], [1024, 768, 150]] as const) {
			const ctx = await ctxWith(browser, w, hgt);
			const page = await ctx.newPage();
			await setup(page);
			// 媒體高度替身：360 寬 4:3 ≈270（版面預算測試，非真機像素）
			await page.evaluate(() => {
				const wrap = document.querySelector('.preview-media-wrap') as HTMLElement;
				if (wrap) { wrap.style.height = '270px'; wrap.style.maxHeight = '270px'; }
				const v = document.querySelector('.preview-media-el') as HTMLElement;
				if (v) { v.style.height = '270px'; }
				document.querySelector('.preview-media-wrap')?.scrollIntoView({ block: 'start' });
			});
			await page.waitForTimeout(150);
			const m = await page.evaluate(() => {
				const r = (sel: string) => document.querySelector(sel)?.getBoundingClientRect();
				const media = r('.preview-media-wrap')!, tb = r('#editorToolbar')!;
				const row = r('.editor-row--current')!;
				return { tbH: tb.height, gap: tb.top - media.bottom, rowBottom: row.bottom, vh: innerHeight };
			});
			expect(m.tbH, `${w} 工具列高`).toBeLessThanOrEqual(maxTb);
			expect(m.gap, `${w} 播放器→工具列夾層`).toBeLessThanOrEqual(220);
			expect(m.rowBottom, `${w} 目前列同屏`).toBeLessThanOrEqual(m.vh);
			await ctx.close();
		}
	});
});
