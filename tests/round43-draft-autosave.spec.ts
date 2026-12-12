// tests/round43-draft-autosave.spec.ts — M1a 校對草稿自動保存閉環
//   D01 等值還原（改字/打勾/宣告/dirty 正規化/silent 重產/log 等值/無影片狀態）
//   D02 保存時機（debounce/IME 延後/hidden/pagehide persisted）
//   D03 取代確認（提示卡稍後/加檔退場/開始前確認/同檔/批次/取消保留）
//   D04 清除不復活＋session 抑制＋beforeunload
//   D05 多分頁 revision 守衛不覆蓋
//   D06 損毀/版本過新捨棄＋保存失敗舊草稿保留
//   D07 保存守衛（running/綁定檔移除/restoring 不寫）
//   D08 1169×562 同屏狀態列＋745 段保存耗時
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail', 'togglePreviewPanel',
	'syncStage', 'buildLogData', '_rail', '_draft', '_draftTestHooks', 'draftDbRead', 'draftFlushSave',
	'draftScheduleSave', 'draftBeforeStart', 'declareComplete', 'railToggleReviewed'];

async function open(browser: Browser, width = 1440, height = 900) {
	const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height } });
	const page = await ctx.newPage();
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	return { ctx, page };
}

async function setup(page: Page, opts: any = {}) {
	await page.evaluate((opts) => {
		const T = (window as any).__t;
		document.getElementById('resultCard')?.classList.add('show');
		const n = opts.segments || 4;
		const chunks = Array.from({ length: n }, (_, i) => ({
			timestamp: [i * 4, i * 4 + 3], text: `第${i + 1}段原始文字`,
		}));
		const marks = [
			{ startSec: 0, endSec: 3, reason: '可疑一', kind: 'suspect', codes: ['speed'] },
			{ startSec: 4, endSec: 7, reason: '可疑二', kind: 'suspect', codes: ['speed'] },
		];
		const item: any = {
			id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0, elapsedSec: 60,
			file: new File(['x'.repeat(100)], 'lesson.mp4', { type: 'video/mp4', lastModified: 1700000000000 }),
			chunks: JSON.parse(JSON.stringify(chunks)), reviewMarks: marks,
			snapshot: {
				frozenAt: '2026-12-12T00:00:00.000Z',
				file: { name: 'lesson.mp4', sizeBytes: 100, extension: 'mp4', lastModified: 1700000000000 },
				durationSec: 16,
				settings: { model: 'Xenova/whisper-base', backend: 'wasm', dtype: 'fp32', settingsHash: 'hash1234', promptTextHash: 'ph', userPromptHash: null },
				audio: null, vad: null, plan: null,
				recognition: { stats: { segments: n, cps: { tooFastByThreshold: { '12': 0 } } }, review: { total: 2, byKind: { suspect: 2 }, byCode: { speed: 2 }, regions: { total: 2, byKind: { suspect: 2 }, mixed: 0 } }, reviewMarks: marks, skippedCount: 0, gapFillFailures: 0, workerReloads: 0 },
				postAudit: { steps: [], shadowExact: null, shadowExactSkippedReason: null },
				diar: null,
				performance: { elapsedSec: 60, realtimeFactor: 3.75 },
				baselineChunks: chunks.map((c, i) => ({ timestamp: [...c.timestamp], text: c.text, _eid: i + 1, _speaker: null })),
				promptTextFull: '完整辨識提示詞XYZ', userPromptFull: '',
			},
		};
		T.batchQueue.push(item);
		T.initEditor(JSON.parse(JSON.stringify(chunks)), 'srt', 901);
		const dl = document.getElementById('dlBtn') as HTMLAnchorElement;
		dl.href = URL.createObjectURL(new Blob(['OLD-SRT'], { type: 'text/plain' }));
		dl.download = 'lesson.srt';
		item.dlFilename = 'lesson.srt';
		T.renderBatchQueue();
		T.togglePreviewPanel(901);
		T.renderRightRail();
		T.syncStage();
	}, opts);
	await expect.poll(async () => page.evaluate(async () => !!(await (window as any).__t.draftDbRead())),
		{ timeout: 5000 }).toBe(true);
}

