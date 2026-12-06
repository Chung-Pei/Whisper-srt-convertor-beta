// tests/round31-mustfix-b.spec.ts — 必修 B 批次正確性
//   B-01 假已儲存：部分未存入時右欄誠實計數、佇列下載退路、右欄資料夾真值、批次燒入文案無死指示
//   B-02 錄製閘門簽名重算：字幕尾時長變長後錄製鈕 disabled＋原因（兩份燒入列同步）
//   B-03 存資料夾格式：畫面格式改 ASS 後仍依內容格式 SRT 寫 .srt；停用原因 title
//   B-04 四寬度批次完成區無橫捲
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['batchQueue', 'renderBatchQueue', 'renderRightRail', 'initEditor', 'syncOutFolderUi', 'renderCompletionBurnin'];

async function openPage(browser: Browser, width = 1440) {
	const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 900 } });
	const page = await ctx.newPage();
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	return { ctx, page };
}

async function setupBatch(page: Page) {
	await page.evaluate(() => {
		const T = (window as any).__t;
		T.evalIn("outFolderHandle = { name: 'OutDir' }");
		const mk = (id: number, name: string, saved: boolean) => ({
			id, status: 'done', previewOpen: false, skippedCount: 0,
			dlUrl: URL.createObjectURL(new Blob([name + '-SRT'])),
			dlFilename: name + '.srt', savedToFolder: saved,
			file: new File(['x'], name + '.mp4', { type: 'video/mp4' }),
			chunks: [{ timestamp: [0, 3], text: name + '字幕' }], reviewMarks: [],
		});
		T.batchQueue.push(mk(921, '甲', true), mk(922, '乙', false));
		document.getElementById('batchSummary')?.classList.add('show');
		T.syncOutFolderUi();
		T.renderBatchQueue();
		T.renderRightRail();
	});
}

test.describe('必修 B 批次正確性', () => {
	test('B-01 部分未存入：誠實計數＋下載退路＋右欄真值＋無死指示', async ({ browser }) => {
		test.setTimeout(60_000);
		const { ctx, page } = await openPage(browser);
		await setupBatch(page);
		await expect(page.locator('#railExportBtns')).toContainText('已自動儲存 1 個');
		await expect(page.locator('#railExportBtns')).toContainText('另 1 個未存入');
		await expect(page.locator('#railExportBtns')).not.toContainText('按「完成編輯」後');
		await expect(page.locator('#railExportBtns')).toContainText('批次完成區已逐檔列出');
		await expect(page.locator('#batchCompletionZone')).toContainText('批次沒有「完成編輯」宣告步驟');
		// 未存入那檔佇列有下載錨點，已存入的沒有
		await expect(page.locator('.batch-item a[download]')).toHaveCount(1);
		await expect(page.locator('.batch-item a[download]')).toHaveAttribute('download', '乙.srt');
		// 右欄設定摘要資料夾讀 handle 真值
		await expect(page.locator('#railSumOutputDetail')).toContainText('資料夾：OutDir/');
		await ctx.close();
	});

	test('B-02 錄製閘門簽名重算（兩份列同步）', async ({ browser }) => {
		test.setTimeout(60_000);
		const { ctx, page } = await openPage(browser);
		await setupBatch(page);
		await expect(page.locator('#batchBurninList .burnin-record-btn')).toHaveCount(2);
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.batchQueue[0].chunks = [{ timestamp: [0, 3600], text: '長片' }];
			T.renderCompletionBurnin();
		});
		const batchBtn = page.locator('#batchBurninList .burnin-row').first().locator('.burnin-record-btn');
		const singleBtn = page.locator('#completionBurninList .burnin-row').first().locator('.burnin-record-btn');
		await expect(batchBtn).toBeDisabled();
		await expect(singleBtn).toBeDisabled();
		await expect(page.locator('#batchBurninList .burnin-row').first().locator('.burnin-record-note')).toContainText('較長');
		await ctx.close();
	});

	test('B-03 存資料夾依內容格式寫副檔名；停用原因', async ({ browser }) => {
		test.setTimeout(60_000);
		const { ctx, page } = await openPage(browser);
		await page.evaluate(() => {
			const T = (window as any).__t;
			document.getElementById('resultCard')?.classList.add('show');
			T.batchQueue.push({
				id: 931, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
				file: new File(['x'], 't.mp4', { type: 'video/mp4' }),
				chunks: [{ timestamp: [0, 3], text: '字幕' }], reviewMarks: [],
			});
			T.initEditor([{ timestamp: [0, 3], text: '字幕' }], 'srt', 931);
			T.evalIn("outputContent = 'SRT-CONTENT'");
			(document.getElementById('outFormat') as HTMLSelectElement).value = 'ass'; // 畫面改格式
			const dl = document.getElementById('dlBtn') as HTMLAnchorElement;
			dl.download = 't.srt';
			(window as any).__saved = null;
			T.evalIn(`outFolderHandle = { name: 'OutDir', getFileHandle: async (name) => ({
				createWritable: async () => ({
					write: async (blob) => { window.__saved = { name, text: await blob.text() }; },
					close: async () => {}, abort: async () => {},
				}) }) }`);
			T.syncOutFolderUi();
			T.renderRightRail();
		});
		await page.evaluate(() => (document.getElementById('btnSaveToFolder') as HTMLButtonElement).click()); // 完成區未宣告時按鈕隱藏，直接觸發 handler
		await page.waitForFunction(() => !!(window as any).__saved);
		const saved = await page.evaluate(() => (window as any).__saved);
		expect(saved.name).toBe('t.srt');
		expect(saved.text).toBe('SRT-CONTENT');
		// 清除資料夾後儲存鈕 disabled 且 title 說明原因，右欄鏡像同 title
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.evalIn('outFolderHandle = null');
			T.syncOutFolderUi();
			T.renderRightRail();
		});
		await expect(page.locator('#btnSaveToFolder')).toBeDisabled();
		await expect(page.locator('#btnSaveToFolder')).toHaveAttribute('title', /先在上方選擇輸出資料夾/);
		await ctx.close();
	});

	test('B-04 四寬度批次完成區無橫捲', async ({ browser }) => {
		test.setTimeout(90_000);
		for (const width of [375, 768, 1024, 1440]) {
			const { ctx, page } = await openPage(browser, width);
			await setupBatch(page);
			await expect(page.locator('#batchSummary')).toBeVisible();
			const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
			expect(overflow, `width ${width}`).toBeLessThanOrEqual(1);
			await ctx.close();
		}
	});
});
