// tests/round27-cps.spec.ts — CPS 品質檢查小 PR
//   C-01 純函式：speechUnits NFKC 全形、editorCps 公式/chars>=4/>99、待確認判定不回歸
//   C-02 標籤顯示與三標籤疊加順序（過短→太快→待確認）；右欄計數；太快導覽繞回與 disabled
//   C-03 打字／改結束時間即時重算標籤與計數
//   C-04 合併／拆分／undo 後標記與計數正確
//   C-05 改門檻全列更新＋localStorage 持久化（重載保留、非法值回預設 12）
//   C-06 批次不顯示 CPS；假 Worker 主流程完成後有字速標籤、可下載
//   C-07 745 段計數效能；五寬度無橫捲、375px meta 不擠爆；按鈕 ≥44px；對比 ≥4.5:1 雙主題
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, installScriptedWorker, BASE_URL, type Seg } from './harness';
import { setToggles, downloadText } from './helpers';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail',
	'togglePreviewPanel', 'speechUnits', 'detectHallucinations', 'editorCps', 'editorTooFastIndexes'];
const OFF = ['tog_vad', 'tog_uvr', 'tog_diarization', 'tog_merge', 'tog_split', 'tog_mindur', 'tog_overlap', 'tog_hallucination'];

function wav(sec: number): Buffer {
	const n = 16000 * sec, b = Buffer.alloc(44 + n * 2);
	b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
	b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
	for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), 44 + i * 2);
	return b;
}

async function ctxWith(browser: Browser, width: number, height: number, dsf = 1) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, deviceScaleFactor: dsf });
}

/** 單檔情境：5 段，門檻 12 時太快 2 段（第 2 段同時過短＋待確認；第 3 段 10.0 字/秒）。 */
async function setupSingle(page: Page) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate(() => {
		document.getElementById('resultCard')?.classList.add('show');
		const T = (window as any).__t;
		const chunks = [
			{ timestamp: [0, 3], text: '第一段文字' },                                  // 5/3 = 1.7
			{ timestamp: [3.5, 4.3], text: '一二三四五六七八九十' },                    // 10/0.8 = 12.5 太快＋過短
			{ timestamp: [5, 7], text: '這是第二段的文字內容用來測試字速標記顯示' },      // 20/2 = 10.0
			{ timestamp: [8, 9.2], text: '甲乙丙丁戊己庚辛壬癸子丑寅卯辰' },            // 15/1.2 = 12.5 太快
			{ timestamp: [10, 12], text: '然後我們看下一張' },                          // 8/2 = 4.0
		];
		T.batchQueue.push({
			id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], 't.wav', { type: 'audio/wav' }),
			chunks: JSON.parse(JSON.stringify(chunks)),
			reviewMarks: [{ startSec: 3.5, endSec: 4.3, reason: '這句字太多、時間太短' }],
		});
		T.initEditor(chunks, 'srt', 901);
		T.renderBatchQueue();
		T.renderRightRail();
	});
	await expect(page.locator('.editor-row')).toHaveCount(5);
}

