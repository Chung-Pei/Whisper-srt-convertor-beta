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
		await page.locator('#btnDeclareComplete').click(); // 夾層 C1：外觀宣告後才出現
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

	test('M-03 匯出互斥矩陣：任一狀態可見匯出鈕恰一顆、disabled 與 log 有無一致', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		await page.evaluate(() => document.getElementById('progArea')?.classList.add('show'));
		const visibleExports = () => page.evaluate(() =>
			['btnExportLog', 'btnCompletionExportLog'].filter((id) => {
				const el = document.getElementById(id) as HTMLElement;
				return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
			}));
		// 無 log：紀錄區鈕在場但 disabled，完成區未宣告不可見
		await expect(page.locator('#btnExportLog')).toBeVisible();
		await expect(page.locator('#btnExportLog')).toBeDisabled();
		await expect(page.locator('#btnCompletionExportLog')).toBeDisabled();
		expect(await visibleExports()).toEqual(['btnExportLog']);
		// 有 log 未宣告：紀錄區可匯出（中途進度），勾選框在場
		await page.evaluate(() => (window as any).__t.logLinePush('10:00:00', '', '測試紀錄行'));
		await expect(page.locator('#btnExportLog')).toBeEnabled();
		await expect(page.locator('#btnCompletionExportLog')).toBeEnabled();
		await expect(page.locator('#chkFullSnapshotLogLabel')).toBeVisible();
		expect(await visibleExports()).toEqual(['btnExportLog']);
		await expect(page.locator('#completionHint')).toContainText('處理紀錄也會移到完成區');
		// 宣告：紀錄區鈕＋勾選退場，完成區唯一主入口；複製保留；焦點不落 hidden
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('#btnExportLog')).toBeHidden();
		await expect(page.locator('#chkFullSnapshotLogLabel')).toBeHidden();
		await expect(page.locator('#btnCompletionExportLog')).toBeVisible();
		await expect(page.locator('#btnCopyLog')).toBeVisible();
		expect(await visibleExports()).toEqual(['btnCompletionExportLog']);
		const focusInHidden = await page.evaluate(() => {
			const ae = document.activeElement as HTMLElement;
			return !!ae && ae !== document.body && !ae.checkVisibility();
		});
		expect(focusInHidden).toBe(false);
		// 返回編輯：紀錄區入口回來
		await page.locator('#btnBackToEdit').click();
		await expect(page.locator('#btnExportLog')).toBeVisible();
		await expect(page.locator('#chkFullSnapshotLogLabel')).toBeVisible();
		expect(await visibleExports()).toEqual(['btnExportLog']);
		// log 清空：兩顆同步 disabled（完成區不殘留 enabled）
		await page.evaluate(() => (window as any).__t.logLinesClear());
		await expect(page.locator('#btnExportLog')).toBeDisabled();
		await expect(page.locator('#btnCompletionExportLog')).toBeDisabled();
		await expect(page.locator('#btnCopyLog')).toBeDisabled();
		await ctx.close();
	});

	test('M-04 兩時機匯出同一檔案＋完整快照勾選鏡像', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		await page.evaluate(() => {
			document.getElementById('progArea')?.classList.add('show');
			(window as any).__t.logLinePush('10:00:00', '', '開始辨識：t.mp4');
		});
		// 未宣告：紀錄區匯出
		const [dl1] = await Promise.all([page.waitForEvent('download'), page.locator('#btnExportLog').click()]);
		expect(dl1.suggestedFilename()).toMatch(/^whisper-log-\d{8}-\d{6}\.txt$/);
		expect(fs.readFileSync((await dl1.path())!, 'utf8')).toContain('開始辨識：t.mp4');
		// 宣告後：完成區匯出（直呼 exportLog，不靠已退場的紀錄區鈕）
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('#btnExportLog')).toBeHidden();
		// 勾選鏡像：完成區勾選同步紀錄區（即使其 label 已退場）
		await page.locator('#chkFullSnapshotCompletion').check();
		await expect(page.locator('#chkFullSnapshotLog')).toBeChecked();
		const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('#btnCompletionExportLog').click()]);
		expect(dl2.suggestedFilename()).toMatch(/^whisper-log-\d{8}-\d{6}\.txt$/);
		expect(fs.readFileSync((await dl2.path())!, 'utf8')).toContain('開始辨識：t.mp4');
		await ctx.close();
	});
});
