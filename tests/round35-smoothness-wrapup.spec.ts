// tests/round35-smoothness-wrapup.spec.ts — 順暢度收尾核心（R1–R5、R7、R8）
//   W-01 預覽內序 media<focus<collapse；W-02 完成區返回＋backToEdit 焦點
//   W-03 下一支混合標示＋done2 右欄不誤切＋純批次不回歸；W-04 展開設定佇列列入口
//   W-05 右欄空狀態隱藏＋railLive 常駐；W-06 套用鈕已套用文案不 disabled
//   W-07 批次檔名提示；W-08 四寬度＋1366 無橫捲
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail', 'togglePreviewPanel', 'syncStage'];

async function ctxWith(browser: Browser, width = 1440, height = 900) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height } });
}

async function setupReview(page: Page, marks = true) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate((withMarks) => {
		document.getElementById('resultCard')?.classList.add('show');
		const T = (window as any).__t;
		const chunks = Array.from({ length: 30 }, (_, i) => ({
			timestamp: [i * 4, i * 4 + 3], text: `第${i + 1}段辨識文字內容`,
		}));
		const item = {
			id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], 't.mp4', { type: 'video/mp4' }),
			chunks: JSON.parse(JSON.stringify(chunks)),
			reviewMarks: withMarks ? [
				{ startSec: 40, endSec: 43, reason: '這段可能漏字' },
				{ startSec: 84, endSec: 87, reason: '這句字太多、時間太短' },
			] : [],
		};
		T.batchQueue.push(item);
		T.initEditor(chunks, 'srt', 901);
		const dl = document.getElementById('dlBtn') as HTMLAnchorElement;
		dl.href = URL.createObjectURL(new Blob(['OLD-SRT'], { type: 'text/plain' }));
		dl.download = 't.srt';
		T.renderBatchQueue();
		T.togglePreviewPanel(901);
		T.renderRightRail();
	}, marks);
	await expect(page.locator('#editorToolbar')).toBeVisible();
	await expect(page.locator('.preview-media-wrap')).toBeVisible();
}