test.describe('CPS 品質檢查', () => {
	test('C-01 純函式：NFKC 全形、editorCps 公式、待確認判定不回歸', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1280, 800);
		try {
			const page = await ctx.newPage();
			await exposeInternals(page, HOOKS);
			await page.goto(BASE_URL);
			await page.waitForFunction(() => !!(window as any).__t);
			const r = await page.evaluate(() => {
				const T = (window as any).__t;
				const codes = (subs: any[]) => T.detectHallucinations(subs).map((s: any) => (s._halluReasons || []).map((x: any) => x.code).join(','));
				return {
					units: [
						T.speechUnits('ＡＢＣ１２３'),        // NFKC → ABC123 一個連續詞 = 1（修前 0）
						T.speechUnits('第３代'),              // 2 漢字 + 1 數字 = 3
						T.speechUnits('Mycobacterium tuberculosis'),
						T.speechUnits('IgG、IgM 跟 IgA'),
						T.speechUnits('好，有沒有問題？'),
					],
					// 全形字母逐字（NFKC 後 13 個詞）1 秒 → 字速判定觸發；醫學英文名詞不誤標（round21 既有案例）
					med: codes([
						{ start: 0, end: 1, text: 'Ａ Ｂ Ｃ Ｄ Ｅ Ｆ Ｇ Ｈ Ｉ Ｊ Ｋ Ｌ Ｍ' },
						{ start: 2, end: 3.8, text: 'Mycobacterium tuberculosis' },
						{ start: 4, end: 5.5, text: 'Staphylococcus aureus 的 coagulase' },
					]),
					cps: [
						T.editorCps({ timestamp: [0, 0.8], text: '一二三四五六七八九十' }),   // 12.5 太快
						T.editorCps({ timestamp: [0, 0.1], text: '一二三' }),                 // chars<4 不標；分母下限 0.5 → 6.0
						T.editorCps({ timestamp: [0, 0.1], text: '一二三四五六七八九十' }),   // 10/0.5 = 20 太快（非 100）
						T.editorCps({ timestamp: [0, 0.5], text: '字'.repeat(60) }),          // 120 > 99
						T.editorCps({ timestamp: [0, 2], text: '' }),                          // 0
					],
				};
			});
			expect(r.units).toEqual([1, 3, 2, 4, 6]);
			expect(r.med).toEqual(['speed', '', '']);
			expect(r.cps[0]).toEqual({ chars: 10, cps: 12.5, tooFast: true });
			expect(r.cps[1]).toEqual({ chars: 3, cps: 6, tooFast: false });
			expect(r.cps[2]).toEqual({ chars: 10, cps: 20, tooFast: true });
			expect(r.cps[3].cps).toBe(120);
			expect(r.cps[3].tooFast).toBe(true);
			expect(r.cps[4]).toEqual({ chars: 0, cps: 0, tooFast: false });
		} finally { await ctx.close(); }
	});

	test('C-02 標籤與三標籤疊加順序；計數；太快導覽繞回與 disabled', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		try {
			const page = await ctx.newPage();
			await setupSingle(page);
			// 每段都有 CPS 標籤；超標「太快」上色、未超標淡色字/秒
			await expect(page.locator('.editor-cps-label')).toHaveCount(5);
			await expect(page.locator('.editor-cps-label').nth(0)).toHaveText('1.7 字/秒');
			await expect(page.locator('.editor-cps-label').nth(1)).toHaveText('太快 12.5');
			await expect(page.locator('.editor-cps-label').nth(1)).toHaveClass(/editor-cps-label--fast/);
			await expect(page.locator('.editor-cps-label').nth(2)).toHaveText('10.0 字/秒');
			await expect(page.locator('.editor-cps-label').nth(3)).toHaveText('太快 12.5');
			// 第 2 段三標籤疊加且順序 過短 → 太快 → 待確認；列底色仍是待確認琥珀（CPS 不動底色）
			const order = await page.locator('.editor-row').nth(1).evaluate((row) =>
				[...row.querySelectorAll('.editor-meta-sub > span')].map((el) => el.className));
			expect(order).toEqual(['editor-meta-text', 'editor-short-label', 'editor-cps-label editor-cps-label--fast', 'editor-mark-label']);
			await expect(page.locator('.editor-row').nth(1).locator('.editor-short-label')).toBeVisible();
			await expect(page.locator('.editor-row').nth(1).locator('.editor-mark-label')).toHaveText('待確認');
			// 右欄計數＋導覽：目前第 1 段 → 下一處到第 2 段 → 第 4 段 → 繞回第 2 段；上一處繞回第 4 段
			await expect(page.locator('#railSegNavBody')).toContainText('太快 2 段（門檻 12 字/秒）');
			await expect(page.locator('#railTooFastNav')).toBeVisible();
			await page.locator('#railNextTooFast').click();
			await expect(page.locator('#editorCurrentInfo')).toContainText('第 2／5 段');
			await expect(page.locator('#railLive')).toContainText('已跳到第 2 段（太快');
			await page.locator('#railNextTooFast').click();
			await expect(page.locator('#editorCurrentInfo')).toContainText('第 4／5 段');
			await page.locator('#railNextTooFast').click();
			await expect(page.locator('#editorCurrentInfo')).toContainText('第 2／5 段');
			await page.locator('#railPrevTooFast').click();
			await expect(page.locator('#editorCurrentInfo')).toContainText('第 4／5 段');
			const focused = await page.evaluate(() =>
				Number((document.activeElement as HTMLElement)?.closest('.editor-row')?.getAttribute('data-idx')));
			expect(focused).toBe(3);
			// 門檻調到 15：無太快、計數歸零、導覽 disabled
			await page.locator('#editorMoreBtn').click(); // PR-B 門檻收進更多面板
			await page.locator('#editorCpsThresholdSel').selectOption('15');
			await expect(page.locator('#railSegNavBody')).toContainText('太快 0 段（門檻 15 字/秒）');
			await expect(page.locator('#railPrevTooFast')).toBeDisabled();
			await expect(page.locator('#railNextTooFast')).toBeDisabled();
			await expect(page.locator('.editor-cps-label--fast')).toHaveCount(0);
		} finally { await ctx.close(); }
	});

	test('C-03 打字／改結束時間即時重算', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		try {
			const page = await ctx.newPage();
			await setupSingle(page);
			// 打字：第 1 段改成 40 字（3 秒 → 13.3 太快），標籤與計數即時更新（未套用）
			await page.locator('.editor-text').nth(0).fill('字'.repeat(40));
			await expect(page.locator('.editor-cps-label').nth(0)).toHaveText('太快 13.3');
			await expect(page.locator('#railSegNavBody')).toContainText('太快 3 段');
			await page.locator('.editor-text').nth(0).fill('第一段文字');
			await expect(page.locator('.editor-cps-label').nth(0)).toHaveText('1.7 字/秒');
			await expect(page.locator('#railSegNavBody')).toContainText('太快 2 段');
			// 改結束時間：第 3 段結束 7→5.5 秒（時長 0.5，20 字 → 40.0 太快）
			await page.locator('.editor-text').nth(2).click();
			await page.locator('#editorEndTime').fill('00:00:05,500');
			await page.locator('#editorEndTime').dispatchEvent('change');
			await expect(page.locator('.editor-cps-label').nth(2)).toHaveText('太快 40.0');
			await expect(page.locator('#railSegNavBody')).toContainText('太快 3 段');
		} finally { await ctx.close(); }
	});

	test('C-04 合併／拆分／undo 後標記正確', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		try {
			const page = await ctx.newPage();
			await setupSingle(page);
			// 合併第 2＋3 段：30 字／3.5 秒 = 8.6 不再太快，計數剩 1
			await page.locator('.editor-text').nth(1).click();
			await page.locator('#editorMergeDownBtn').click();
			await expect(page.locator('.editor-row')).toHaveCount(4);
			await expect(page.locator('.editor-cps-label').nth(1)).toHaveText('8.6 字/秒');
			await expect(page.locator('#railSegNavBody')).toContainText('太快 1 段');
			// undo 回到合併前：太快標籤與計數還原
			await page.locator('#editorUndoBtn').click();
			await expect(page.locator('.editor-row')).toHaveCount(5);
			await expect(page.locator('.editor-cps-label').nth(1)).toHaveText('太快 12.5');
			await expect(page.locator('#railSegNavBody')).toContainText('太快 2 段');
			// 拆分第 4 段（游標置中）：列數 +1，計數與純函式判定一致
			await page.locator('.editor-text').nth(3).click();
			await page.evaluate(() => {
				const ta = document.querySelectorAll('.editor-text')[3] as HTMLTextAreaElement;
				ta.focus(); ta.setSelectionRange(7, 7);
				ta.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
			});
			await page.locator('#editorSplitBtn').click();
			await expect(page.locator('.editor-row')).toHaveCount(6);
			const check = await page.evaluate(() => {
				const T = (window as any).__t;
				return {
					fast: T.editorTooFastIndexes().length,
					labels: [...document.querySelectorAll('.editor-cps-label--fast')].length,
					body: document.getElementById('railSegNavBody')?.textContent || '',
				};
			});
			expect(check.labels).toBe(check.fast);
			expect(check.body).toContain(`太快 ${check.fast} 段`);
			await page.locator('#editorUndoBtn').click();
			await expect(page.locator('.editor-row')).toHaveCount(5);
			await expect(page.locator('#railSegNavBody')).toContainText('太快 2 段');
		} finally { await ctx.close(); }
	});

	test('C-05 改門檻全列更新＋持久化重載保留、非法值回預設', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		try {
			const page = await ctx.newPage();
			await setupSingle(page);
			await expect(page.locator('#editorCpsThresholdSel')).toHaveValue('12');
			// 9：10.0 字/秒的第 3 段也變太快（共 3 段）
			await page.locator('#editorMoreBtn').click(); // PR-B 門檻收進更多面板
			await page.locator('#editorCpsThresholdSel').selectOption('9');
			await expect(page.locator('.editor-cps-label').nth(2)).toHaveText('太快 10.0');
			await expect(page.locator('#railSegNavBody')).toContainText('太快 3 段（門檻 9 字/秒）');
			expect(await page.evaluate(() => localStorage.getItem('whisper-cps-threshold'))).toBe('9');
			// 重載後門檻保留（select 與標籤都用 9）
			await setupSingle(page);
			await expect(page.locator('#editorCpsThresholdSel')).toHaveValue('9');
			await expect(page.locator('#railSegNavBody')).toContainText('太快 3 段（門檻 9 字/秒）');
			// 非法儲存值 → 回預設 12
			await page.evaluate(() => localStorage.setItem('whisper-cps-threshold', '99'));
			await setupSingle(page);
			await expect(page.locator('#editorCpsThresholdSel')).toHaveValue('12');
			await expect(page.locator('#railSegNavBody')).toContainText('太快 2 段（門檻 12 字/秒）');
		} finally { await ctx.close(); }
	});

	test('C-06 批次不顯示 CPS；假 Worker 主流程有字速標籤', async ({ browser }) => {
		test.setTimeout(120_000);
		const ctx = await ctxWith(browser, 1440, 900);
		try {
			const page = await ctx.newPage();
			await exposeInternals(page, HOOKS);
			await page.goto(BASE_URL);
			await page.waitForFunction(() => !!(window as any).__t);
			await page.evaluate(() => {
				const T = (window as any).__t;
				const mk = (id: number, name: string) => ({
					id, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
					file: new File(['x'], name, { type: 'audio/wav' }),
					chunks: [{ timestamp: [0, 1], text: '甲乙丙丁戊己庚辛壬癸子丑寅卯辰' }],
					reviewMarks: [],
				});
				T.batchQueue.push(mk(902, 'a.wav'), mk(903, 'b.wav'));
				T.renderBatchQueue();
				T.renderRightRail();
			});
			await expect(page.locator('#railSegNavBody')).toContainText('批次模式沒有字幕編輯器');
			await expect(page.locator('#railSegNavBody')).not.toContainText('太快');
			await expect(page.locator('#railTooFastNav')).toBeHidden();
			await expect(page.locator('.editor-cps-label')).toHaveCount(0);
		} finally { await ctx.close(); }

		const ctx2 = await ctxWith(browser, 1440, 900);
		try {
			const page = await ctx2.newPage();
			const segs: Seg[] = [[
				{ text: '甲乙丙丁戊己庚辛壬癸子丑寅卯辰', timestamp: [0, 1] },   // 15.0 太快
				{ text: '抗體的結構與功能', timestamp: [2, 5] },
			]];
			await installScriptedWorker(page, { segments: segs });
			await page.goto(BASE_URL);
			await page.locator('.model-btn[data-model="Xenova/whisper-base"]').click();
			await setToggles(page, [], OFF);
			await page.locator('#fileInput').setInputFiles({ name: 'one.wav', mimeType: 'audio/wav', buffer: wav(50) });
			await page.locator('#startBtn').click();
			await expect(page.locator('.batch-item.done')).toHaveCount(1, { timeout: 60_000 });
			await expect(page.locator('#editorToolbar')).toBeVisible();
			await expect(page.locator('.editor-cps-label--fast').first()).toBeVisible();
			await expect(page.locator('#railSegNavBody')).toContainText('太快');
			const srt = await downloadText(page);
			expect(srt).toContain('抗體的結構');
		} finally { await ctx2.close(); }
	});

	test('C-07 745 段效能；五寬度渲染；按鈕 ≥44px；對比 ≥4.5:1', async ({ browser }) => {
		test.setTimeout(180_000);
		// 745 段：計數重算（每次打字都跑）須為毫秒級
		const ctx = await ctxWith(browser, 1440, 900);
		try {
			const page = await ctx.newPage();
			await exposeInternals(page, HOOKS);
			await page.goto(BASE_URL);
			await page.waitForFunction(() => !!(window as any).__t);
			const perf = await page.evaluate(() => {
				document.getElementById('resultCard')?.classList.add('show');
				const T = (window as any).__t;
				const chunks = Array.from({ length: 745 }, (_, i) => ({
					timestamp: [i * 4, i * 4 + (i % 10 === 0 ? 1 : 3)],
					text: i % 10 === 0 ? '甲乙丙丁戊己庚辛壬癸子丑寅卯辰' : '這是一般速度的字幕段落文字',
				}));
				T.batchQueue.push({
					id: 904, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
					file: new File(['x'], 'big.wav', { type: 'audio/wav' }),
					chunks: JSON.parse(JSON.stringify(chunks)), reviewMarks: [],
				});
				T.initEditor(chunks, 'srt', 904);
				T.renderRightRail();
				const t0 = performance.now();
				let n = 0;
				for (let k = 0; k < 20; k++) n = T.editorTooFastIndexes().length;
				return { n, avgMs: (performance.now() - t0) / 20,
					body: document.getElementById('railSegNavBody')?.textContent || '' };
			});
			expect(perf.n).toBe(75);
			expect(perf.body).toContain('太快 75 段');
			expect(perf.avgMs).toBeLessThan(50);
			// 打字一列即時更新（745 列情境）
			await page.locator('.editor-text').nth(1).fill('字'.repeat(50));
			await expect(page.locator('.editor-cps-label').nth(1)).toHaveClass(/editor-cps-label--fast/);
		} finally { await ctx.close(); }

		// 五寬度：單檔情境無橫捲；375px meta 標籤不超出列寬
		for (const [w, h, dsf] of [[375, 800, 1], [768, 1024, 1], [1024, 768, 1], [1440, 900, 1], [1366, 768, 1.25]] as const) {
			const c = await ctxWith(browser, w, h, dsf);
			try {
				const page = await c.newPage();
				await setupSingle(page);
				expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
				if (w === 375) {
					const fit = await page.evaluate(() => {
						const row = document.querySelectorAll('.editor-row')[1].getBoundingClientRect();
						const labels = [...document.querySelectorAll('.editor-row')[1].querySelectorAll('.editor-meta-sub > span')]
							.map((el) => el.getBoundingClientRect());
						return labels.every((r) => r.left >= row.left - 1 && r.right <= row.right + 1);
					});
					expect(fit).toBe(true);
				}
			} finally { await c.close(); }
		}

		// 按鈕 ≥44px＋對比雙主題（太快標籤／一般標籤／計數文字）
		const ctx2 = await ctxWith(browser, 1440, 900);
		try {
			const page = await ctx2.newPage();
			await setupSingle(page);
			await page.locator('#editorMoreBtn').click(); // PR-B 門檻在更多面板內量高
			// 第三步 3a 雙斷言：桌機 fine 門檻 select 36–40（T3），右欄導覽維持 ≥44（T2）
			const heights = await page.evaluate(() =>
				['editorCpsThresholdSel', 'railPrevTooFast', 'railNextTooFast']
					.map((id) => document.getElementById(id)!.getBoundingClientRect().height));
			expect(heights[0]).toBeGreaterThanOrEqual(36); expect(heights[0]).toBeLessThanOrEqual(40);
			expect(Math.min(heights[1], heights[2])).toBeGreaterThanOrEqual(44);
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
					fastLabel: ratio(document.querySelector('.editor-cps-label--fast')),
					normalLabel: ratio(document.querySelector('.editor-row .editor-cps-label:not(.editor-cps-label--fast)')),
					segNav: ratio(document.querySelector('#railSegNavBody')),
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
		} finally { await ctx2.close(); }
	});
});
