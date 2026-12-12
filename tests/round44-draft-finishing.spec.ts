// tests/round44-draft-finishing.spec.ts — M1b 校對草稿收尾（覆核 §5.2 八項）
//   E01 舊分頁清除不誤刪＋conflict 清除 disabled＋出口文案＋log conflict 欄位
//   E02 過期提示卡：取代確認／捨棄重讀刷新重新確認、繼續還原最新版
//   E03 編輯中提早警告：toast 去重、revision 守衛仍擋、BC payload 最小化
//   E04 階段可見性：running／suppressed／稍後再說不重彈但開始仍攔
//   E05 BC 缺席降級（保存時 conflict）＋focus 重讀 fallback 提早警告
//   E06 persist mock 三態：每 session 至多申請一次、保存不受影響、UI 無持久宣稱
//   E07 文案斷言（宣告完成標題／段數／清除身分／undo／網站資料）＋1169×562 同屏
//   E08 round43 全綠由獨立執行驗證（本檔不刪減 round43 斷言）
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail', 'togglePreviewPanel',
	'syncStage', 'buildLogData', '_rail', '_draft', '_draftTestHooks', 'draftDbRead', 'draftFlushSave',
	'draftScheduleSave', 'draftBeforeStart', 'declareComplete', 'railToggleReviewed'];

type OpenOpts = { width?: number; height?: number; noBC?: boolean; persistMode?: string };

async function initPage(page: Page, opts: OpenOpts = {}) {
	await exposeInternals(page, HOOKS);
	await page.addInitScript(({ noBC, persistMode }) => {
		const w = window as any;
		w.__toasts = [];
		w.toast = (m: string) => { w.__toasts.push(String(m)); };
		if (noBC) {
			try { Object.defineProperty(window, 'BroadcastChannel', { value: undefined, configurable: true }); } catch (_) {}
		}
		if (persistMode) {
			w.__persistCalls = { persisted: 0, persist: 0 };
			try {
				Object.defineProperty(navigator, 'storage', {
					configurable: true,
					value: {
						persisted: async () => { w.__persistCalls.persisted++; return persistMode === 'approved'; },
						persist: async () => { w.__persistCalls.persist++; return persistMode === 'grant'; },
					},
				});
			} catch (_) {}
		}
	}, { noBC: !!opts.noBC, persistMode: opts.persistMode || '' });
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
}

async function open(browser: Browser, opts: OpenOpts = {}) {
	const ctx = await browser.newContext({
		serviceWorkers: 'block',
		viewport: { width: opts.width || 1440, height: opts.height || 900 },
	});
	const page = await ctx.newPage();
	await initPage(page, opts);
	return { ctx, page };
}

async function newPage(ctx: BrowserContext, opts: OpenOpts = {}) {
	const page = await ctx.newPage();
	await initPage(page, opts);
	return page;
}

