// tests/round29-focus-completion.spec.ts — 全階段介面第二步：焦點卡＋完成區
//   F-01 焦點卡一次一句：目前處文字/時間/原因、上一處/下一處、打勾自動進下一處、三處同步
//   F-02 完成區宣告：編輯中隱藏＋捷徑、宣告帶出下載/燒入/外觀/log、返回編輯、全部確認提示不自動跳
//   F-03 燒入階段條件：編輯時不出現、完成區影片完整顯示（SRT 也可、另產 ASS）、音訊誠實一行、
//        錄製上限文案與 disabled、ASS 下載內容正確、說明 pop-up
//   F-04 dirty 三選一 dialog：取消不下載、只下載已套用版、全部套用後下載含新編輯；Esc 關閉＋焦點歸還
//   F-05 批次完成區逐檔燒入列＋輸出資料夾列（狀態/選擇入口不死按鈕）
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';
import fs from 'fs';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail', 'togglePreviewPanel', 'syncStage'];

async function ctxWith(browser: Browser, width = 1440, height = 900) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height } });
}

/** 單檔核對情境：影片檔、30 段、2 處待確認（84s 與 40s）。 */
async function setupReview(page: Page, fileName = 't.mp4', type = 'video/mp4') {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate(({ fileName, type }) => {
		document.getElementById('resultCard')?.classList.add('show');
		const T = (window as any).__t;
		const chunks = Array.from({ length: 30 }, (_, i) => ({
			timestamp: [i * 4, i * 4 + 3], text: `第${i + 1}段辨識文字內容`,
		}));
		const item = {
			id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], fileName, { type }),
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
	}, { fileName, type });
	await expect(page.locator('#editorToolbar')).toBeVisible();
	await expect(page.locator('.preview-media-wrap')).toBeVisible();
}

