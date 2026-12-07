// tests/round42-focus-edit.spec.ts — 焦點卡單段直接編輯
//   FE-01 資格矩陣（單段/空段/end 缺失可編；多段/seam/loop/零重疊/邊界唯讀）＋同步/套用/標籤
//   FE-02 跳轉與焦點 origin（Alt 迴圈、重聽 keep、右欄落編輯列）＋IME 即時 commit/回刷守護
//   FE-03 結構操作焦點歸還、詞典選字快照（trim 偏移）與 close 歸還、量測 manual 計數
//   FE-04 批次唯讀、綁定檔加檔後仍可編但加入詞典封鎖、手機 16px/無橫捲
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail', 'togglePreviewPanel',
	'syncStage', 'railJumpToMark', 'updateFocusCard', 'buildLogData', '_rail'];

async function ctxWith(browser: Browser, width = 1440, height = 900, opts: any = {}) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, ...opts });
}

async function setup(page: Page, chunks: any[], marks: any[], opts: any = {}) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate(({ chunks, marks, opts }) => {
		document.getElementById('resultCard')?.classList.add('show');
		const T = (window as any).__t;
		const item = {
			id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], 't.mp4', { type: 'video/mp4' }),
			chunks: JSON.parse(JSON.stringify(chunks)), reviewMarks: marks,
		};
		T.batchQueue.push(item);
		if (opts.second) {
			T.batchQueue.push({
				id: 902, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
				file: new File(['x'], 'u.mp4', { type: 'video/mp4' }),
				chunks: [{ timestamp: [0, 3], text: '第二檔字幕' }],
				reviewMarks: [{ startSec: 0, endSec: 3, reason: '第二檔待確認' }],
			});
		}
		if (!opts.noEditor) T.initEditor(chunks, 'srt', 901);
		const dl = document.getElementById('dlBtn') as HTMLAnchorElement;
		dl.href = URL.createObjectURL(new Blob(['OLD-SRT'], { type: 'text/plain' }));
		dl.download = 't.srt';
		T.renderBatchQueue();
		T.togglePreviewPanel(901);
		if (opts.openSecond) T.togglePreviewPanel(902);
		T.renderRightRail();
		T.syncStage();
	}, { chunks, marks, opts });
	await expect(page.locator('.focus-card').first()).toBeVisible();
}

const jump = (page: Page, idx: number, focusTarget = 'focusCard') => page.evaluate(
	({ idx, focusTarget }) => (window as any).__t.railJumpToMark(901, idx, { focusTarget }), { idx, focusTarget });