async function setup(page: Page) {
	await page.evaluate(() => {
		const T = (window as any).__t;
		document.getElementById('resultCard')?.classList.add('show');
		const chunks = Array.from({ length: 4 }, (_, i) => ({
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
				recognition: { stats: { segments: 4, cps: { tooFastByThreshold: { '12': 0 } } }, review: { total: 2, byKind: { suspect: 2 }, byCode: { speed: 2 }, regions: { total: 2, byKind: { suspect: 2 }, mixed: 0 } }, reviewMarks: marks, skippedCount: 0, gapFillFailures: 0, workerReloads: 0 },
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
	});
	await expect.poll(async () => page.evaluate(async () => !!(await (window as any).__t.draftDbRead())),
		{ timeout: 5000 }).toBe(true);
}

const readDraft = (page: Page) => page.evaluate(async () => (window as any).__t.draftDbRead());
const toasts = (page: Page) => page.evaluate(() => (window as any).__toasts as string[]);
async function editFlush(page: Page, idx: number, text: string) {
	await page.locator(`.editor-row[data-idx="${idx}"] .editor-text`).fill(text);
	await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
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

test.describe('M1b 校對草稿收尾', () => {
	test('E01 舊分頁清除不誤刪、conflict 清除 disabled、出口文案與 log conflict', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser, { noBC: true }); // 無 BC：清除守衛本身擋下
		try {
			await setup(page);
			await editFlush(page, 0, '分頁一文字');
			const page2 = await newPage(ctx);
			await expect(page2.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
			await page2.locator('#btnDraftContinue').click();
			await editFlush(page2, 0, '分頁二最新文字');
			// 舊分頁按清除 → 不刪最新草稿、顯示取消文案
			await page.locator('#editorMoreBtn').click();
			await expect(page.locator('#btnClearDraft')).toBeEnabled();
			await page.locator('#btnClearDraft').click();
			await expect.poll(async () => (await toasts(page)).join('\n'), { timeout: 5000 })
				.toContain('本分頁的清除已取消');
			expect((await toasts(page)).join('\n')).toContain('要清除請到最新分頁操作');
			await expect(page.locator('#appDialog')).toBeHidden();
			expect((await readDraft(page)).editor.chunks[0].text).toContain('分頁二最新文字');
			// conflict 後清除 disabled、狀態列含出口步驟
			await expect(page.locator('#btnClearDraft')).toBeDisabled();
			const status = page.locator('#draftSaveStatus');
			await expect(status).toContainText('已停止自動保存');
			await expect(status).toContainText('重新整理本分頁');
			await expect(status).toContainText('繼續校對');
			await expect(status).toContainText('請在最新分頁匯出');
			const logConflict = await page.evaluate(() =>
				(window as any).__t.buildLogData().files[0].editorAtExport.draft.conflict);
			expect(logConflict).toBe(true);
			await page2.close();
		} finally { await ctx.close(); }
	});

	test('E02 過期提示卡：取代確認與捨棄重讀刷新、繼續還原最新版', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await setup(page);
			await editFlush(page, 0, '第一版校對');
			const prep = await newPage(ctx, { noBC: true }); // 無 BC 製造過期提示卡
			await expect(prep.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
			await expect(prep.locator('#draftBanner')).toContainText('已改 1 段');
			await editFlush(page, 1, '第二版新增校對'); // 已改 2 段
			// 取代確認以最新進度組文案
			await prep.evaluate(() => {
				(window as any).__p = (window as any).__t.draftBeforeStart([{ file: { name: 'other.mp4' } }]);
			});
			await expect(prep.locator('#appDialogText')).toContainText('已改 2 段');
			await expect(prep.locator('#appDialogText')).toContainText('尚未匯出處理紀錄');
			await prep.locator('#appDialogActions button[data-dialog-choice="cancel"]').click();
			expect(await prep.evaluate(() => (window as any).__p)).toBe(false);
			// 捨棄點擊重讀：他分頁再更新後以過期提示卡捨棄（evaluate click 不觸發 focus fallback），
			// 不符先刷新提示卡要求重新確認，不刪
			await editFlush(page, 2, '第三版新增校對'); // 已改 3 段
			await expect(prep.locator('#draftBanner')).not.toContainText('已改 3 段');
			await prep.evaluate(() => (document.getElementById('btnDraftDiscard') as HTMLButtonElement).click());
			await expect.poll(async () => (await toasts(prep)).join('\n'), { timeout: 5000 })
				.toContain('請確認最新進度後再決定是否捨棄');
			await expect(prep.locator('#draftBanner')).toContainText('已改 3 段');
			expect((await readDraft(prep)).editor.chunks[2].text).toContain('第三版新增校對');
			// 再次捨棄：確認文案為最新進度＋段數，取消保留
			await prep.locator('#btnDraftDiscard').click();
			await expect(prep.locator('#appDialogText')).toContainText('共 4 段');
			await expect(prep.locator('#appDialogText')).toContainText('已改 3 段');
			await prep.locator('#appDialogActions button[data-dialog-choice="cancel"]').click();
			// 繼續校對重讀還原最新版
			await prep.locator('#btnDraftContinue').click();
			await expect(prep.locator('.editor-row[data-idx="2"] .editor-text')).toHaveValue('第三版新增校對');
			await prep.close();
		} finally { await ctx.close(); }
	});

	test('E03 編輯中提早警告 toast 去重、守衛仍擋、BC payload 最小化', async ({ browser }) => {
		test.setTimeout(90_000);
		const { ctx, page } = await open(browser);
		try {
			await setup(page);
			await editFlush(page, 0, '分頁一文字');
			await page.evaluate(() => {
				const w = window as any;
				w.__bcMsgs = [];
				w.__bcListen = new BroadcastChannel('whisper-draft');
				w.__bcListen.onmessage = (e: MessageEvent) => w.__bcMsgs.push(e.data);
				w.__toasts = [];
			});
			const page2 = await newPage(ctx);
			await expect(page2.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
			await page2.locator('#btnDraftContinue').click();
			await editFlush(page2, 0, '分頁二最新文字');
			await editFlush(page2, 1, '分頁二第二處');
			await editFlush(page2, 2, '分頁二第三處');
			// 本分頁自己編輯前即已警告（提早告知），且只 toast 一次
			await expect(page.locator('#draftSaveStatus')).toContainText('已停止自動保存', { timeout: 8000 });
			await expect(page.locator('#draftSaveStatus')).toContainText('繼續校對');
			const conflictToasts = (await toasts(page)).filter((t) => t.includes('停止自動保存'));
			expect(conflictToasts.length).toBe(1);
			await expect(page.locator('#btnClearDraft')).toBeDisabled();
			// payload 只含最小欄位，不帶字幕／檔名
			const msgs = await page.evaluate(() => (window as any).__bcMsgs);
			expect(msgs.length).toBeGreaterThan(0);
			for (const m of msgs) {
				expect(Object.keys(m).sort()).toEqual(['fingerprint', 'revision', 'savedAt', 'sessionId', 'type']);
				expect(['saved', 'discarded', 'cleared', 'replaced']).toContain(m.type);
			}
			expect(JSON.stringify(msgs)).not.toContain('分頁二');
			expect(JSON.stringify(msgs)).not.toContain('lesson.mp4');
			// 之後編輯不覆蓋（revision 守衛仍是唯一真相）
			await page.locator('.editor-row[data-idx="0"] .editor-text').fill('分頁一覆蓋嘗試');
			await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
			expect((await readDraft(page)).editor.chunks[0].text).toContain('分頁二最新文字');
			await page2.close();
		} finally { await ctx.close(); }
	});

	test('E04 階段可見性：稍後再說不重彈但開始仍攔、running 與 suppressed 不打擾', async ({ browser }) => {
		test.setTimeout(120_000);
		// 稍後再說＋running
		{
			const { ctx, page } = await open(browser);
			try {
				await setup(page);
				await editFlush(page, 0, '第一版校對');
				const prep = await newPage(ctx);
				await expect(prep.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
				await prep.locator('#btnDraftLater').click();
				await expect(prep.locator('#draftBanner')).toBeHidden();
				await editFlush(page, 1, '第二版校對');
				await prep.waitForTimeout(600);
				await expect(prep.locator('#draftBanner')).toBeHidden(); // 新 revision 不重彈
				const pendingRev = await prep.evaluate(() => (window as any).__t._draft.pendingRecord?.meta?.revision);
				expect(pendingRev).toBe((await readDraft(prep)).meta.revision);
				// 開始辨識仍被取代確認攔
				await prep.locator('#fileInput').setInputFiles({
					name: 'other.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(10, 'y'),
				});
				await prep.locator('#startBtn').click();
				await expect(prep.locator('#appDialogText')).toContainText('已改 2 段');
				await prep.locator('#appDialogActions button[data-dialog-choice="cancel"]').click();
				// running：不彈卡、不 toast，只更新 pending
				await prep.evaluate(() => {
					(window as any).__t.evalIn('isRunning = true');
					(window as any).__toasts = [];
				});
				await editFlush(page, 2, '第三版校對');
				await prep.waitForTimeout(600);
				await expect(prep.locator('#draftBanner')).toBeHidden();
				expect((await toasts(prep)).filter((t) => t.includes('草稿'))).toEqual([]);
				const runPendingRev = await prep.evaluate(() => (window as any).__t._draft.pendingRecord?.meta?.revision);
				expect(runPendingRev).toBe((await readDraft(prep)).meta.revision);
				await prep.evaluate(() => { (window as any).__t.evalIn('isRunning = false'); });
				await prep.close();
			} finally { await ctx.close(); }
		}
		// suppressed：清除後收到 saved 事件不復活警告
		{
			const { ctx, page } = await open(browser);
			try {
				await setup(page);
				await editFlush(page, 0, '清除前校對');
				await page.locator('#editorMoreBtn').click();
				await page.locator('#btnClearDraft').click();
				await page.locator('#appDialogActions button[data-dialog-choice="clear"]').click();
				await expect(page.locator('#draftSaveStatus')).toContainText('本次停用自動保存');
				await page.evaluate(() => { (window as any).__toasts = []; });
				const page2 = await newPage(ctx);
				await page2.waitForTimeout(600);
				await setup(page2); // 他分頁新草稿保存 → saved 事件
				await editFlush(page2, 0, '他分頁新草稿');
				await page.waitForTimeout(600);
				await expect(page.locator('#draftSaveStatus')).toContainText('本次停用自動保存');
				expect(await page.evaluate(() => (window as any).__t._draft.conflict)).toBe(false);
				expect((await toasts(page)).filter((t) => t.includes('停止自動保存'))).toEqual([]);
				expect((await readDraft(page)).editor.chunks[0].text).toContain('他分頁新草稿');
				await page2.close();
			} finally { await ctx.close(); }
		}
	});

	test('E05 BC 缺席降級為保存時 conflict、focus 重讀提早警告', async ({ browser }) => {
		test.setTimeout(120_000);
		// BC 缺席：行為退回 M1a（自己保存時才 conflict），不更差
		{
			const { ctx, page } = await open(browser, { noBC: true });
			try {
				await setup(page);
				await editFlush(page, 0, '分頁一文字');
				const page2 = await newPage(ctx);
				await expect(page2.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
				await page2.locator('#btnDraftContinue').click();
				await editFlush(page2, 0, '分頁二最新文字');
				await page.waitForTimeout(600);
				await expect(page.locator('#draftSaveStatus')).not.toContainText('已停止自動保存');
				await page.locator('.editor-row[data-idx="0"] .editor-text').fill('分頁一覆蓋嘗試');
				await page.evaluate(async () => { await (window as any).__t.draftFlushSave('test'); });
				await expect(page.locator('#draftSaveStatus')).toContainText('已停止自動保存');
				expect((await readDraft(page)).editor.chunks[0].text).toContain('分頁二最新文字');
				await page2.close();
			} finally { await ctx.close(); }
		}
		// focus fallback：無 BC 也能在回到前景時提早警告
		{
			const { ctx, page } = await open(browser, { noBC: true });
			try {
				await setup(page);
				await editFlush(page, 0, '分頁一文字');
				const page2 = await newPage(ctx);
				await expect(page2.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
				await page2.locator('#btnDraftContinue').click();
				await editFlush(page2, 0, '分頁二最新文字');
				await page.evaluate(() => window.dispatchEvent(new Event('focus')));
				await expect(page.locator('#draftSaveStatus')).toContainText('已停止自動保存', { timeout: 8000 });
				await expect(page.locator('#draftSaveStatus')).toContainText('繼續校對');
				await page2.close();
			} finally { await ctx.close(); }
		}
	});

	test('E06 persist 三態：已核准不重申請、核准／拒絕每 session 至多一次且保存不受影響', async ({ browser }) => {
		test.setTimeout(120_000);
		for (const mode of ['approved', 'grant', 'deny']) {
			const { ctx, page } = await open(browser, { persistMode: mode });
			try {
				await setup(page);
				await editFlush(page, 0, `persist-${mode} 第一處`);
				await editFlush(page, 1, `persist-${mode} 第二處`);
				await expect.poll(async () => page.evaluate(() => (window as any).__persistCalls.persisted),
					{ timeout: 5000 }).toBeGreaterThanOrEqual(1);
				const calls = await page.evaluate(() => (window as any).__persistCalls);
				if (mode === 'approved') expect(calls.persist).toBe(0);
				else expect(calls.persist).toBe(1);
				// 保存不受影響、UI 無持久宣稱
				expect((await readDraft(page)).editor.chunks[1].text).toContain('第二處');
				const bodyText = await page.evaluate(() => document.body.innerText);
				expect(bodyText).not.toContain('已持久保存');
				expect(bodyText).not.toContain('保證不會被清除');
				expect(bodyText).not.toContain('草稿不會被清除');
			} finally { await ctx.close(); }
		}
	});

	test('E07 文案斷言與 1169×562 長警告同屏不溢出', async ({ browser }) => {
		test.setTimeout(120_000);
		const { ctx, page } = await open(browser, { width: 1169, height: 562 });
		try {
			await setup(page);
			await editFlush(page, 0, '完成堂校對');
			await page.evaluate(async () => {
				const T = (window as any).__t;
				T.declareComplete();
				await T.draftFlushSave('test');
			});
			await reloadAccept(page);
			const banner = page.locator('#draftBanner');
			await expect(banner).toBeVisible({ timeout: 8000 });
			await expect(page.locator('#draftBannerTitle')).toContainText('已完成編輯的校對草稿');
			await expect(banner).toContainText('共 4 段');
			await expect(banner).toContainText('清除瀏覽器網站資料會連草稿一起刪除');
			await expect(banner).toContainText('長期未使用或空間不足時回收');
			// 捨棄確認含段數
			await page.locator('#btnDraftDiscard').click();
			await expect(page.locator('#appDialogText')).toContainText('共 4 段');
			await page.locator('#appDialogActions button[data-dialog-choice="cancel"]').click();
			// 還原提示含 undo 未保存
			await page.evaluate(() => { (window as any).__toasts = []; });
			await page.locator('#btnDraftContinue').click();
			await expect(page.locator('.editor-row[data-idx="0"] .editor-text')).toHaveValue('完成堂校對');
			await expect.poll(async () => (await toasts(page)).join('\n'), { timeout: 5000 })
				.toContain('復原上一步紀錄未隨草稿保存');
			// 清除確認含檔名／段數／進度／最後保存＋已下載不受影響
			await page.locator('#editorMoreBtn').click();
			await page.locator('#btnClearDraft').click();
			const dialogText = page.locator('#appDialogText');
			await expect(dialogText).toContainText('lesson.mp4');
			await expect(dialogText).toContainText('共 4 段');
			await expect(dialogText).toContainText('最後保存');
			await expect(dialogText).toContainText('已下載的字幕不受影響');
			await page.locator('#appDialogActions button[data-dialog-choice="cancel"]').click();
			// 他分頁更新 → 長 conflict 文案同屏不溢出（狀態列槽位、title 帶全文）
			const page2 = await newPage(ctx);
			await expect(page2.locator('#draftBanner')).toBeVisible({ timeout: 8000 });
			await page2.locator('#btnDraftContinue').click();
			await editFlush(page2, 0, '他分頁最新文字');
			await expect(page.locator('#draftSaveStatus')).toContainText('已停止自動保存', { timeout: 8000 });
			const geo = await page.evaluate(() => {
				const el = document.getElementById('draftSaveStatus')!;
				const r = el.getBoundingClientRect();
				return {
					right: r.right, height: r.height, title: el.title,
					scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
				};
			});
			expect(geo.right).toBeLessThanOrEqual(1169);
			expect(geo.height).toBeLessThanOrEqual(28);
			expect(geo.scrollW).toBeLessThanOrEqual(geo.innerW + 1);
			expect(geo.title).toContain('請在最新分頁匯出');
			await page2.close();
		} finally { await ctx.close(); }
	});
});
