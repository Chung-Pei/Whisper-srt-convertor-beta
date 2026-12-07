// tests/round25-pr4-editor.spec.ts — PR-4 編輯器結構操作
//   E-01 純函式合併：時間 min/max、文字接合（中文相連／英文補空格／標點）、空段、跨說話者保留前段
//   E-02 純函式拆分：游標比例時間、保底 0.3 秒、空半段不執行、時長 <0.6 不拆、中間找標點
//   E-03 純函式自動合併：連續短段、間隔／併後時長／字數／說話者護欄、skipped 計數
//   E-04 UI：目前段身分行、上一段／下一段 disabled、合併焦點游標、undo、拆分、dirty 亮熄、
//        套用後 item.chunks 同步（M0 回歸）、已編輯段數不暴增
//   E-05 UI 自動合併：門檻計數、預覽面板、執行、整批一步 undo
//   E-06 假 Worker 主流程：單檔完成 → 合併 → 套用 → 下載含合併結果；批次無編輯器工具
//   E-07 渲染：375/1024/1440 無橫捲、1024 左欄 ≥620px 且右欄 320px、1440 右欄 360px、按鈕 ≥44px
//   E-08 745 段量級連續合併 10 次：焦點／段數正確、undo 逐步還原
import { test, expect, type Browser, type Page } from '@playwright/test';
import { newCtx, openWithHook, exposeInternals, installScriptedWorker, BASE_URL, type Seg } from './harness';
import { setToggles, downloadText } from './helpers';

const HOOKS = ['editorJoinText', 'editorMergePair', 'editorSplitChunk', 'editorSplitPointMid',
	'editorAutoMergeShort', 'initEditor', 'batchQueue', 'regenerateItemOutput', 'railEditedCount',
	'workProgress', 'chunksToVtt', 'buildLogText', 'log'];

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

async function ctxWith(browser: Browser, width: number, height: number) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height } });
}
async function runFiles(page: Page, names: string[]) {
	await installScriptedWorker(page, { segments: HSEGS });
	await page.goto(BASE_URL);
	await page.locator('.model-btn[data-model="Xenova/whisper-base"]').click();
	await setToggles(page, [], OFF);
	await page.locator('#fileInput').setInputFiles(names.map((name) => ({ name, mimeType: 'audio/wav', buffer: wav(50) })));
	await page.locator('#startBtn').click();
	await expect(page.locator('.batch-item.done')).toHaveCount(names.length, { timeout: 60_000 });
}

