// tests/round30-measurement.spec.ts — 精準度案一量測包
//   M-01 統計與模擬純函式：CPS 四檔／過短四檔／分布／自動合併模擬／啟發式模擬
//   M-02 雙口徑：辨識基線凍結、改設定不污染快照、編輯後 export_stage 與太快兩組、JSON 可 parse
//   M-03 隱私分級：預設含待確認逐條、不含全文與提示詞原文；勾選完整快照雙處鏡像後才含
//   M-04 組裝失敗 log 仍可匯出（檔頭＋逐行＋頁尾保留）
//   M-05 批次 files/totals＋完成區量測摘要＋手機無橫捲
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['batchQueue', 'initEditor', 'freezeRecognitionSnapshot', 'buildLogText', 'buildLogData',
	'measureChunkStats', 'measureAutoMergeSim', 'measureHeuristicSim', 'log', 'syncCompletionUi', 'renderBatchQueue', 'renderRightRail'];

async function ctxWith(browser: Browser, width = 1440, height = 900) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height } });
}

/** 造一個已辨識單檔：基線含太快段與待確認，凍結快照，開編輯器。 */
async function setupMeasured(page: Page) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate(() => {
		const T = (window as any).__t;
		document.getElementById('resultCard')?.classList.add('show');
		const chunks = [
			{ timestamp: [0, 1], text: '這一段文字非常多而且時間非常短促' }, // 16 字/1s → CPS 16
			{ timestamp: [2, 5], text: '待確認段落的辨識文字' },
			{ timestamp: [6, 9], text: '祕密全文段不應出現在預設紀錄' },
			{ timestamp: [10, 10.5], text: '短' },
			{ timestamp: [11, 14], text: '正常速度的段落文字內容' },
		];
		const item = {
			id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], 'lesson.mp4', { type: 'video/mp4' }),
			chunks: JSON.parse(JSON.stringify(chunks)),
			reviewMarks: [{ startSec: 1.5, endSec: 5, reason: '這段可能漏字', kind: 'seam' }],
		};
		T.batchQueue.push(item);
		T.freezeRecognitionSnapshot(item, {
			chunks, reviewMarks: item.reviewMarks, totalSec: 14, elapsedSec: 3.5, skippedCount: 0,
			measure: {
				settings: { model: 'Xenova/whisper-base', language: 'zh', task: 'transcribe', userPrompt: '祕密提示詞原文',
					promptText: '祕密提示詞原文＋引導', useDictInPrompt: false, shortPrompt: false, vadEnabled: true,
					normalizeEnabled: true, diarizationEnabled: false, threadsSetting: 'auto', outFormatAtRecognition: 'srt',
					dictEntries: 304, dictJson: '[]', promptMaxTokens: 200 },
				backend: 'wasm', dtype: { encoder_model: 'fp32', decoder_model_merged: 'fp32' }, transformersVersion: '4.3.0',
				uvrEnabled: false, uvr: null, postCfg: { fuzzy: true, fuzzyThreshold: 0.75, hallucGap: 3, hallucSpeed: 12 },
				postAudit: { steps: [{ step: 'fuzzy', changedSegments: 1, segmentsBefore: 5, segmentsAfter: 5, changedIndexes: [1], examples: [{ index: 1, before: '抗體結溝', after: '抗體結構' }] }] },
				audioMeta: { decode: { decodedSampleRate: 44100, channels: 2, channelRms: [0.1, 0.09] }, normalize: { applied: true, rmsBefore: 0.1, rmsAfter: 0.2 }, storage: 'memory' },
				vadMeta: { method: 'silero', threshold: 0.5, speechSegments: 4, speechSec: 12, speechRatio: 0.85, longestSilenceSec: 1 },
				plan: { usedVad: true, windows: 1, windowsWithoutPacking: 2, skippedSilenceSec: 2, speechSegments: 4, speechSec: 12, workSec: 12, chunkSec: 30, strideSec: 5 },
				perf: { segs: 1, ms: 3000 }, promptInfo: { used: 42, total: 50 }, promptLeak: { segments: 0, words: 0 },
				skippedWindows: [], errorKinds: {},
			},
		});
		T.initEditor(JSON.parse(JSON.stringify(chunks)), 'srt', 901);
		T.log('▸ 開始辨識：lesson.mp4', 'info');
		T.renderBatchQueue(); T.renderRightRail(); T.syncCompletionUi();
	});
}

