// tests/round37-editor-mustfix.spec.ts — 編輯頁必修包 PR-A
//   M-01 外觀收合格不被左清單 stretch 拉高；M-02 效能資訊搬完成區
//   M-03 匯出互斥矩陣；M-04 兩時機匯出同檔＋勾選鏡像＋disabled 同步
import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'fs';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail', 'togglePreviewPanel', 'syncStage', 'logLinePush', 'logLinesClear', 'syncCompletionUi'];

async function ctxWith(browser: Browser, width = 1440, height = 900) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, permissions: ['clipboard-read', 'clipboard-write'] });
}

async function setupReview(page: Page) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate(() => {
		document.getElementById('resultCard')?.classList.add('show');
		const T = (window as any).__t;
		const chunks = Array.from({ length: 30 }, (_, i) => ({
			timestamp: [i * 4, i * 4 + 3], text: `第${i + 1}段辨識文字內容`,
		}));
		const item = {
			id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], 't.mp4', { type: 'video/mp4' }),
			chunks: JSON.parse(JSON.stringify(chunks)),
			reviewMarks: [
				{ startSec: 40, endSec: 43, reason: '這段可能漏字' },
				{ startSec: 84, endSec: 87, reason: '這句字太多、時間太短' },
			],
		};
		T.batchQueue.push(item);
		T.initEditor(chunks, 'srt', 901);
		const dl = document.getElementById('dlBtn') as HTMLAnchorElement;
		dl.href = URL.createObjectURL(new Blob(['OLD-SRT'], { type: 'text/plain' }));
		dl.download = 't.srt';
		T.renderBatchQueue();
		T.togglePreviewPanel(901);
		T.renderRightRail();
		T.syncStage();
	});
	await expect(page.locator('#editorToolbar')).toBeVisible();
	await expect(page.locator('.preview-media-wrap')).toBeVisible();
}

test.describe('編輯頁必修包 PR-A', () => {
	test('M-01 外觀收合格不被左清單 stretch 拉高', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 800, 900);
		const page = await ctx.newPage();
		await setupReview(page);
		// 展開左清單（同列鄰居變高），外觀收合格應維持一行高度
		await page.evaluate(() => {
			const d = document.querySelector('details.preview-review') as HTMLDetailsElement;
			if (d) d.open = true;
		});
		await expect(page.locator('.preview-review-list')).toBeVisible();
		const h = await page.evaluate(() => ({
			style: document.querySelector('.preview-style-details')!.getBoundingClientRect().height,
			review: document.querySelector('details.preview-review')!.getBoundingClientRect().height,
		}));
		expect(h.review).toBeGreaterThan(150);
		expect(h.style).toBeLessThanOrEqual(48);
		// 外觀展開/收合行為不變
		await page.locator('.preview-style-details summary').click();
		await expect(page.locator('.preview-style-details')).toHaveJSProperty('open', true);
		await page.locator('.preview-style-details summary').click();
		await expect(page.locator('.preview-style-details')).toHaveJSProperty('open', false);
		await ctx.close();
	});

	test('M-02 效能資訊搬完成區：編輯中不可見、宣告後可展開複製、返回再隱藏', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		// 模擬辨識完成寫入效能細項（同 runInference 的顯示方式）
		await page.evaluate(() => {
			const pd = document.getElementById('perfDetails')!;
			document.getElementById('perfText')!.textContent = '[Whisper 轉檔] rtf=0.25';
			(pd as HTMLElement).style.display = '';
		});
		// 編輯中：完成區 hidden，效能框不在播放器→工具列路徑
		await expect(page.locator('#perfDetails')).toBeHidden();
		const inCompletion = await page.evaluate(() => !!document.querySelector('#completionZone #perfDetails'));
		expect(inCompletion).toBe(true);
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('#perfDetails')).toBeVisible();
		await page.locator('#perfDetails summary').click();
		await expect(page.locator('#perfText')).toContainText('[Whisper 轉檔]');
		await page.locator('#btnCopyPerf').click();
		const clip = await page.evaluate(() => navigator.clipboard.readText());
		expect(clip).toContain('rtf=0.25');
		await page.locator('#btnBackToEdit').click();
		await expect(page.locator('#perfDetails')).toBeHidden();
		await ctx.close();
	});
});