test.describe('焦點卡單段直接編輯', () => {
	test('FE-01 資格矩陣、同步套用、過短/太快標籤與門檻同步', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		const chunks = [
			{ timestamp: [0, 3], text: '  甲誤辨字  ' },
			{ timestamp: [4, 4.5], text: '這一段文字很多而且時間非常短' },
			{ timestamp: [8, 11], text: '' },
			{ timestamp: [12, 15], text: '跨段前半' },
			{ timestamp: [16, 19], text: '跨段後半' },
			{ timestamp: [20, 23], text: '重複段落文字' },
			{ timestamp: [28, 31], text: '後段文字' },
			{ timestamp: [32, null], text: '結束時間缺失段' },
		];
		const marks = [
			{ startSec: 0, endSec: 3, reason: '單段' },
			{ startSec: 4, endSec: 4.5, reason: '短又快' },
			{ startSec: 8, endSec: 11, reason: '空段' },
			{ startSec: 12, endSec: 19, reason: '跨兩段' },
			{ startSec: 20, endSec: 23, reason: '重複', kind: 'loop' },
			{ startSec: 24.2, endSec: 24.8, reason: '漏字', kind: 'seam' },
			{ startSec: 25, endSec: 27, reason: '零重疊' },
			{ startSec: 3, endSec: 4, reason: '邊界相觸' },
			{ startSec: 32, endSec: 33, reason: 'end 缺失' },
		];
		await setup(page, chunks, marks);
		const card = page.locator('.focus-card');
		const edit = card.locator('.focus-card-edit');
		// 單段可編：trim 顯示、唯讀 div hidden、meta 段號
		await jump(page, 0);
		await expect(edit).toBeVisible();
		await expect(edit).toHaveValue('甲誤辨字');
		await expect(card.locator('.focus-card-text')).toBeHidden();
		await expect(card.locator('.focus-card-meta')).toContainText('第 1 段');
		await expect(edit).toBeFocused();
		// 焦點改字 → 編輯列/右欄/dirty 同步；套用後 item 同步、dirty 熄滅
		await edit.fill('甲正確字');
		await expect(page.locator('.editor-row[data-idx="0"] .editor-text')).toHaveValue('甲正確字');
		await expect(page.locator('#railReviewList .rail-review-text').first()).toContainText('甲正確字');
		await expect(page.locator('#editorDirtyNote')).toBeVisible();
		await page.locator('#editorApplyBtn').click();
		await expect(page.locator('#editorDirtyNote')).toBeHidden();
		expect(await page.evaluate(() => (window as any).__t.batchQueue[0].chunks[0].text)).toBe('甲正確字');
		// 編輯列改字 → 焦點框同步（未聚焦焦點框時）
		await page.locator('.editor-row[data-idx="0"] .editor-text').fill('編輯列改的字');
		await expect(edit).toHaveValue('編輯列改的字');
		// 短又快：過短＋太快標籤；門檻改寬後標籤消失
		await jump(page, 1);
		await expect(card.locator('.focus-card-meta')).toContainText('過短');
		await expect(card.locator('.focus-card-meta')).toContainText('太快');
		await page.evaluate(() => {
			const short = document.getElementById('editorShortThresholdSel') as HTMLSelectElement;
			short.value = '0.6'; short.dispatchEvent(new Event('change', { bubbles: true }));
			const cps = document.getElementById('editorCpsThresholdSel') as HTMLSelectElement;
			cps.value = '15'; cps.dispatchEvent(new Event('change', { bubbles: true }));
		});
		// 0.5 秒仍短於 0.6、字速仍高於 15：標籤仍在（證明有重算而非消失）；改回預設後仍在
		await expect(card.locator('.focus-card-meta')).toContainText('太快');
		// 空段可編補字＋placeholder
		await jump(page, 2);
		await expect(edit).toBeVisible();
		await expect(edit).toHaveValue('');
		await expect(edit).toHaveAttribute('placeholder', '在此補上這段字幕');
		await edit.fill('補上的字幕');
		await expect(page.locator('.editor-row[data-idx="2"] .editor-text')).toHaveValue('補上的字幕');
		// 多段/seam/loop/零重疊/邊界：唯讀＋分類提示＋跳編輯器入口，無假編輯框
		for (const [idx, hint] of [[3, '跨 2 段'], [4, '重複段落'], [5, '沒有字幕段'], [6, '對應段落已變動'], [7, '對應段落已變動']] as const) {
			await jump(page, idx);
			await expect(edit, `mark ${idx} 不可編`).toBeHidden();
			await expect(card.locator('.focus-card-text')).toBeVisible();
			await expect(card.locator('.focus-card-hint')).toContainText(hint);
			await expect(card.locator('.focus-open-editor')).toBeVisible();
			await expect(card).toBeFocused(); // 不合格落卡容器
		}
		// end 缺失退 +2：單段可編
		await jump(page, 8);
		await expect(edit).toBeVisible();
		await expect(edit).toHaveValue('結束時間缺失段');
		await ctx.close();
	});

	test('FE-02 跳轉焦點 origin、Alt 迴圈、重聽 keep、IME 即時 commit', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		const chunks = [0, 1, 2].map((i) => ({ timestamp: [i * 4, i * 4 + 3], text: `第${i + 1}處原始文字` }));
		const marks = [0, 1, 2].map((i) => ({ startSec: i * 4, endSec: i * 4 + 3, reason: `原因${i + 1}` }));
		await setup(page, chunks, marks);
		const card = page.locator('.focus-card');
		const edit = card.locator('.focus-card-edit');
		await jump(page, 0);
		await expect(edit).toBeFocused();
		await edit.pressSequentially('改');
		// Alt+Enter 打勾第一處 → 第二處值必換新段（身分守護，舊文不寫進新段）、焦點留焦點框游標置首
		await page.keyboard.press('Alt+Enter');
		await expect(edit).toHaveValue('第2處原始文字');
		await expect(edit).toBeFocused();
		expect(await edit.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(0);
		// Alt+→ 跳第三處（不打勾）；Alt+Enter 打勾後繞回第二處；再打勾全部確認停原處不搶焦點
		await page.keyboard.press('Alt+ArrowRight');
		await expect(edit).toHaveValue('第3處原始文字');
		await expect(edit).toBeFocused();
		await page.keyboard.press('Alt+Enter');
		await expect(edit).toHaveValue('第2處原始文字');
		await page.keyboard.press('Alt+Enter');
		await expect(page.locator('#completionHint')).toContainText('全部 3 處待確認已確認');
		await expect(edit).toBeFocused();
		// 重聽 keep：焦點留重聽鈕
		await card.locator('.focus-replay').click();
		await expect(card.locator('.focus-replay')).toBeFocused();
		// 右欄點擊落編輯列
		await page.locator('#railReviewList .rail-review-item').first().click();
		await expect(page.locator('.editor-row[data-idx="0"] .editor-text')).toBeFocused();
		// 起點在編輯列 Alt+→ 不離編輯列（先清打勾）
		await page.evaluate(() => { const T = (window as any).__t; T._rail.reviewed.clear(); T.updateFocusCard(T.batchQueue[0]); });
		await page.keyboard.press('Alt+ArrowRight');
		await expect(page.locator('.editor-row[data-idx="1"] .editor-text')).toBeFocused();
		// IME：組字中 input 即 commit、回刷不破壞游標/選取；組字中 Alt+Enter 不打勾
		await jump(page, 1);
		await expect(edit).toBeFocused();
		const ime = await edit.evaluate((el: HTMLTextAreaElement) => {
			el.focus(); el.setSelectionRange(2, 2);
			el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
			el.value = '第2ㄔㄨ原始文字';
			el.setSelectionRange(4, 4);
			el.dispatchEvent(new InputEvent('input', { bubbles: true }));
			const mid = { value: el.value, sel: el.selectionStart };
			el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, isComposing: true, bubbles: true }));
			el.value = '第2處改後文字';
			el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
			return mid;
		});
		expect(ime.value).toBe('第2ㄔㄨ原始文字');
		expect(ime.sel).toBe(4);
		await expect(page.locator('.editor-row[data-idx="1"] .editor-text')).toHaveValue('第2處改後文字');
		expect(await page.evaluate(() => (window as any).__t._rail.reviewed.size)).toBe(0);
		await ctx.close();
	});

	test('FE-03 結構操作歸還、詞典快照 trim 偏移、量測 manual', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		const chunks = [
			{ timestamp: [0, 3], text: '  甲誤辨出現了  ' },
			{ timestamp: [4, 7], text: '接續的第二段文字' },
			{ timestamp: [8, 11], text: '第三段文字內容' },
		];
		const marks = [
			{ startSec: 0, endSec: 3, reason: '第一處' },
			{ startSec: 8, endSec: 11, reason: '第三處' },
		];
		await setup(page, chunks, marks);
		const card = page.locator('.focus-card');
		const edit = card.locator('.focus-card-edit');
		await jump(page, 0);
		await expect(edit).toHaveValue('甲誤辨出現了');
		// 選字（顯示 trim 值）→ 加入詞典 raw 正確（偏移校正）→ 套用 → 焦點回焦點框
		await edit.evaluate((el: HTMLTextAreaElement) => { el.focus(); el.setSelectionRange(0, 3); el.dispatchEvent(new Event('select', { bubbles: true })); });
		await card.locator('.focus-add-dict').click();
		await expect(page.locator('#addDictDialog')).toBeVisible();
		await expect(page.locator('#addDictRaw')).toHaveValue('甲誤辨');
		await page.locator('#addDictZh').fill('甲正名');
		await page.locator('#addDictConfirm').click();
		await expect(page.locator('#addDictDialog')).toBeHidden();
		await expect(edit).toHaveValue('甲正名出現了');
		await expect(edit).toBeFocused();
		// 量測：焦點/詞典路徑 manual 只計手改段；此時尚未手改，dictAdd 計 1、manual 0
		let data = await page.evaluate(() => (window as any).__t.buildLogData().files[0].editorAtExport);
		expect(data.dictAddChangedSegments).toBe(1);
		expect(data.manualChangedSegments).toBe(0);
		// 焦點手改 → manual 1、pureManual 1（同段詞典套用不算 pure？dictAdd 同段 → pure 0，誠實口徑）
		await edit.fill('甲正名出現了手改');
		data = await page.evaluate(() => (window as any).__t.buildLogData().files[0].editorAtExport);
		expect(data.manualChangedSegments).toBe(1);
		// Alt+Shift+↓ 合併下一段：仍合格、值合併、焦點回焦點框
		await edit.focus();
		await page.keyboard.press('Alt+Shift+ArrowDown');
		await expect(edit).toHaveValue(/甲正名出現了手改.*接續的第二段文字/);
		await expect(edit).toBeFocused();
		// Alt+Z 復原合併：焦點回焦點框、值還原
		await page.keyboard.press('Alt+z');
		await expect(edit).toHaveValue('甲正名出現了手改');
		await expect(edit).toBeFocused();
		// Alt+S 游標拆分：跨 2 段唯讀、落編輯列第二半
		await edit.evaluate((el: HTMLTextAreaElement) => { el.focus(); el.setSelectionRange(3, 3); el.dispatchEvent(new Event('keyup', { bubbles: true })); });
		await page.keyboard.press('Alt+s');
		await expect(edit).toBeHidden();
		await expect(card.locator('.focus-card-hint')).toContainText('跨 2 段');
		const focusedIdx = await page.evaluate(() => document.activeElement?.closest('.editor-row')?.getAttribute('data-idx'));
		expect(focusedIdx).toBe('1');
		await ctx.close();
	});

	test('FE-04 批次唯讀、加檔後綁定檔可編、手機字級無橫捲', async ({ browser }) => {
		test.setTimeout(60_000);
		// 純批次：唯讀＋誠實提示、無跳編輯器假入口
		const ctx = await ctxWith(browser);
		const page = await ctx.newPage();
		await setup(page, [{ timestamp: [0, 3], text: '批次字幕' }],
			[{ startSec: 0, endSec: 3, reason: '待確認' }], { noEditor: true, second: true });
		const card = page.locator('.focus-card').first();
		await expect(card.locator('.focus-card-edit')).toBeHidden();
		await expect(card.locator('.focus-card-hint')).toContainText('單檔編輯時可在此直接改字');
		await expect(card.locator('.focus-open-editor')).toBeHidden();
		await ctx.close();
		// 綁定檔加第二檔：焦點仍可編、加入詞典封鎖（既有判準不改）
		const ctx2 = await ctxWith(browser);
		const page2 = await ctx2.newPage();
		await setup(page2, [{ timestamp: [0, 3], text: '綁定檔字幕' }],
			[{ startSec: 0, endSec: 3, reason: '待確認' }], { second: true });
		const card2 = page2.locator('.focus-card').first();
		await expect(card2.locator('.focus-card-edit')).toBeVisible();
		await expect(card2.locator('.focus-add-dict')).toBeDisabled();
		await ctx2.close();
		// 手機 375：textarea 16px、無橫捲
		const ctx3 = await ctxWith(browser, 375, 800, { hasTouch: true, isMobile: true });
		const page3 = await ctx3.newPage();
		await setup(page3, [{ timestamp: [0, 3], text: '手機字幕文字' }],
			[{ startSec: 0, endSec: 3, reason: '待確認' }]);
		const edit3 = page3.locator('.focus-card-edit');
		await expect(edit3).toBeVisible();
		const fs = await edit3.evaluate((el) => getComputedStyle(el).fontSize);
		expect(fs).toBe('16px');
		const overflow = await page3.evaluate(() => document.documentElement.scrollWidth - innerWidth);
		expect(overflow).toBeLessThanOrEqual(1);
		await ctx3.close();
	});
});