const readDraft = (page: Page) => page.evaluate(async () => (window as any).__t.draftDbRead());
async function waitDraftText(page: Page, text: string) {
	await expect.poll(async () => {
		const r = await readDraft(page);
		return r?.editor?.chunks?.map((c: any) => c.text).join('|') || '';
	}, { timeout: 8000 }).toContain(text);
}
async function reloadAccept(page: Page) {
	page.once('dialog', async (d) => { await d.accept(); });
	await page.reload();
	await page.waitForFunction(() => !!(window as any).__t);
}
const fireBeforeUnload = (page: Page) => page.evaluate(() => {
	const e = new Event('beforeunload', { cancelable: true });
	window.dispatchEvent(e);
	return e.defaultPrevented;
});
function stripLog(data: any) {
	const d = JSON.parse(JSON.stringify(data));
	delete d.exportedAt; delete d.environment;
	if (d.exportState) delete d.exportState.cpsThresholdSelected;
	for (const f of d.files || []) if (f.editorAtExport) { delete f.editorAtExport.draft; delete f.editorAtExport.dirty; } // dirty 依 D2 正規化為已套用
	return d;
}

test.describe('M1a 校對草稿自動保存', () => {
	test('D01 等值還原、dirty 正規化、silent 重產、log 等值、無影片狀態與載入核對', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await setup(page);
			await page.locator('.editor-row[data-idx="0"] .editor-text').fill('第一段校對後文字');
			await page.evaluate(() => {
				const T = (window as any).__t;
				T.railToggleReviewed(901, 0, true);
				T.evalIn('setEditorCurrentIndex(1); mergeEditorDirection(1);'); // 合併第2+3段（lineage/touched 等值）
				T.evalIn('deleteEditorSegment(_editorChunks.length - 1);'); // 刪除末段
				T.evalIn('setEditorCurrentIndex(1)');
				T.declareComplete();
			});
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			await waitDraftText(page, '第一段校對後文字');
			const before = await page.evaluate(() => {
				const T = (window as any).__t;
				return {
					state: T.evalIn(`({
						chunks: _editorChunks, original: _editorOriginal, current: _editorCurrentIndex,
						opCounts: _editorOpCounts, editTimes: _editorEditTimes,
						touched: Object.fromEntries(Object.entries(_editorTouched).map(([k,v])=>[k,[...v].sort()])),
						lineage: [..._editorEidLineage.entries()], declared: _completionDeclared,
						reviewed: [..._rail.reviewed].map((k) => k.split(':')[1]).sort(),
					})`),
					log: T.buildLogData(),
				};
			});
			expect(before.state.opCounts.apply).toBe(0);
			await reloadAccept(page);
			const banner = page.locator('#draftBanner');
			await expect(banner).toBeVisible({ timeout: 8000 });
			await expect(banner).toContainText('lesson.mp4');
			await expect(banner).toContainText('完整辨識提示詞只存在這台裝置');
			await expect(banner).toContainText('影片檔本身沒有保存');
			await page.locator('#btnDraftContinue').click();
			await expect(page.locator('.editor-row[data-idx="0"] .editor-text')).toHaveValue('第一段校對後文字');
			await expect(page.locator('#editorDirtyNote')).toBeHidden(); // dirty 正規化為已套用
			await expect(page.locator('#draftSaveStatus')).toContainText('未套用編輯已視為已套用');
			await expect(page.locator('#completionZone')).toBeVisible();
			await expect(page.locator('.draft-no-media')).toBeVisible();
			await expect(page.locator('.preview-media-el')).toHaveCount(0);
			await expect(page.locator('.focus-replay')).toBeDisabled();
			await expect(page.locator('.burnin-ass-btn').first()).toBeDisabled();
			const after = await page.evaluate(() => {
				const T = (window as any).__t;
				return {
					state: T.evalIn(`({
						chunks: _editorChunks, original: _editorOriginal, current: _editorCurrentIndex,
						opCounts: _editorOpCounts, editTimes: _editorEditTimes,
						touched: Object.fromEntries(Object.entries(_editorTouched).map(([k,v])=>[k,[...v].sort()])),
						lineage: [..._editorEidLineage.entries()], declared: _completionDeclared,
						reviewed: [..._rail.reviewed].map((k) => k.split(':')[1]).sort(),
					})`),
					log: T.buildLogData(),
				};
			});
			expect(after.state).toEqual(before.state); // ops.apply 不因還原增加、editTimes 不變
			expect(stripLog(after.log)).toEqual(stripLog(before.log));
			expect(after.log.files[0].editorAtExport.draft.activeEditBasis).toBe('draft_restored');
			expect(after.log.files[0].editorAtExport.draft.restored).toBe(true);
			// 下載可用（silent 重產內容含校對文字）
			const dlText = await page.evaluate(async () => fetch((document.getElementById('dlBtn') as HTMLAnchorElement).href).then((r) => r.text()));
			expect(dlText).toContain('第一段校對後文字');
			// 不一致檔名 → 確認框取消，仍無影片
			await page.locator('#draftFileInput').setInputFiles({
				name: 'other.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(100, 'x'),
			});
			await expect(page.locator('#appDialog')).toBeVisible();
			await expect(page.locator('#appDialogText')).toContainText('檔名不同');
			await page.locator('#appDialogActions button[data-dialog-choice="cancel"]').click();
			await expect(page.locator('.draft-no-media')).toBeVisible();
			// 同名同大小（時長無法核對降級）→ 載入對照、重聽啟用
			await page.locator('#draftFileInput').setInputFiles({
				name: 'lesson.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(100, 'x'),
			});
			await expect(page.locator('.preview-media-el')).toHaveCount(1, { timeout: 8000 });
			await expect(page.locator('.focus-replay')).toBeEnabled();
			expect(await page.evaluate(() => (window as any).__t.batchQueue[0]._draftNoFile)).toBe(false);
		} finally { await ctx.close(); }
	});

	test('D02 IME 組字延後、hidden 與 pagehide persisted flush 最新真相', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await setup(page);
			const ta = page.locator('.editor-row[data-idx="1"] .editor-text');
			await ta.evaluate((el) => el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
			await ta.fill('組字中的文字');
			await page.waitForTimeout(600);
			let rec = await readDraft(page);
			expect(rec.editor.chunks[1].text).not.toContain('組字中的文字');
			await ta.evaluate((el) => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
			await waitDraftText(page, '組字中的文字');
			// hidden flush（不等 debounce）
			await page.locator('.editor-row[data-idx="2"] .editor-text').fill('切分頁前文字');
			await page.evaluate(() => {
				Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
				document.dispatchEvent(new Event('visibilitychange'));
			});
			await waitDraftText(page, '切分頁前文字');
			await page.evaluate(() => {
				Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
			});
			// pagehide persisted=true 仍 flush（bfcache 返回不以草稿覆蓋現況，保存本身照做）
			await page.locator('.editor-row[data-idx="3"] .editor-text').fill('pagehide文字');
			await page.evaluate(() => {
				const e = new Event('pagehide') as any;
				Object.defineProperty(e, 'persisted', { value: true });
				window.dispatchEvent(e);
			});
			await waitDraftText(page, 'pagehide文字');
			rec = await readDraft(page);
			expect(rec.meta.saveCount).toBeGreaterThan(1);
		} finally { await ctx.close(); }
	});

	test('D03 取代確認：稍後、加檔提示退場、開始前取消保留、同檔與批次文案', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await setup(page);
			await page.locator('.editor-row[data-idx="0"] .editor-text').fill('不可遺失的校對');
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			await waitDraftText(page, '不可遺失的校對');
			await reloadAccept(page);
			await expect(page.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
			await page.locator('#btnDraftLater').click();
			await expect(page.locator('#draftBanner')).toBeHidden();
			// 加異檔：提示卡不回來，開始辨識前確認；取消保留草稿
			await page.locator('#fileInput').setInputFiles({
				name: 'other.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(10, 'y'),
			});
			await expect(page.locator('#draftBanner')).toBeHidden();
			await page.locator('#startBtn').click();
			await expect(page.locator('#appDialog')).toBeVisible();
			await expect(page.locator('#appDialogText')).toContainText('尚未匯出處理紀錄');
			await expect(page.locator('#appDialogText')).toContainText('辨識其他檔案');
			await page.locator('#appDialogActions button[data-dialog-choice="cancel"]').click();
			expect((await readDraft(page)).editor.chunks[0].text).toContain('不可遺失的校對');
			// 同檔文案＋同意取代（直接呼叫 guard，不真的跑辨識）
			const sameP = page.evaluate(() => {
				(window as any).__p = (window as any).__t.draftBeforeStart([{ file: { name: 'lesson.mp4' } }]);
			});
			await sameP;
			await expect(page.locator('#appDialogText')).toContainText('重新辨識同一檔案');
			await page.locator('#appDialogActions button[data-dialog-choice="start"]').click();
			expect(await page.evaluate(() => (window as any).__p)).toBe(true);
			expect(await page.evaluate(() => (window as any).__t._draft.replacementApproved)).toBe(true);
			// 批次文案
			await page.evaluate(() => {
				(window as any).__t._draft.replacementApproved = false;
				(window as any).__p2 = (window as any).__t.draftBeforeStart([{ file: { name: 'a.mp4' } }, { file: { name: 'b.mp4' } }]);
			});
			await expect(page.locator('#appDialogText')).toContainText('批次辨識');
			await page.locator('#appDialogActions button[data-dialog-choice="cancel"]').click();
			expect(await page.evaluate(() => (window as any).__p2)).toBe(false);
		} finally { await ctx.close(); }
	});

	test('D04 清除不復活（in-flight 保存）＋session 抑制＋beforeunload 攔截', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await setup(page);
			await page.locator('.editor-row[data-idx="0"] .editor-text').fill('清除前校對');
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			await waitDraftText(page, '清除前校對');
			// in-flight 慢保存中清除：不得復活
			await page.evaluate(() => { (window as any).__t._draftTestHooks.delaySaveMs = 900; });
			await page.locator('.editor-row[data-idx="1"] .editor-text').fill('慢保存文字');
			await page.evaluate(() => { (window as any).__t.draftFlushSave('slow'); });
			await page.locator('#editorMoreBtn').click();
			await page.locator('#btnClearDraft').click();
			await expect(page.locator('#appDialogText')).toContainText('停用自動保存');
			await page.locator('#appDialogActions button[data-dialog-choice="clear"]').click();
			await expect(page.locator('#draftSaveStatus')).toContainText('本次停用自動保存');
			await page.waitForTimeout(1400);
			expect(await readDraft(page)).toBeNull();
			// session 抑制：再編輯不保存；有進度 beforeunload 攔
			await page.evaluate(() => { (window as any).__t._draftTestHooks.delaySaveMs = 0; });
			await page.locator('.editor-row[data-idx="2"] .editor-text').fill('抑制後文字');
			await page.waitForTimeout(600);
			expect(await readDraft(page)).toBeNull();
			expect(await fireBeforeUnload(page)).toBe(true);
			await reloadAccept(page);
			await page.waitForTimeout(800);
			await expect(page.locator('#draftBanner')).toBeHidden();
		} finally { await ctx.close(); }
	});

	test('D05 多分頁 revision 守衛：舊分頁不覆蓋新分頁草稿', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await setup(page);
			await page.locator('.editor-row[data-idx="0"] .editor-text').fill('分頁一文字');
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			await waitDraftText(page, '分頁一文字');
			const page2 = await ctx.newPage();
			await exposeInternals(page2, HOOKS);
			await page2.goto(BASE_URL);
			await page2.waitForFunction(() => !!(window as any).__t);
			await expect(page2.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
			await page2.locator('#btnDraftContinue').click();
			await expect(page2.locator('.editor-row[data-idx="0"] .editor-text')).toHaveValue('分頁一文字');
			await page2.locator('.editor-row[data-idx="0"] .editor-text').fill('分頁二最新文字');
			await page2.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			await waitDraftText(page2, '分頁二最新文字');
			// 舊分頁再編輯保存 → conflict，不覆蓋
			await page.locator('.editor-row[data-idx="0"] .editor-text').fill('分頁一覆蓋嘗試');
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			await expect(page.locator('#draftSaveStatus')).toContainText('其他分頁更新');
			expect((await readDraft(page)).editor.chunks[0].text).toContain('分頁二最新文字');
			await page2.close();
		} finally { await ctx.close(); }
	});

	test('D06 版本過新捨棄＋保存失敗舊草稿保留與誠實狀態', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await page.evaluate(async () => {
				const db = await new Promise<any>((resolve, reject) => {
					const req = indexedDB.open('whisper-proofreading-draft', 1);
					req.onupgradeneeded = () => req.result.createObjectStore('drafts');
					req.onsuccess = () => resolve(req.result);
					req.onerror = () => reject(req.error);
				});
				await new Promise<void>((resolve, reject) => {
					const tx = db.transaction('drafts', 'readwrite');
					tx.objectStore('drafts').put({ schemaVersion: 99, meta: { revision: 1 } }, 'current');
					tx.oncomplete = () => resolve();
					tx.onerror = () => reject(tx.error);
				});
			});
			await reloadAccept(page);
			await expect(page.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
			await expect(page.locator('#draftBanner')).toContainText('無法還原');
			await expect(page.locator('#btnDraftContinue')).toBeHidden();
			await page.locator('#btnDraftDiscard').click();
			await page.locator('#appDialogActions button[data-dialog-choice="discard"]').click();
			await expect.poll(async () => readDraft(page), { timeout: 5000 }).toBeNull();
			// 保存失敗：舊草稿保留、狀態誠實、beforeunload 攔
			await setup(page);
			await page.locator('.editor-row[data-idx="0"] .editor-text').fill('失敗前已保存');
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			await waitDraftText(page, '失敗前已保存');
			await page.evaluate(() => { (window as any).__t._draftTestHooks.failNextSave = true; });
			await page.locator('.editor-row[data-idx="1"] .editor-text').fill('失敗那次文字');
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			await expect(page.locator('#draftSaveStatus')).toContainText('保存失敗');
			expect((await readDraft(page)).editor.chunks[1].text).not.toContain('失敗那次文字');
			expect(await fireBeforeUnload(page)).toBe(true);
			// 下一次保存成功累計 saveFailures
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('retry'); });
			await waitDraftText(page, '失敗那次文字');
			expect((await readDraft(page)).meta.saveFailures).toBeGreaterThanOrEqual(1);
		} finally { await ctx.close(); }
	});

	test('D07 保存守衛：running／綁定檔移除／restoring 不寫不刪', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await setup(page);
			await page.locator('.editor-row[data-idx="0"] .editor-text').fill('守衛基準文字');
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			await waitDraftText(page, '守衛基準文字');
			const rev = (await readDraft(page)).meta.revision;
			await page.evaluate(async () => {
				const T = (window as any).__t;
				T.evalIn('isRunning = true');
				T.evalIn("_editorChunks[0].text = 'running中不該存'; markEditorEdited();");
				await T.draftFlushSave('guard');
				T.evalIn('isRunning = false');
			});
			expect((await readDraft(page)).meta.revision).toBe(rev);
			await page.evaluate(async () => {
				const T = (window as any).__t;
				T._draft.restoring = true;
				T.evalIn("_editorChunks[0].text = '還原中不該存';");
				await T.draftFlushSave('guard');
				T._draft.restoring = false;
				T.batchQueue.splice(0, T.batchQueue.length);
				await T.draftFlushSave('guard');
			});
			const rec = await readDraft(page);
			expect(rec.meta.revision).toBe(rev);
			expect(rec.editor.chunks[0].text).toContain('守衛基準文字');
		} finally { await ctx.close(); }
	});

	test('D08 1169×562 狀態列同屏不溢出＋745 段保存耗時', async ({ browser }) => {
		test.setTimeout(120_000);
		const { ctx, page } = await open(browser, 1169, 562);
		try {
			await setup(page, { segments: 745 });
			await page.locator('.editor-row[data-idx="0"] .editor-text').fill('七四五段校對');
			const ms = await page.evaluate(async () => {
				const t0 = performance.now();
				await (window as any).__t.draftFlushSave('perf');
				return performance.now() - t0;
			});
			console.log(`[round43] 745 段草稿保存耗時 ${Math.round(ms)}ms`);
			expect(ms).toBeLessThan(3000);
			expect((await readDraft(page)).editor.chunks.length).toBe(745);
			await expect(page.locator('#draftSaveStatus')).toBeVisible();
			const geo = await page.evaluate(() => {
				const el = document.getElementById('draftSaveStatus')!;
				const r = el.getBoundingClientRect();
				return { right: r.right, height: r.height, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth };
			});
			expect(geo.right).toBeLessThanOrEqual(1169);
			expect(geo.height).toBeLessThanOrEqual(28);
			expect(geo.scrollW).toBeLessThanOrEqual(geo.innerW + 1);
		} finally { await ctx.close(); }
	});

	test('D09 強制使用不一致檔案、log 匯出標記、零進度草稿文案', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await setup(page);
			// 零進度：未編輯直接重開，提示卡明示尚無校對進度
			await reloadAccept(page);
			await expect(page.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
			await expect(page.locator('#draftBanner')).toContainText('尚無校對進度');
			await page.locator('#btnDraftContinue').click();
			await expect(page.locator('.draft-no-media')).toBeVisible();
			// 強制使用不一致檔案：log 標記 forced、snapshot 檔名不改
			await page.locator('#draftFileInput').setInputFiles({
				name: 'wrong.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(50, 'z'),
			});
			await expect(page.locator('#appDialog')).toBeVisible();
			await page.locator('#appDialogActions button[data-dialog-choice="force"]').click();
			await expect(page.locator('.preview-media-el')).toHaveCount(1, { timeout: 8000 });
			const forced = await page.evaluate(() => {
				const T = (window as any).__t;
				return {
					logForced: T.buildLogData().files[0].editorAtExport.draft.forcedFileMismatch,
					snapName: T.batchQueue[0].snapshot.file.name,
					fileName: T.batchQueue[0].file.name,
				};
			});
			expect(forced).toEqual({ logForced: true, snapName: 'lesson.mp4', fileName: 'wrong.mp4' });
			// 匯出 log 後草稿 meta 記 logExportedAt
			await page.evaluate(() => { (window as any).__t.evalIn('log("測試紀錄", "ok")'); });
			const dl = page.waitForEvent('download');
			await page.locator('#btnExportLog').click();
			await dl;
			await expect.poll(async () => (await readDraft(page))?.meta?.logExportedAt, { timeout: 8000 }).toBeTruthy();
		} finally { await ctx.close(); }
	});
});