test.describe('全階段介面第二步焦點卡＋完成區', () => {
	test('F-01 焦點卡一次一句、導覽、打勾進下一處、三處同步', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		const card = page.locator('.focus-card');
		await expect(card).toBeVisible();
		// 目前一處＝第一處未確認（40s → 第11段），整票清單仍收合總覽
		await expect(card.locator('.focus-card-meta')).toContainText('第 1／2 處');
		await expect(card.locator('.focus-card-meta')).toContainText('剩 2 處未確認');
		await expect(card.locator('.focus-card-edit')).toBeVisible();
		await expect(card.locator('.focus-card-edit')).toHaveValue('第11段辨識文字內容');
		await expect(card.locator('.focus-card-text')).toBeHidden();
		await expect(card.locator('.focus-card-reason')).toContainText('這段可能漏字');
		await expect(page.locator('details.preview-review')).toHaveJSProperty('open', false);
		// 下一處：焦點卡＋編輯器目前列同步，整頁不捲走播放器
		await page.evaluate(() => { const m = document.querySelector('.preview-media-wrap')!; scrollTo(0, m.getBoundingClientRect().top + scrollY - 8); });
		const y0 = await page.evaluate(() => scrollY);
		await card.locator('.focus-next').click();
		await expect(card.locator('.focus-card-meta')).toContainText('第 2／2 處');
		await expect(card.locator('.focus-card-edit')).toHaveValue('第22段辨識文字內容');
		await expect(card.locator('.focus-card-text')).toBeHidden();
		await page.waitForTimeout(400);
		expect(Math.abs(await page.evaluate(() => scrollY) - y0)).toBeLessThanOrEqual(2);
		await expect(page.locator('.preview-media-wrap')).toBeInViewport();
		// 打勾目前處 → 右欄同步、焦點卡跳轉回第一處未確認（顯示處＝跳轉處，編輯器目前列同步）
		await card.locator('.focus-check').click();
		await expect(page.locator('#railReviewList .rail-review-row.reviewed')).toHaveCount(1);
		await expect(card.locator('.focus-card-meta')).toContainText('第 1／2 處');
		await expect(card.locator('.focus-card-meta')).toContainText('剩 1 處未確認');
		await expect(page.locator('.editor-row--current')).toHaveAttribute('data-idx', '10');
		// Alt+Enter 打勾最後一處 → 全部確認提示出現，但完成區不自動跳
		await page.keyboard.press('Alt+Enter');
		await expect(page.locator('#completionHint')).toContainText('全部 2 處待確認已確認');
		await expect(page.locator('#completionZone')).toBeHidden();
		await ctx.close();
	});

	test('F-02 完成區宣告帶出、返回編輯、捷徑下載', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		await expect(page.locator('#completionZone')).toBeHidden();
		await expect(page.locator('#btnDeclareComplete')).toBeVisible();
		await expect(page.locator('#btnDownloadShortcut')).toBeVisible();
		// 捷徑下載（未宣告也能下載已套用版）
		const [dl1] = await Promise.all([page.waitForEvent('download'), page.locator('#btnDownloadShortcut').click()]);
		expect(fs.readFileSync((await dl1.path())!, 'utf8')).toContain('OLD-SRT');
		// 宣告 → 下載/燒入/外觀/log 整區帶出，宣告列消失
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('#completionZone')).toBeVisible();
		await expect(page.locator('#completionDeclareRow')).toBeHidden();
		await expect(page.locator('#completionZone #dlBtn')).toBeVisible();
		await expect(page.locator('#completionBurninList .burnin-row')).toHaveCount(1);
		await expect(page.locator('#btnCompletionAppearance')).toBeVisible();
		await expect(page.locator('#btnCompletionExportLog')).toBeVisible();
		// 返回編輯 → 完成區收起、宣告列回來
		await page.locator('#btnBackToEdit').click();
		await expect(page.locator('#completionZone')).toBeHidden();
		await expect(page.locator('#btnDeclareComplete')).toBeVisible();
		await ctx.close();
	});

	test('F-03 燒入階段條件：SRT 也可燒、長片錄製 disabled、ASS 正確、說明 pop-up、音訊誠實', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page); // 30 段×4 秒＝約 2 分鐘影片、匯出格式預設 SRT
		await expect(page.locator('.burnin-details')).toHaveCount(0);
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('#completionBurninCondition')).toContainText('不論匯出格式選 SRT 或 ASS');
		await expect(page.locator('#completionBurninCondition')).toContainText('桌機 10 分鐘內、手機 2 分鐘內');
		const row = page.locator('#completionBurninList .burnin-row');
		await expect(row.locator('.burnin-cmd-text')).toContainText(`subtitles='t.ass'`);
		// ASS 下載：檔名與內容正確（樣式＝預覽外觀預設 24px 白字）
		const [dl] = await Promise.all([page.waitForEvent('download'), row.locator('.burnin-ass-btn').click()]);
		expect(dl.suggestedFilename()).toBe('t.ass');
		const ass = fs.readFileSync((await dl.path())!, 'utf8');
		expect(ass).toContain('[Script Info]');
		expect(ass).toContain('第1段辨識文字內容');
		// 說明 pop-up：開啟、Esc 關閉、焦點歸還 ？ 鈕
		await page.locator('#btnBurninHelp').click();
		await expect(page.locator('#appDialog')).toBeVisible();
		await expect(page.locator('#appDialogText')).toContainText('長片／畫質最好');
		await page.keyboard.press('Escape');
		await expect(page.locator('#appDialog')).toBeHidden();
		await expect(page.locator('#btnBurninHelp')).toBeFocused();
		await ctx.close();

		// 長片（55 分鐘）：錄製 disabled 且按之前就看得到原因與上限
		const ctx2 = await ctxWith(browser);
		const page2 = await ctx2.newPage();
		await exposeInternals(page2, HOOKS);
		await page2.goto(BASE_URL);
		await page2.waitForFunction(() => !!(window as any).__t);
		await page2.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			const T = (window as any).__t;
			const chunks = [{ timestamp: [0, 3300], text: '長片字幕' }];
			T.batchQueue.push({
				id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
				file: new File(['x'], 'long.mp4', { type: 'video/mp4' }),
				chunks, reviewMarks: [],
			});
			T.initEditor(chunks, 'srt', 901);
			T.renderBatchQueue();
			T.renderRightRail();
		});
		await page2.locator('#btnDeclareComplete').click();
		const recBtn = page2.locator('#completionBurninList .burnin-record-btn');
		await expect(recBtn).toBeDisabled();
		await expect(page2.locator('#completionBurninList .burnin-record-note')).toContainText('較長');
		await expect(page2.locator('#completionBurninList .burnin-record-note')).toContainText('桌機 10 分鐘內、手機 2 分鐘內');
		await ctx2.close();

		// 音訊檔：一行誠實說明、不給假按鈕
		const ctx3 = await ctxWith(browser);
		const page3 = await ctx3.newPage();
		await setupReview(page3, 'a.wav', 'audio/wav');
		await page3.locator('#btnDeclareComplete').click();
		await expect(page3.locator('#completionBurninList .burnin-audio-note')).toContainText('音訊檔沒有畫面可燒入');
		await expect(page3.locator('#completionBurninList .burnin-ass-btn')).toHaveCount(0);
		await ctx3.close();
	});

	test('F-04 dirty 三選一：取消／只下載已套用／全部套用後下載；Esc＋焦點歸還', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		// 改字未套用 → 捷徑下載跳三選一，列 dirty 檔名
		await page.locator('.editor-text').first().fill('改過的第一段');
		await page.locator('#btnDownloadShortcut').click();
		await expect(page.locator('#appDialog')).toBeVisible();
		await expect(page.locator('#appDialogText')).toContainText('t.mp4');
		await expect(page.locator('[data-dialog-choice="apply"]')).toBeFocused();
		// Esc＝取消，不下載、焦點歸還捷徑鈕
		await page.keyboard.press('Escape');
		await expect(page.locator('#appDialog')).toBeHidden();
		await expect(page.locator('#btnDownloadShortcut')).toBeFocused();
		// 只下載已套用版 → 舊內容
		await page.locator('#btnDownloadShortcut').click();
		const [dlOld] = await Promise.all([
			page.waitForEvent('download'),
			page.locator('[data-dialog-choice="applied-only"]').click(),
		]);
		expect(fs.readFileSync((await dlOld.path())!, 'utf8')).toContain('OLD-SRT');
		// 全部套用後下載 → 含新編輯，dirty 熄滅
		await page.locator('#btnDownloadShortcut').click();
		const [dlNew] = await Promise.all([
			page.waitForEvent('download'),
			page.locator('[data-dialog-choice="apply"]').click(),
		]);
		expect(fs.readFileSync((await dlNew.path())!, 'utf8')).toContain('改過的第一段');
		await expect(page.locator('#editorDirtyNote')).toBeHidden();
		await ctx.close();
	});

	test('F-05 批次逐檔燒入列＋完成區輸出資料夾列', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await exposeInternals(page, HOOKS);
		await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		await page.evaluate(() => {
			const T = (window as any).__t;
			for (const [id, name, type] of [[911, '甲.mp4', 'video/mp4'], [912, '乙.wav', 'audio/wav']] as const) {
				T.batchQueue.push({
					id, status: 'done', previewOpen: false, dlUrl: 'blob:x', dlFilename: name + '.srt', skippedCount: 0,
					file: new File(['x'], name, { type }),
					chunks: [{ timestamp: [0, 3], text: name + '字幕' }], reviewMarks: [],
				});
			}
			document.getElementById('batchSummary')?.classList.add('show');
			T.renderBatchQueue();
			T.renderRightRail();
		});
		// 批次每檔一列：影片有 ASS 鈕、音訊誠實一行
		await expect(page.locator('#batchBurninList .burnin-row')).toHaveCount(2);
		await expect(page.locator('#batchBurninList .burnin-ass-btn')).toHaveCount(1);
		await expect(page.locator('#batchBurninList .burnin-audio-note')).toHaveCount(1);
		await ctx.close();

		// 完成區輸出資料夾列：狀態＋選擇入口（補死按鈕），未選時儲存停用但選擇可用
		const ctx2 = await ctxWith(browser);
		const page2 = await ctx2.newPage();
		await setupReview(page2);
		await page2.locator('#btnDeclareComplete').click();
		await expect(page2.locator('#completionOutFolderPath')).toContainText('未指定');
		const pick = page2.locator('#btnPickOutFolderCompletion');
		await expect(pick).toBeVisible();
		// headless Chrome 支援 FSA → 選擇鈕可用；不支援時誠實 disabled＋title
		const pickState = await pick.evaluate((el: HTMLButtonElement) => ({ disabled: el.disabled, title: el.title }));
		if (pickState.disabled) expect(pickState.title).toContain('不支援');
		await expect(page2.locator('#btnSaveToFolder')).toBeDisabled();
		await ctx2.close();
	});

	test('F-06 手機 375：焦點卡可見無橫捲、dialog 全屏', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 375, 800);
		const page = await ctx.newPage();
		await setupReview(page);
		await expect(page.locator('.focus-card')).toBeVisible();
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
		expect(overflow).toBeLessThanOrEqual(1);
		await page.locator('#btnDeclareComplete').click();
		await page.locator('#btnBurninHelp').click();
		await expect(page.locator('#appDialog')).toBeVisible();
		const box = await page.locator('#appDialog').evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { w: r.width, h: r.height, iw: innerWidth, ih: innerHeight };
		});
		expect(box.w).toBeGreaterThanOrEqual(box.iw - 1);
		expect(box.h).toBeGreaterThanOrEqual(box.ih - 1);
		await page.keyboard.press('Escape');
		await expect(page.locator('#appDialog')).toBeHidden();
		await ctx.close();
	});
});