test.describe('順暢度收尾核心', () => {
	test('W-01 預覽內序：播放器→焦點卡→收合列', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		const order = await page.evaluate(() => {
			const media = document.querySelector('.preview-media-wrap')!;
			const focus = document.querySelector('.focus-card')!;
			const collapse = document.querySelector('.preview-collapse-row')!;
			const toolbar = document.getElementById('editorToolbar')!;
			const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
			return { mf: before(media, focus), fc: before(focus, collapse), ct: before(collapse, toolbar) };
		});
		expect(order).toEqual({ mf: true, fc: true, ct: true });
		await expect(page.locator('.focus-card')).toBeVisible();
		await ctx.close();
	});

	test('W-02 完成區返回路徑＋backToEdit 焦點同屏', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		// 未宣告：返回鈕皆 hidden
		await expect(page.locator('.btn-return-completion')).toBeHidden();
		await expect(page.locator('#btnReturnCompletionFromLog')).toBeHidden();
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('#completionZone')).toBeVisible();
		// 外觀路徑：捲去預覽後返回鈕可見，點返回焦點落完成區標題
		await page.locator('#btnCompletionAppearance').click();
		await expect(page.locator('.btn-return-completion')).toBeVisible();
		await page.locator('.btn-return-completion').click();
		await expect(page.locator('#completionZoneTitle')).toBeFocused();
		await page.waitForTimeout(500);
		await expect(page.locator('#completionZone')).toBeInViewport();
		// log 路徑：查看紀錄後返回鈕可見且取得焦點，點返回回完成區
		await page.locator('#btnCompletionViewLog').click();
		await expect(page.locator('#btnReturnCompletionFromLog')).toBeVisible();
		await expect(page.locator('#btnReturnCompletionFromLog')).toBeFocused();
		await page.locator('#btnReturnCompletionFromLog').click();
		await expect(page.locator('#completionZoneTitle')).toBeFocused();
		// 返回編輯：焦點落工具列首個控件，不落宣告鈕
		await page.locator('#btnBackToEdit').click();
		await expect(page.locator('#completionZone')).toBeHidden();
		await expect(page.locator('#editorEndTime')).toBeFocused();
		await ctx.close();
	});

	test('W-03 下一支混合標示＋done2 右欄不誤切批次文案', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('#btnCompletionNextFile')).toBeVisible();
		await expect(page.locator('#completionNextNote')).toContainText('保留這一支在佇列');
		// 注入下一支 pending：混合提示出現
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.batchQueue.push({ id: 902, status: 'pending', file: new File(['y'], 'next.mp4', { type: 'video/mp4' }) });
			T.renderBatchQueue(); T.renderRightRail();
		});
		await expect(page.locator('#queueMixedNote')).toBeVisible();
		await expect(page.locator('#queueMixedNote')).toContainText('已加入下一支');
		await expect(page.locator('#queueMixedNote')).toContainText('沿用各檔檔名');
		// 下一支跑完（done2、編輯器綁 902）：右欄走編輯分支、不出現批次改字文案、ZIP 保留
		await page.evaluate(() => {
			const T = (window as any).__t;
			const chunks = Array.from({ length: 10 }, (_, i) => ({ timestamp: [i * 4, i * 4 + 3], text: `下一支第${i + 1}段` }));
			const next = T.batchQueue.find((i: any) => i.id === 902);
			next.status = 'done'; next.chunks = JSON.parse(JSON.stringify(chunks)); next.reviewMarks = [];
			next.dlUrl = URL.createObjectURL(new Blob(['NEXT'], { type: 'text/plain' })); next.dlFilename = 'next.srt';
			const first = T.batchQueue.find((i: any) => i.id === 901);
			first.dlUrl = URL.createObjectURL(new Blob(['OLD'], { type: 'text/plain' })); first.dlFilename = 't.srt';
			T.initEditor(chunks, 'srt', 902);
			T.renderBatchQueue(); T.renderRightRail();
		});
		await expect(page.locator('#queueMixedNote')).toBeHidden();
		await expect(page.locator('#railExportBtns')).toContainText('目前編輯的是「next.mp4」');
		await expect(page.locator('#railExportBtns')).not.toContainText('改字請走單檔');
		await expect(page.locator('#railExportBtns')).toContainText('全部打包下載 ZIP（2 個字幕）');
		await ctx.close();

		// 純批次（無編輯器）不回歸：仍是批次文案
		const ctx2 = await ctxWith(browser);
		const page2 = await ctx2.newPage();
		await exposeInternals(page2, HOOKS);
		await page2.goto(BASE_URL);
		await page2.waitForFunction(() => !!(window as any).__t);
		await page2.evaluate(() => {
			const T = (window as any).__t;
			for (const id of [911, 912]) {
				T.batchQueue.push({
					id, status: 'done', previewOpen: false, skippedCount: 0,
					file: new File(['x'], `b${id}.mp4`, { type: 'video/mp4' }),
					chunks: [{ timestamp: [0, 3], text: '批次段落' }], reviewMarks: [],
					dlUrl: URL.createObjectURL(new Blob(['B'], { type: 'text/plain' })), dlFilename: `b${id}.srt`,
				});
			}
			T.renderBatchQueue(); T.renderRightRail();
		});
		await expect(page2.locator('#railExportBtns')).toContainText('批次完成區已逐檔列出');
		await ctx2.close();
	});

	test('W-04 展開設定佇列列入口：同步、捲動、重置', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		// prep：入口 hidden
		await page.goto(BASE_URL);
		await expect(page.locator('#btnStageSettingsToggleTop')).toBeHidden();
		await setupReview(page);
		const top = page.locator('#btnStageSettingsToggleTop');
		await expect(top).toBeVisible();
		await expect(top).toHaveText('展開設定');
		await top.click();
		await expect(top).toHaveText('收合設定');
		await expect(top).toHaveAttribute('aria-expanded', 'true');
		await expect(page.locator('#btnStageSettingsToggle')).toHaveText('收合設定');
		await expect(page.locator('#btnStageSettingsToggle')).toHaveAttribute('aria-expanded', 'true');
		await page.waitForTimeout(600);
		await expect(page.locator('.model-folder-panel').first()).toBeInViewport();
		// 收合：兩鈕還原
		await top.click();
		await expect(top).toHaveText('展開設定');
		await expect(page.locator('#btnStageSettingsToggle')).toHaveText('展開設定');
		// 展開後離開 review 重置
		await top.click();
		await expect(top).toHaveText('收合設定');
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.batchQueue.length = 0;
			T.renderRightRail();
		});
		await expect(top).toHaveText('展開設定');
		await expect(top).toHaveAttribute('aria-expanded', 'false');
		await ctx.close();
	});

	test('W-05 右欄空狀態隱藏＋railLive 常駐＋review 無標記誠實句', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await page.goto(BASE_URL);
		await expect(page.locator('#railReviewCell')).toBeHidden();
		await expect(page.locator('#railSegNavCell')).toBeHidden();
		await expect(page.locator('#railStatusCell')).toBeVisible();
		const liveOk = await page.evaluate(() => {
			const live = document.getElementById('railLive')!;
			return !live.closest('[hidden]') && live.closest('#railStatusCell') != null;
		});
		expect(liveOk).toBe(true);
		await ctx.close();

		// 有標記：兩格出現
		const ctx2 = await ctxWith(browser);
		const page2 = await ctx2.newPage();
		await setupReview(page2);
		await expect(page2.locator('#railReviewCell')).toBeVisible();
		await expect(page2.locator('#railSegNavCell')).toBeVisible();
		await ctx2.close();

		// review 無標記：待確認格保留誠實句
		const ctx3 = await ctxWith(browser);
		const page3 = await ctx3.newPage();
		await setupReview(page3, false);
		await expect(page3.locator('#railReviewCell')).toBeVisible();
		await expect(page3.locator('#railReviewList')).toContainText('沒有發現可疑段落');
		await ctx3.close();
	});

	test('W-06 套用鈕：已套用文案不 disabled、改字變未套用、套用後還原', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setupReview(page);
		const apply = page.locator('#editorApplyBtn');
		await expect(apply).toContainText('✓ 已套用（再按一次重新產生輸出）');
		await expect(apply).toBeEnabled();
		await page.locator('.editor-text').first().fill('改過的第一段文字');
		await expect(apply).toContainText('有未套用的編輯');
		await apply.click();
		await expect(apply).toContainText('✓ 已套用');
		await expect(apply).toBeEnabled();
		await ctx.close();
	});

	test('W-07 批次檔名提示出現/消失＋右欄摘要同步', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await page.goto(BASE_URL);
		await page.locator('#outFilename').fill('myname');
		await expect(page.locator('#outFilenameBatchHint')).toBeHidden();
		await page.setInputFiles('#fileInput', [
			{ name: 'a.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') },
			{ name: 'b.mp4', mimeType: 'video/mp4', buffer: Buffer.from('y') },
		]);
		await expect(page.locator('#outFilenameBatchHint')).toBeVisible();
		await expect(page.locator('#outFilenameBatchHint')).toContainText('多檔時沿用各檔檔名，此欄只用於單檔');
		await expect(page.locator('#railSumOutputVal')).toContainText('沿用各檔檔名（多檔）');
		await page.locator('.batch-item-rm').first().click();
		await expect(page.locator('#outFilenameBatchHint')).toBeHidden();
		await expect(page.locator('#railSumOutputVal')).toContainText('myname');
		await ctx.close();
	});

	test('W-08 四寬度＋1366 無橫捲（含完成區三鈕）', async ({ browser }) => {
		test.setTimeout(120_000);
		for (const width of [375, 768, 1024, 1366, 1440]) {
			const ctx = await ctxWith(browser, width, 900);
			const page = await ctx.newPage();
			await setupReview(page);
			await page.locator('#btnDeclareComplete').click();
			await expect(page.locator('#btnCompletionNextFile')).toBeVisible();
			const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
			expect(overflow, `寬度 ${width} 橫捲溢出 ${overflow}px`).toBeLessThanOrEqual(1);
			await ctx.close();
		}
	});
});