test.describe('PR-4 編輯器結構操作', () => {
	test('E-01 純函式合併：時間／文字接合／空段／跨說話者', async ({ browser }) => {
		const ctx = await newCtx(browser);
		const page = await openWithHook(ctx, HOOKS, 'new');
		const r = await page.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			const T = (window as any).__t;
			const mk = (s: number, e: number, text: string, extra: any = {}) => ({ timestamp: [s, e], text, ...extra });
			return {
				zh: T.editorJoinText('今天我們討論', '補體系統'),
				en: T.editorJoinText('hello', 'world'),
				punct: T.editorJoinText('今天討論，', '補體'),
				emptyA: T.editorJoinText('', '只有後段'),
				emptyB: T.editorJoinText('只有前段', '  '),
				merged: T.editorMergePair([mk(1, 3, '第一段', { _eid: 11, _speaker: 0 }), mk(3.5, 5, '第二段', { _eid: 12, _speaker: 1 }), mk(6, 8, '第三段')], 0),
				invalid: T.editorMergePair([mk(1, 3, '一段')], 0),
			};
		});
		expect(r.zh).toEqual({ text: '今天我們討論補體系統', joinIndex: 6 });
		expect(r.en).toEqual({ text: 'hello world', joinIndex: 6 });
		expect(r.punct.text).toBe('今天討論，補體');
		expect(r.emptyA).toEqual({ text: '只有後段', joinIndex: 0 });
		expect(r.emptyB.text).toBe('只有前段');
		expect(r.merged.chunks).toHaveLength(2);
		expect(r.merged.merged.timestamp).toEqual([1, 5]);
		expect(r.merged.merged.text).toBe('第一段第二段');
		expect(r.merged.merged._eid).toBe(11);
		expect(r.merged.merged._speaker).toBe(0);
		expect(r.invalid).toBeNull();
		await ctx.close();
	});

	test('E-02 純函式拆分：比例時間／保底／空半段／太短／中間找標點', async ({ browser }) => {
		const ctx = await newCtx(browser);
		const page = await openWithHook(ctx, HOOKS, 'new');
		const r = await page.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			const T = (window as any).__t;
			const mk = (s: number, e: number, text: string, extra: any = {}) => ({ timestamp: [s, e], text, ...extra });
			return {
				half: T.editorSplitChunk([mk(0, 4, '一二三四五六七八', { _eid: 21, _speaker: 2 })], 0, 4, 99),
				edge: T.editorSplitChunk([mk(0, 4, '一二三四五六七八')], 0, 1, 99),
				emptyHalf: T.editorSplitChunk([mk(0, 4, '  一二三四')], 0, 1, 99),
				tooShort: T.editorSplitChunk([mk(0, 0.5, '一二三四')], 0, 2, 99),
				mid: T.editorSplitPointMid('今天我們討論補體，系統有三條路徑'),
				midSpace: T.editorSplitPointMid('hello world again now'),
				midNone: T.editorSplitPointMid('一二三四五六'),
			};
		});
		expect(r.half.first.text).toBe('一二三四');
		expect(r.half.second.text).toBe('五六七八');
		expect(r.half.splitTime).toBeCloseTo(2, 5);
		expect(r.half.first._eid).toBe(21);
		expect(r.half.second._eid).toBe(99);
		expect(r.half.second._speaker).toBe(2);
		expect(r.edge.splitTime).toBeGreaterThanOrEqual(0.3);
		expect(r.emptyHalf).toBeNull();
		expect(r.tooShort).toBeNull();
		expect(r.mid).toBe(9);
		expect(r.midSpace).toBe(12);
		expect(r.midNone).toBeNull();
		await ctx.close();
	});

	test('E-03 純函式自動合併：連續短段與四道護欄', async ({ browser }) => {
		const ctx = await newCtx(browser);
		const page = await openWithHook(ctx, HOOKS, 'new');
		const r = await page.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			const T = (window as any).__t;
			let eid = 1;
			const mk = (s: number, e: number, text: string, extra: any = {}) => ({ timestamp: [s, e], text, _eid: eid++, ...extra });
			return {
				// 連續短段：0.5 秒短段併入上一段
				basic: T.editorAutoMergeShort([mk(0, 3, '正常段落文字'), mk(3.1, 3.6, '嗯'), mk(4, 7, '下一段正常')], 1.0),
				// 間隔 >1 秒護欄
				gap: T.editorAutoMergeShort([mk(0, 3, '正常段落文字'), mk(5, 5.5, '嗯'), mk(8, 11, '下一段正常')], 1.0),
				// 併後 >7 秒護欄
				long: T.editorAutoMergeShort([mk(0, 6.8, '很長的一段文字內容'), mk(6.9, 7.4, '嗯')], 1.0),
				// 併後 >42 字護欄
				chars: T.editorAutoMergeShort([mk(0, 3, '字'.repeat(41)), mk(3.1, 3.6, '嗯啊')], 1.0),
				// 不跨說話者
				speaker: T.editorAutoMergeShort([mk(0, 3, '說話者零', { _speaker: 0 }), mk(3.1, 3.6, '嗯', { _speaker: 1 })], 1.0),
				// 第一段過短往下併
				first: T.editorAutoMergeShort([mk(0, 0.5, '嗯'), mk(0.6, 3.6, '正常段落文字')], 1.0),
			};
		});
		expect(r.basic.mergedCount).toBe(1);
		expect(r.basic.chunks).toHaveLength(2);
		expect(r.basic.chunks[0].text).toBe('正常段落文字嗯');
		expect(r.gap.mergedCount).toBe(0);
		expect(r.gap.skippedCount).toBe(1);
		expect(r.long.mergedCount).toBe(0);
		expect(r.chars.mergedCount).toBe(0);
		expect(r.speaker.mergedCount).toBe(0);
		expect(r.first.mergedCount).toBe(1);
		expect(r.first.chunks[0].text).toBe('嗯正常段落文字');
		await ctx.close();
	});

	test('E-04 UI：目前段／合併／undo／拆分／dirty／套用同步／已編輯不暴增', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await exposeInternals(page, HOOKS);
		await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		await page.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			const T = (window as any).__t;
			T.batchQueue.push({ id: 777, name: 't.wav', status: 'done', chunks: [], reviewMarks: [] });
			T.initEditor([
				{ timestamp: [0, 3], text: '第一段文字' },
				{ timestamp: [3.2, 3.7], text: '嗯' },
				{ timestamp: [4, 8], text: '第三段比較長的文字內容' },
			], 'srt', 777);
		});
		await expect(page.locator('#editorToolbar')).toBeVisible();
		await expect(page.locator('#editorCurrentInfo')).toContainText('第 1／3 段');
		await expect(page.locator('#editorCurrentInfo')).toContainText('3.0 秒');
		await expect(page.locator('#editorPrevBtn')).toBeDisabled();
		await expect(page.locator('#editorMergeUpBtn')).toBeDisabled();
		await expect(page.locator('.editor-short-label:visible')).toHaveCount(1);
		// 下一段
		await page.locator('#editorNextBtn').click();
		await expect(page.locator('#editorCurrentInfo')).toContainText('第 2／3 段');
		// 往上合併（嗯 併入第一段），焦點游標停接合點
		await page.locator('#editorMergeUpBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(2);
		await expect(page.locator('.editor-text').first()).toHaveValue('第一段文字嗯');
		await expect(page.locator('#editorDirtyNote')).toBeVisible();
		const cursor = await page.evaluate(() => {
			const ta = document.querySelector('.editor-text') as HTMLTextAreaElement;
			return { focused: document.activeElement === ta, pos: ta.selectionStart };
		});
		expect(cursor).toEqual({ focused: true, pos: 5 });
		// 已編輯段數不暴增（M0 回歸：合併後應為 1 段，不是逐 index 誤計）
		const edited = await page.evaluate(() => (window as any).__t.railEditedCount());
		expect(edited).toBe(1);
		// undo 還原
		await page.locator('#editorUndoBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(3);
		await expect(page.locator('.editor-text').nth(1)).toHaveValue('嗯');
		// 拆分第三段（游標放中間）
		await page.locator('.editor-text').nth(2).click();
		await page.evaluate(() => {
			const ta = document.querySelectorAll('.editor-text')[2] as HTMLTextAreaElement;
			ta.focus(); ta.setSelectionRange(4, 4);
			ta.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
		});
		await page.locator('#editorSplitBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(4);
		await expect(page.locator('#editorCurrentInfo')).toContainText('第 4／4 段');
		// 套用：dirty 熄滅、item.chunks 同步為套用後分段（無 _eid）
		await page.locator('#editorApplyBtn').click();
		await expect(page.locator('#editorDirtyNote')).toBeHidden();
		const itemChunks = await page.evaluate(() => {
			const item = (window as any).__t.batchQueue.find((i: any) => i.id === 777);
			return item.chunks.map((c: any) => ({ text: c.text, hasEid: '_eid' in c }));
		});
		expect(itemChunks).toHaveLength(4);
		expect(itemChunks.every((c: any) => !c.hasEid)).toBe(true);
		expect(itemChunks[2].text + itemChunks[3].text).toContain('第三段比較長的文字內容');
		await ctx.close();
	});

	test('E-05 UI 自動合併：門檻計數／預覽／執行／整批 undo', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await exposeInternals(page, HOOKS);
		await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		await page.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			(window as any).__t.initEditor([
				{ timestamp: [0, 3], text: '正常段落一' },
				{ timestamp: [3.1, 3.6], text: '嗯' },
				{ timestamp: [4, 7], text: '正常段落二' },
				{ timestamp: [7.1, 7.5], text: '啊' },
				{ timestamp: [20, 20.4], text: '孤' },
			], 'srt');
		});
		await page.locator('#editorMoreBtn').click(); // PR-B 自動合併收進更多面板
		await expect(page.locator('#editorAutoMergeBtn')).toContainText('（3 段）');
		await page.locator('#editorAutoMergeBtn').click();
		await expect(page.locator('#editorAutoMergePanel')).toBeVisible();
		await expect(page.locator('#editorAutoMergeText')).toContainText('將合併 2 處');
		await expect(page.locator('#editorAutoMergeText')).toContainText('5 → 3 段');
		await expect(page.locator('#editorAutoMergeText')).toContainText('跳過');
		await page.locator('#editorAutoMergeExecBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(3);
		await expect(page.locator('#editorAutoMergePanel')).toBeHidden();
		// 整批一步 undo
		await page.locator('#editorUndoBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(5);
		// 門檻改 0.8 秒：0.5/0.4/0.4 仍全過短；改回確認計數同步
		await page.locator('#editorMoreBtn').click(); // PR-B 門檻收進更多面板
		await page.locator('#editorShortThresholdSel').selectOption('0.8');
		await expect(page.locator('#editorAutoMergeBtn')).toContainText('（3 段）');
		await ctx.close();
	});

	test('E-06 假 Worker 主流程：單檔合併套用下載；批次無編輯器', async ({ browser }) => {
		test.setTimeout(120_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await runFiles(page, ['one.wav']);
		await expect(page.locator('#editorToolbar')).toBeVisible();
		const before = await page.locator('.editor-row').count();
		expect(before).toBeGreaterThan(2);
		await page.locator('.editor-text').first().click();
		await page.locator('#editorMergeDownBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(before - 1);
		await page.locator('#editorApplyBtn').click();
		const srt = await downloadText(page);
		expect(srt).toContain('抗體的結構');
		expect(srt).toContain('今天講補體');
		await ctx.close();

		const ctx2 = await ctxWith(browser, 1440, 900);
		const page2 = await ctx2.newPage();
		await runFiles(page2, ['a.wav', 'b.wav']);
		await expect(page2.locator('#editorToolbar')).toBeHidden();
		await expect(page2.locator('#btnJumpEditor')).toBeHidden();
		await ctx2.close();
	});

	test('E-07 渲染：1024 左欄 ≥620／右欄 320；1440 右欄 360；375 無橫捲；按鈕 ≥44px', async ({ browser }) => {
		test.setTimeout(60_000);
		for (const [w, railW] of [[1024, 320], [1440, 360]] as const) {
			const ctx = await ctxWith(browser, w, 900);
			const page = await ctx.newPage();
			await page.goto(BASE_URL);
			const railBox = (await page.locator('#rightRail').boundingBox())!;
			expect(Math.round(railBox.width)).toBe(railW);
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
			if (w === 1024) {
				const leftW = await page.evaluate(() => {
					const el = document.querySelector('.wrap > header') as HTMLElement;
					return el.getBoundingClientRect().width;
				});
				expect(leftW).toBeGreaterThanOrEqual(620);
			}
			await ctx.close();
		}
		const ctx = await ctxWith(browser, 375, 800);
		const page = await ctx.newPage();
		await exposeInternals(page, HOOKS);
		await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		await page.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			(window as any).__t.initEditor([
				{ timestamp: [0, 3], text: '第一段文字內容測試' },
				{ timestamp: [3.2, 3.7], text: '嗯' },
			], 'srt');
		});
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
		const heights = await page.evaluate(() =>
			[...document.querySelectorAll('#editorToolbar .editor-btn')].filter((b) => (b as HTMLElement).offsetParent !== null).map((b) => (b as HTMLElement).getBoundingClientRect().height));
		expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
		await ctx.close();
	});

	test('E-08 745 段連續合併 10 次＋undo 逐步還原', async ({ browser }) => {
		test.setTimeout(180_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await exposeInternals(page, HOOKS);
		await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		await page.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			const chunks = Array.from({ length: 745 }, (_, i) => ({
				timestamp: [i * 4, i * 4 + 3] as [number, number],
				text: `第${i + 1}段字幕文字內容`,
			}));
			(window as any).__t.initEditor(chunks, 'srt');
		});
		await expect(page.locator('.editor-row')).toHaveCount(745);
		await page.locator('.editor-text').first().click();
		for (let k = 0; k < 10; k++) await page.locator('#editorMergeDownBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(735);
		await expect(page.locator('#editorCurrentInfo')).toContainText('第 1／735 段');
		const focused = await page.evaluate(() =>
			(document.activeElement as HTMLElement)?.classList.contains('editor-text'));
		expect(focused).toBe(true);
		for (let k = 0; k < 10; k++) await page.locator('#editorUndoBtn').click();
		await expect(page.locator('.editor-row')).toHaveCount(745);
		await ctx.close();
	});

	test('E-09 Stretch UI：搜尋/取代、redo、結束時間驗證', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await exposeInternals(page, HOOKS);
		await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		await page.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			(window as any).__t.initEditor([
				{ timestamp: [0, 3], text: '補體系統有三條路徑' },
				{ timestamp: [3.5, 6], text: '今天講補體的活化' },
				{ timestamp: [6.5, 9], text: '最後總結' },
			], 'srt');
		});
		await page.locator('#editorSearchBtn').click();
		await page.locator('#editorSearchFind').fill('補體');
		await expect(page.locator('#editorSearchCount')).toContainText('共 2 處');
		await page.locator('#editorSearchNextBtn').click();
		await expect(page.locator('#editorSearchCount')).toContainText('1／2');
		const sel = await page.evaluate(() => {
			const ta = document.activeElement as HTMLTextAreaElement;
			return ta.value.slice(ta.selectionStart, ta.selectionEnd);
		});
		expect(sel).toBe('補體');
		await page.locator('#editorSearchReplace').fill('補體（complement）');
		await page.locator('#editorSearchReplaceAllBtn').click();
		await expect(page.locator('#editorSearchConfirmText')).toContainText('全部 2 處');
		await page.locator('#editorSearchConfirmYesBtn').click();
		await expect(page.locator('.editor-text').first()).toHaveValue('補體（complement）系統有三條路徑');
		// 整批 undo → redo
		await page.locator('#editorUndoBtn').click();
		await expect(page.locator('.editor-text').first()).toHaveValue('補體系統有三條路徑');
		await page.locator('#editorRedoBtn').click();
		await expect(page.locator('.editor-text').first()).toHaveValue('補體（complement）系統有三條路徑');
		// 結束時間：超過下一段開始被拒、合法值接受
		await page.locator('.editor-text').first().click();
		await page.locator('#editorEndTime').fill('00:00:05,000');
		await page.locator('#editorEndTime').dispatchEvent('change');
		await expect(page.locator('#editorEndTime')).toHaveValue('00:00:03,000');
		await page.locator('#editorEndTime').fill('00:00:03,400');
		await page.locator('#editorEndTime').dispatchEvent('change');
		await expect(page.locator('#editorCurrentInfo')).toContainText('3.4 秒');
		await ctx.close();
	});

	test('E-10 Stretch 純函式：workProgress 口徑、VTT 顏色、log 全文', async ({ browser }) => {
		const ctx = await newCtx(browser);
		const page = await openWithHook(ctx, HOOKS, 'new');
		const r = await page.evaluate(() => {
			const T = (window as any).__t;
			const windows = [{ startSec: 0, endSec: 30 }, { startSec: 25, endSec: 55 }, { startSec: 100, endSec: 120 }];
			T.log('測試紀錄一行', 'info');
			return {
				w0: T.workProgress(windows, 0),
				w1: T.workProgress(windows, 1),
				wResume: T.workProgress(windows, 2),
				wEmpty: T.workProgress([], 0),
				vttColor: T.chunksToVtt([{ timestamp: [0, 2], text: 'a<b>&c' }], { linePct: 88, color: '#ffd54f' }),
				vttWhite: T.chunksToVtt([{ timestamp: [0, 2], text: '白字' }], { color: '#ffffff' }),
				logText: T.buildLogText(),
				copyBtnDisabled: (document.getElementById('btnCopyLog') as HTMLButtonElement).disabled,
			};
		});
		expect(r.w0.ratio).toBe(0);
		expect(r.w1.doneWorkSec).toBe(30);
		expect(r.w1.totalWorkSec).toBe(80);
		expect(r.wResume.ratio).toBeCloseTo(60 / 80, 5);
		expect(r.wEmpty.ratio).toBe(1);
		expect(r.vttColor).toContain('::cue(.hl) { color: #ffd54f; }');
		expect(r.vttColor).toContain('<c.hl>a&lt;b&gt;&amp;c</c>');
		expect(r.vttWhite).not.toContain('STYLE');
		expect(r.logText).toContain('測試紀錄一行');
		expect(r.copyBtnDisabled).toBe(false);
		await ctx.close();
	});

	test('E-11 渲染補齊：768／1366@125% 無橫捲；新文字深淺主題對比 ≥4.5:1', async ({ browser }) => {
		test.setTimeout(60_000);
		for (const [w, h, dsf] of [[768, 1024, 1], [1093, 614, 1.25]] as const) {
			const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: w, height: h }, deviceScaleFactor: dsf });
			const page = await ctx.newPage();
			await page.goto(BASE_URL);
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
			await ctx.close();
		}
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await exposeInternals(page, HOOKS);
		await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		await page.evaluate(() => {
			document.getElementById('resultCard')?.classList.add('show');
			(window as any).__t.initEditor([
				{ timestamp: [0, 3], text: '正常段落文字' },
				{ timestamp: [3.1, 3.6], text: '嗯' },
			], 'srt');
		});
		await page.locator('#editorMoreBtn').click();
		await page.locator('#editorAutoMergeBtn').click();
		await page.locator('#editorSearchBtn').click();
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
				currentInfo: ratio(document.getElementById('editorCurrentInfo')),
				metaText: ratio(document.querySelector('.editor-meta-text')),
				shortLabel: ratio(document.querySelector('.editor-short-label')),
				autoMergeText: ratio(document.getElementById('editorAutoMergeText')),
				searchBar: ratio(document.getElementById('editorSearchBar')),
				toolbarBtn: ratio(document.getElementById('editorMergeDownBtn')),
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
	});
});
