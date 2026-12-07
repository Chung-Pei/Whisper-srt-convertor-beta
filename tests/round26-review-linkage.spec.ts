// tests/round26-review-linkage.spec.ts — 小 PR「核對連動＋操作列不遮右欄」
//   L-01 左右清單顯示辨識文字（時間＋文字＋原因）；seam 誠實顯示無字幕；未套用編輯即時反映
//   L-02 左欄點擊連動編輯器（目前段／焦點／畫面落點在編輯器列，捲動不打架）
//   L-03 編輯器常駐標記（琥珀＋待確認標籤）；打勾轉 ✓ 已確認淡標籤；多標記重疊判定；與目前段疊加
//   L-04 合併後標記仍在；打勾後重繪（renderBatchQueue／renderRightRail）三處標記還在；undo 後仍在
//   L-05 批次誠實：文字顯示＋分組、無編輯器、左欄點擊跳預覽、打勾淡化同步
//   L-06 假 Worker 主流程：單檔完成 → 清單有文字、編輯器有標記、右欄跳轉聚焦
//   L-07 操作列不遮右欄：桌面操作列只佔左欄、右欄 max-height＋自己的捲軸、捲到底留白足夠
//   L-08 左欄清單桌面收合／手機展開；五寬度無橫捲；按鈕 ≥44px；新文字深淺主題對比 ≥4.5:1
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, installScriptedWorker, BASE_URL, type Seg } from './harness';
import { setToggles, downloadText } from './helpers';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail',
	'togglePreviewPanel', 'reviewMarkText', 'editorMarkStateForChunk'];

function wav(sec: number): Buffer {
	const n = 16000 * sec, b = Buffer.alloc(44 + n * 2);
	b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
	b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
	for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), 44 + i * 2);
	return b;
}
const HSEGS: Seg[] = [
	[{ text: '抗體的結構，抗體的功能', timestamp: [1, 4] }, { text: '今天講補體', timestamp: [4.5, 6] }, { text: '〔音樂〕', timestamp: [7, 8] },
	 { text: '補體系統有三條路徑', timestamp: [9, 11] }, { text: '然後我們看下一張', timestamp: [13.5, 15] }],
	[{ text: '好那我們繼續', timestamp: [10, 12] }, { text: '最後一句', timestamp: [24, 26] }],
];
const OFF = ['tog_vad', 'tog_uvr', 'tog_diarization', 'tog_merge', 'tog_split', 'tog_mindur', 'tog_overlap', 'tog_hallucination'];

async function ctxWith(browser: Browser, width: number, height: number, dsf = 1) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, deviceScaleFactor: dsf });
}

/** 單檔核對情境：4 段、4 個標記（一般／seam／同段雙標記），編輯器＋預覽＋右欄都渲染好。 */
async function setupSingle(page: Page) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate(() => {
		document.getElementById('resultCard')?.classList.add('show');
		const T = (window as any).__t;
		const chunks = [
			{ timestamp: [0, 3], text: '第一段辨識文字' },
			{ timestamp: [3.5, 6], text: '第二段可疑文字內容' },
			{ timestamp: [7, 9], text: '第三段文字' },
			{ timestamp: [20, 23], text: '第四段文字' },
		];
		const item = {
			id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], 't.wav', { type: 'audio/wav' }),
			chunks: JSON.parse(JSON.stringify(chunks)),
			reviewMarks: [
				{ startSec: 3.5, endSec: 6, reason: '這句字太多、時間太短' },
				{ startSec: 10, endSec: 18, reason: '這附近有一段沒有字幕，可能漏字，建議重聽', kind: 'seam' },
				{ startSec: 20, endSec: 23, reason: '套話或孤立短句' },
				{ startSec: 20.5, endSec: 22.5, reason: '這句字太多、時間太短' },
			],
		};
		T.batchQueue.push(item);
		T.initEditor(chunks, 'srt', 901);
		T.renderBatchQueue();
		T.togglePreviewPanel(901);
		T.renderRightRail();
	});
	await expect(page.locator('#railReviewList .rail-review-item')).toHaveCount(4);
}