function parseLogData(text: string) {
	const m = text.match(/=== WHISPER-LOG-DATA v1 BEGIN ===\n([\s\S]*?)\n=== WHISPER-LOG-DATA v1 END ===/);
	expect(m, 'log 應含 WHISPER-LOG-DATA 區塊').toBeTruthy();
	return JSON.parse(m![1]);
}

test.describe('精準度案一量測包', () => {
	test('M-01 統計與模擬純函式正確', async ({ browser }) => {
		const ctx = await ctxWith(browser); const page = await ctx.newPage();
		await exposeInternals(page, HOOKS); await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		const r = await page.evaluate(() => {
			const T = (window as any).__t;
			const chunks = [
				{ timestamp: [0, 1], text: '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸' }, // 20 字/1s CPS20
				{ timestamp: [2, 3], text: '一二三四五六七八九' }, // 9/1 CPS9（不 >9）
				{ timestamp: [4, 5], text: '一二三四五六七八九十甲乙丙' }, // 13 CPS13
				{ timestamp: [6, 6.5], text: '短' },
				{ timestamp: [7, 10], text: '謝謝大家收看' },
			];
			return { stats: T.measureChunkStats(chunks), sim: T.measureAutoMergeSim(chunks), heur: T.measureHeuristicSim(chunks) };
		});
		expect(r.stats.segments).toBe(5);
		expect(r.stats.cps.tooFastByThreshold).toEqual({ '7': 3, '9': 2, '12': 2, '15': 1 });
		expect(r.stats.cps.distribution.max).toBeCloseTo(20, 5);
		expect(r.stats.tooShortByThreshold['1.0']).toBe(1);
		expect(r.sim['1.0'].mergedCount).toBeGreaterThanOrEqual(1);
		expect(r.sim['1.0'].segmentsAfter).toBeLessThan(5);
		expect(r.heur.speed9.total).toBeGreaterThanOrEqual(r.heur.speed15.total);
		expect(r.heur.speed12.byCode.phrase).toBe(1);
		await ctx.close();
	});

	test('M-02 雙口徑凍結、改設定不污染、編輯後階段與兩組太快', async ({ browser }) => {
		const ctx = await ctxWith(browser); const page = await ctx.newPage();
		await setupMeasured(page);
		const before = await page.evaluate(() => (window as any).__t.buildLogText());
		const d0 = parseLogData(before);
		expect(d0.schemaVersion).toBe(1);
		expect(d0.exportStage).toBe('recognition_done');
		expect(d0.files).toHaveLength(1);
		expect(d0.files[0].settings.model).toBe('Xenova/whisper-base');
		expect(d0.files[0].settings.dtype.encoder_model).toBe('fp32');
		expect(d0.files[0].recognition.stats.cps.tooFastByThreshold['12']).toBe(1);
		expect(d0.files[0].recognition.review.total).toBe(1);
		expect(d0.files[0].simulations.autoMergeByThreshold['1.0']).toBeTruthy();
		expect(before).toContain('量測摘要');
		expect(before).toContain('── 共 ');
		// 改匯出格式（畫面設定）不污染基線快照，exportState 反映匯出當下
		await page.evaluate(() => { (document.getElementById('outFormat') as HTMLSelectElement).value = 'ass'; });
		// 編輯太快段縮短文字 → 匯出當下太快歸零，基線仍為 1
		await page.locator('.editor-text').first().fill('短句');
		const after = await page.evaluate(() => (window as any).__t.buildLogText());
		const d1 = parseLogData(after);
		expect(d1.exportStage).toBe('after_editing');
		expect(d1.exportState.outFormat).toBe('ass');
		expect(d1.files[0].settings.outFormatAtRecognition).toBe('srt');
		expect(d1.files[0].recognition.stats.cps.tooFastByThreshold['12']).toBe(1);
		expect(d1.files[0].editorAtExport.stats.cps.tooFastByThreshold['12']).toBe(0);
		expect(d1.files[0].editorAtExport.changedSegments).toBeGreaterThanOrEqual(1);
		expect(d1.files[0].editorAtExport.ops.textEditEvents).toBeGreaterThanOrEqual(1);
		await ctx.close();
	});

	test('M-03 隱私分級與勾選鏡像', async ({ browser }) => {
		const ctx = await ctxWith(browser); const page = await ctx.newPage();
		await setupMeasured(page);
		const def = await page.evaluate(() => (window as any).__t.buildLogText());
		expect(def).toContain('待確認段落的辨識文字'); // 待確認逐條預設含
		expect(def).toContain('抗體結溝'); // 改動範例預設含
		expect(def).not.toContain('祕密全文段不應出現在預設紀錄');
		expect(def).not.toContain('祕密提示詞原文');
		expect(def).toContain('不含字幕全文');
		// 勾選診斷區 → 完成區鏡像同步；完整快照才含全文與提示詞
		await page.evaluate(() => { document.getElementById('btnToggleLog')?.click(); });
		await page.locator('#chkFullSnapshotLog').check({ force: true });
		await expect(page.locator('#chkFullSnapshotCompletion')).toBeChecked();
		const full = await page.evaluate(() => (window as any).__t.buildLogText());
		expect(full).toContain('祕密全文段不應出現在預設紀錄');
		expect(full).toContain('祕密提示詞原文');
		expect(parseLogData(full).privacy.includeFullSnapshot).toBe(true);
		await ctx.close();
	});

	test('M-04 組裝失敗 log 仍可匯出', async ({ browser }) => {
		const ctx = await ctxWith(browser); const page = await ctx.newPage();
		await setupMeasured(page);
		const text = await page.evaluate(() => {
			const T = (window as any).__t;
			T.evalIn('buildLogData = () => { throw new Error("boom"); }');
			return T.buildLogText();
		});
		expect(text).toContain('Whisper-srt-convertor-beta 處理紀錄');
		expect(text).toContain('開始辨識：lesson.mp4');
		expect(text).toContain('── 共 ');
		expect(text).not.toContain('WHISPER-LOG-DATA v1 BEGIN');
		await ctx.close();
	});

	test('M-05 批次 totals、完成區摘要、手機無橫捲', async ({ browser }) => {
		const ctx = await ctxWith(browser, 375, 700); const page = await ctx.newPage();
		await setupMeasured(page);
		await page.evaluate(() => {
			const T = (window as any).__t;
			const chunks = [{ timestamp: [0, 3], text: '第二檔段落文字' }];
			const item = { id: 902, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
				file: new File(['y'], 'second.mp3', { type: 'audio/mpeg' }), chunks, reviewMarks: [] };
			T.batchQueue.push(item);
			T.freezeRecognitionSnapshot(item, { chunks, reviewMarks: [], totalSec: 3, elapsedSec: 1, skippedCount: 0,
				measure: { settings: { model: 'Xenova/whisper-base', language: 'zh', task: 'transcribe', userPrompt: '', promptText: '', dictJson: '[]' },
					backend: 'wasm', dtype: 'fp32', postCfg: {}, postAudit: { steps: [] }, skippedWindows: [], errorKinds: {} } });
			T.syncCompletionUi();
		});
		const data = await page.evaluate(() => (window as any).__t.buildLogData());
		expect(data.files).toHaveLength(2);
		expect(data.totals.files).toBe(2);
		expect(data.totals.segmentsBaseline).toBe(6);
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('#completionMeasureSummary')).toContainText('lesson.mp4');
		await expect(page.locator('#completionMeasureSummary')).toContainText('太快');
		await expect(page.locator('#chkFullSnapshotCompletion')).toBeVisible();
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
		expect(overflow).toBeLessThanOrEqual(1);
		await ctx.close();
	});
});