test.describe('核對連動＋操作列不遮右欄', () => {
	test('L-01 左右清單顯示辨識文字；seam 誠實顯示；未套用編輯即時反映', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 800, 900); // PR-B：左清單桌機單檔退場，左欄行為在 <1024 驗
		const page = await ctx.newPage();
		await setupSingle(page);
		// 右欄：時間＋文字＋原因三層，seam 誠實顯示無字幕文案
		await expect(page.locator('#railReviewList .rail-review-text').nth(0)).toHaveText('第二段可疑文字內容');
		await expect(page.locator('#railReviewList .rail-review-text').nth(1)).toHaveText('（這段時間沒有辨識出字幕）');
		await expect(page.locator('#railReviewList .rail-review-item').nth(0)).toContainText('這句字太多、時間太短');
		expect(await page.locator('#railReviewList .rail-review-item').nth(0).getAttribute('title')).toBe('第二段可疑文字內容');
		// 純函式：seam 不拿鄰段文字冒充
		const seamText = await page.evaluate(() => {
			const T = (window as any).__t;
			const item = T.batchQueue.find((i: any) => i.id === 901);
			return T.reviewMarkText(item, item.reviewMarks[1]);
		});
		expect(seamText).toBe('');
		// 左欄：桌面預設收合，展開後文字與右欄一致
		await page.locator('.preview-review-title').click();
		await expect(page.locator('.preview-review-text').nth(0)).toHaveText('第二段可疑文字內容');
		await expect(page.locator('.preview-review-text').nth(1)).toHaveText('（這段時間沒有辨識出字幕）');
		// 未套用編輯即時反映：改編輯器第二段文字（不按套用），左右清單跟著變
		await page.locator('.editor-text').nth(1).fill('改過的第二段文字');
		await expect(page.locator('#railReviewList .rail-review-text').nth(0)).toHaveText('改過的第二段文字');
		await expect(page.locator('.preview-review-text').nth(0)).toHaveText('改過的第二段文字');
		await ctx.close();
	});

	test('L-02 左欄點擊連動編輯器：目前段／焦點／畫面落點', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 800, 900); // PR-B：左欄點擊在左清單保留寬度驗
		const page = await ctx.newPage();
		await setupSingle(page);
		await page.locator('.preview-review-title').click();
		// 第一步骨架：跳轉只捲清單內部、不捲整頁——先捲到編輯位置再點，scrollY 應不變
		await page.evaluate(() => { const m = document.querySelector('.preview-media-wrap')!; scrollTo(0, m.getBoundingClientRect().top + scrollY); }); // 媒體頂精確對齊（夾層 M5 已對齊不捲）
		const y0 = await page.evaluate(() => scrollY);
		await page.locator('.preview-review-item').nth(0).click();
		await expect(page.locator('#editorCurrentInfo')).toContainText('第 2／4 段');
		await expect(page.locator('#railLive')).toContainText('已跳到第 2 段');
		const focusedIdx = await page.evaluate(() =>
			Number((document.activeElement as HTMLElement)?.closest('.editor-row')?.getAttribute('data-idx')));
		expect(focusedIdx).toBe(1);
		// 捲動不打架：等捲動結束後，編輯器該列仍在畫面內（沒有被預覽面板拉走）
		await page.waitForTimeout(800);
		expect(Math.abs(await page.evaluate(() => scrollY) - y0)).toBeLessThanOrEqual(2);
		const rowBox = (await page.locator('.editor-row').nth(1).boundingBox())!;
		// 第一步骨架：跳轉不捲整頁，該列在編輯器清單可視範圍內且與播放器同屏（左清單展開時列底可略超視窗底）
		expect(rowBox.y).toBeGreaterThanOrEqual(0);
		// PR-B 左欄行為在 800px 驗：該列在編輯器清單可視範圍內（清單本身可能在視窗下半）
		const listBox = (await page.locator('#editorList').boundingBox())!;
		expect(rowBox.y).toBeGreaterThanOrEqual(listBox.y - 1);
		expect(rowBox.y).toBeLessThan(listBox.y + listBox.height);
		const mediaBox = (await page.locator('.preview-media-wrap').boundingBox())!;
		expect(mediaBox.y).toBeGreaterThanOrEqual(-1); // 次像素容差
		expect(mediaBox.y).toBeLessThan(900);
		await ctx.close();
	});

	test('L-03 常駐標記與打勾轉換；多標記重疊；與目前段疊加', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await setupSingle(page);
		await expect(page.locator('details.preview-review')).toBeHidden(); // PR-B 桌機退場，打勾同步仍更新 DOM
		// 未確認：琥珀 class＋「待確認」標籤；無標記段不顯示標籤
		await expect(page.locator('.editor-row').nth(1)).toHaveClass(/editor-row--mark-unconfirmed/);
		await expect(page.locator('.editor-row').nth(1).locator('.editor-mark-label')).toHaveText('待確認');
		await expect(page.locator('.editor-row').nth(1).locator('.editor-mark-label')).toBeVisible();
		await expect(page.locator('.editor-row').nth(0).locator('.editor-mark-label')).toBeHidden();
		await expect(page.locator('.editor-row').nth(2).locator('.editor-mark-label')).toBeHidden();
		// 目前段＋未確認疊加：兩種 class 同時存在
		await page.locator('.editor-text').nth(1).click();
		await expect(page.locator('.editor-row').nth(1)).toHaveClass(/editor-row--current/);
		await expect(page.locator('.editor-row').nth(1)).toHaveClass(/editor-row--mark-unconfirmed/);
		// 打勾 → 底色消失、保留 ✓ 已確認淡標籤；左右清單同步淡化
		await page.locator('#railReviewList .rail-review-check input').nth(0).check();
		await expect(page.locator('.editor-row').nth(1)).toHaveClass(/editor-row--mark-confirmed/);
		await expect(page.locator('.editor-row').nth(1)).not.toHaveClass(/editor-row--mark-unconfirmed/);
		await expect(page.locator('.editor-row').nth(1).locator('.editor-mark-label')).toHaveText('✓ 已確認');
		await expect(page.locator('.editor-row').nth(1).locator('.editor-mark-label')).toBeVisible();
		const bg = await page.locator('.editor-row').nth(1).evaluate((el) => getComputedStyle(el).backgroundColor);
		expect(bg).not.toContain('250, 204, 21');
		await expect(page.locator('.preview-review-item').nth(0)).toHaveClass(/reviewed/);
		await expect(page.locator('#railReviewList .rail-review-row').nth(0)).toHaveClass(/reviewed/);
		// 取消打勾 → 回到未確認三處同步
		await page.locator('#railReviewList .rail-review-check input').nth(0).uncheck();
		await expect(page.locator('.editor-row').nth(1)).toHaveClass(/editor-row--mark-unconfirmed/);
		await expect(page.locator('.preview-review-item').nth(0)).not.toHaveClass(/reviewed/);
		// 多標記涵蓋同一段：只打勾一個仍未確認，兩個都打勾才轉已確認
		await page.locator('#railReviewList .rail-review-check input').nth(2).check();
		await expect(page.locator('.editor-row').nth(3)).toHaveClass(/editor-row--mark-unconfirmed/);
		await page.locator('#railReviewList .rail-review-check input').nth(3).check();
		await expect(page.locator('.editor-row').nth(3)).toHaveClass(/editor-row--mark-confirmed/);
		await expect(page.locator('.editor-row').nth(3).locator('.editor-mark-label')).toHaveText('✓ 已確認');
		await ctx.close();
	});

	test('L-04 合併後標記仍在；打勾後重繪三處還在；undo 後仍在', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await setupSingle(page);
		// 合併第二＋第三段，合併後該列仍是未確認常駐標記（時間型標記不因索引位移失效）
		await page.locator('.editor-text').nth(1).click();
		await page.locator('#editorMergeDownBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(3);
		await expect(page.locator('.editor-row').nth(1)).toHaveClass(/editor-row--mark-unconfirmed/);
		await expect(page.locator('.editor-row').nth(1).locator('.editor-mark-label')).toHaveText('待確認');
		// 打勾後強制重繪批次列表＋右欄，三處標記都還在
		await page.locator('#railReviewList .rail-review-check input').nth(0).check();
		await expect(page.locator('.editor-row').nth(1).locator('.editor-mark-label')).toHaveText('✓ 已確認');
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.renderBatchQueue();
			T.renderRightRail();
		});
		await expect(page.locator('.preview-review-item').nth(0)).toHaveClass(/reviewed/);
		await expect(page.locator('#railReviewList .rail-review-check input').nth(0)).toBeChecked();
		await expect(page.locator('.editor-row').nth(1).locator('.editor-mark-label')).toHaveText('✓ 已確認');
		// undo 合併後標記狀態仍正確
		await page.locator('#editorUndoBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(4);
		await expect(page.locator('.editor-row').nth(1).locator('.editor-mark-label')).toHaveText('✓ 已確認');
		await ctx.close();
	});

	test('L-05 批次誠實：文字＋分組、無編輯器、左欄跳預覽、打勾淡化', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await exposeInternals(page, HOOKS);
		await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		await page.evaluate(() => {
			const T = (window as any).__t;
			const mk = (id: number, name: string, text: string) => ({
				id, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
				file: new File(['x'], name, { type: 'audio/wav' }),
				chunks: [{ timestamp: [0, 3], text }],
				reviewMarks: [{ startSec: 0, endSec: 3, reason: '套話或孤立短句' }],
			});
			T.batchQueue.push(mk(902, 'a.wav', '甲檔辨識文字'), mk(903, 'b.wav', '乙檔辨識文字'));
			T.renderBatchQueue();
			T.togglePreviewPanel(902);
			T.renderRightRail();
		});
		await expect(page.locator('#editorToolbar')).toBeHidden();
		await expect(page.locator('#railSegNavBody')).toContainText('批次模式沒有字幕編輯器');
		await expect(page.locator('#railReviewList .rail-review-group')).toHaveCount(2);
		await expect(page.locator('#railReviewList .rail-review-text').nth(0)).toHaveText('甲檔辨識文字');
		await expect(page.locator('#railReviewList .rail-review-text').nth(1)).toHaveText('乙檔辨識文字');
		// 左欄點擊：批次維持跳預覽面板（播報寫明），不假裝能改字
		await page.locator('.item-preview-panel[data-id="902"] .preview-review-title').click();
		await expect(page.locator('.item-preview-panel[data-id="902"] .preview-review-text')).toHaveText('甲檔辨識文字');
		await page.locator('.item-preview-panel[data-id="902"] .preview-review-item').click();
		await expect(page.locator('#railLive')).toContainText('已跳到 a.wav 的預覽');
		// 打勾淡化同步到左欄
		await page.locator('#railReviewList .rail-review-check input').nth(0).check();
		await expect(page.locator('.item-preview-panel[data-id="902"] .preview-review-item')).toHaveClass(/reviewed/);
		await ctx.close();
	});

	test('L-06 假 Worker 主流程：清單有文字、編輯器有標記、跳轉聚焦', async ({ browser }) => {
		test.setTimeout(120_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await installScriptedWorker(page, { segments: HSEGS });
		await page.goto(BASE_URL);
		await page.locator('.model-btn[data-model="Xenova/whisper-base"]').click();
		await setToggles(page, [], OFF);
		await page.locator('#fileInput').setInputFiles({ name: 'one.wav', mimeType: 'audio/wav', buffer: wav(50) });
		await page.locator('#startBtn').click();
		await expect(page.locator('.batch-item.done')).toHaveCount(1, { timeout: 60_000 });
		await expect(page.locator('#editorToolbar')).toBeVisible();
		const railTexts = await page.locator('#railReviewList .rail-review-text').allInnerTexts();
		expect(railTexts.length).toBeGreaterThan(0);
		expect(railTexts.every((t) => t.trim().length > 0)).toBe(true);
		await expect(page.locator('.editor-mark-label:visible').first()).toBeVisible();
		await page.locator('#railReviewList .rail-review-item').first().click();
		const focused = await page.evaluate(() =>
			(document.activeElement as HTMLElement)?.classList.contains('editor-text'));
		expect(focused).toBe(true);
		const srt = await downloadText(page);
		expect(srt).toContain('抗體的結構');
		await ctx.close();
	});

	test('L-07 操作列不遮右欄；右欄自己的捲軸；捲到底留白足夠', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await page.goto(BASE_URL);
		// 準備階段：操作列右緣不越過右欄左緣（不橫跨右欄）
		const prep = await page.evaluate(() => {
			const bar = document.getElementById('actionBar')!.getBoundingClientRect();
			const rail = document.getElementById('rightRail')!;
			const railRect = rail.getBoundingClientRect();
			const cs = getComputedStyle(rail);
			return { barRight: bar.right, railLeft: railRect.left, overflowY: cs.overflowY, maxHeight: cs.maxHeight };
		});
		expect(prep.barRight).toBeLessThanOrEqual(prep.railLeft + 1);
		expect(prep.overflowY).toBe('auto');
		expect(prep.maxHeight).not.toBe('none');
		// 核對階段：捲到頁面最底，操作列仍不蓋右欄、底部留白 ≥ 操作列高、右欄可自己捲到底
		await setupSingle(page);
		await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
		await page.waitForTimeout(500);
		const review = await page.evaluate(() => {
			const bar = document.getElementById('actionBar')!.getBoundingClientRect();
			const rail = document.getElementById('rightRail')!;
			const railRect = rail.getBoundingClientRect();
			rail.scrollTop = rail.scrollHeight;
			const lastCell = rail.lastElementChild!.getBoundingClientRect();
			return {
				barRight: bar.right, railLeft: railRect.left,
				padding: parseFloat(getComputedStyle(document.body).paddingBottom),
				barHeight: bar.height, railBottom: railRect.bottom,
				lastCellBottom: lastCell.bottom, railBottomAfter: rail.getBoundingClientRect().bottom,
			};
		});
		expect(review.barRight).toBeLessThanOrEqual(review.railLeft + 1);
		expect(review.padding).toBeGreaterThanOrEqual(review.barHeight);
		expect(review.railBottom).toBeLessThanOrEqual(901);
		expect(review.lastCellBottom).toBeLessThanOrEqual(review.railBottomAfter + 2);
		await ctx.close();
	});

	test('L-08 左欄桌面／手機皆收合總覽；五寬度無橫捲；按鈕 ≥44px；對比 ≥4.5:1', async ({ browser }) => {
		test.setTimeout(120_000);
		for (const [w, h, dsf] of [[375, 800, 1], [768, 1024, 1], [1024, 768, 1], [1440, 900, 1], [1366, 768, 1.25]] as const) {
			const ctx = await ctxWith(browser, w, h, dsf);
			const page = await ctx.newPage();
			await page.goto(BASE_URL);
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
			await ctx.close();
		}
		// 桌面：PR-B 左清單單檔退場（hidden、零高度），右欄項目 ≥44px；左欄對比在手機段驗
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await setupSingle(page);
		expect(await page.locator('details.preview-review').evaluate((el: HTMLDetailsElement) => el.open)).toBe(false);
		await expect(page.locator('details.preview-review')).toBeHidden();
		const heights = await page.evaluate(() =>
			[...document.querySelectorAll('#railReviewList .rail-review-item')]
				.map((b) => (b as HTMLElement).getBoundingClientRect().height));
		expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
		// 對比量測需左清單可見：切到 800px 展開後量（hidden 節點對比是假證據）
		await page.setViewportSize({ width: 800, height: 900 });
		await page.locator('.preview-review-title').click();
		await expect(page.locator('.preview-review-item').first()).toBeVisible();
		// 對比：先打勾一個標記，取得 ✓ 已確認標籤與未確認標籤同時存在
		await page.locator('#railReviewList .rail-review-check input').nth(0).check();
		const ratios = () => page.evaluate(() => {
			const lum = (c: string) => {
				const srgb = c.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/);
				if (srgb) {
					const [r, g, b] = srgb.slice(1).map(Number).map((x) =>
						x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
					return 0.2126 * r + 0.7152 * g + 0.0722 * b;
				}
				const m = c.match(/rgba?\(([^)]+)\)/);
				if (!m) return 0;
				const [r, g, b] = m[1].split(',').map(Number).map((v) => {
					const x = v / 255;
					return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
				});
				return 0.2126 * r + 0.7152 * g + 0.0722 * b;
			};
			const ratio = (fgEl: Element | null) => {
				if (!fgEl) return null;
				let bgEl: Element | null = fgEl;
				let bg = '';
				while (bgEl) {
					bg = getComputedStyle(bgEl).backgroundColor;
					const m = bg.match(/rgba?\(([^)]+)\)/);
					const parts = m ? m[1].split(',').map(Number) : [];
					if (bg && (parts.length === 4 ? parts[3] : 1) >= 0.5) break;
					bgEl = bgEl.parentElement;
				}
				if (!bgEl) return null;
				const fg = lum(getComputedStyle(fgEl).color);
				const bgl = lum(bg);
				return Math.round(((Math.max(fg, bgl) + 0.05) / (Math.min(fg, bgl) + 0.05)) * 100) / 100;
			};
			return {
				railText: ratio(document.querySelector('#railReviewList .rail-review-text')),
				railReason: ratio(document.querySelector('#railReviewList .rail-review-reason')),
				leftText: ratio(document.querySelector('.preview-review-text')),
				leftReason: ratio(document.querySelector('.preview-review-reason')),
				leftTitle: ratio(document.querySelector('.preview-review-title')),
				confirmedLabel: ratio(document.querySelector('.editor-mark-label--confirmed')),
				unconfirmedLabel: ratio(document.querySelector('.editor-row--mark-unconfirmed .editor-mark-label')),
			};
		});
		for (const theme of ['light', 'dark'] as const) {
			if (theme === 'dark') { await page.locator('#themeToggleBtn').click(); await page.waitForTimeout(400); }
			const r = await ratios();
			for (const [name, v] of Object.entries(r)) {
				expect(v, `${theme} ${name} 對比 ${v}`).not.toBeNull();
				expect(v!, `${theme} ${name} 對比 ${v}`).toBeGreaterThanOrEqual(4.5);
			}
		}
		await ctx.close();
		// 手機：左欄清單預設收合總覽（第一步骨架，整票不擋路）、點標題展開、無橫捲
		const mctx = await ctxWith(browser, 375, 800);
		const mpage = await mctx.newPage();
		await setupSingle(mpage);
		expect(await mpage.locator('details.preview-review').evaluate((el: HTMLDetailsElement) => el.open)).toBe(false);
		await expect(mpage.locator('.preview-review-item').first()).toBeHidden();
		await mpage.locator('.preview-review-title').click();
		await expect(mpage.locator('.preview-review-item').first()).toBeVisible();
		expect(await mpage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
		await mctx.close();
	});
});
