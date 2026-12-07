// tests/round40-measure-gap-b.spec.ts — 量測乙 G2：shadow exact dry-run＋聚合＋歸屬
import { test, expect, type Browser } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['applyPostProcessing', 'batchQueue', 'initEditor', 'freezeRecognitionSnapshot', 'buildLogData', 'measureAutoExtendSim'];
const BASE_CFG = { merge: false, split: false, overlap: false, minDur: false, period: false, casing: false,
	opencc: false, medical: false, exactCorrection: false, fuzzy: false, fuzzyThreshold: 0.75, hallucination: false };

async function open(browser: Browser) {
	const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
	const page = await ctx.newPage();
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	return { ctx, page };
}

test.describe('量測乙 G2', () => {
	test('G2-01 雙關 shadow：places/歸屬/輸出逐字不變＋log 帶出', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async (cfg) => {
				const T = (window as any).__t;
				// custom 一條＋與內建完全相同的一條（builtin 歸屬口徑）
				T.evalIn(`medicalDict.length = 0; medicalDict.push(
					{ raw: '具勢細胞', zh: '巨噬細胞', en: 'Macrophage' },
					{ raw: '心肌梗塞|心肌梗死|心肌哽塞|心基梗塞', zh: '心肌梗塞', en: 'Myocardial Infarction' })`);
				const chunks = [
					{ timestamp: [0, 3], text: '具勢細胞與具勢細胞' },
					{ timestamp: [3, 6], text: '病人心肌梗死' },
					{ timestamp: [6, 9], text: '正常段落' },
				];
				const out = await T.applyPostProcessing(JSON.parse(JSON.stringify(chunks)), { cfg });
				const postAudit = JSON.parse(JSON.stringify(T.evalIn('_lastPostAudit')));
				const item = { id: 940, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
					file: new File(['x'], 'shadow.mp4', { type: 'video/mp4' }),
					chunks: JSON.parse(JSON.stringify(out)), reviewMarks: [] };
				T.batchQueue.push(item);
				T.freezeRecognitionSnapshot(item, { chunks: out, reviewMarks: [], totalSec: 9, elapsedSec: 1, skippedCount: 0,
					measure: { settings: { model: 'base', language: 'zh', task: 'transcribe', userPrompt: '', promptText: '', dictJson: '[]' },
						backend: 'wasm', dtype: 'fp32', postCfg: cfg, postAudit, skippedWindows: [], errorKinds: {} } });
				T.initEditor(JSON.parse(JSON.stringify(out)), 'srt', 940);
				return { outText: out.map((c: any) => c.text.trim()), postAudit, pa: T.buildLogData().files[0].postAudit };
			}, BASE_CFG);
			expect(r.outText).toEqual(['具勢細胞與具勢細胞', '病人心肌梗死', '正常段落']); // shadow 丟棄輸出、零行為改變
			const sh = r.postAudit.shadowExact;
			expect(sh.places).toBe(3);
			expect(sh.segments).toBe(2);
			expect(sh.annotate).toBe(false);
			expect(sh.basis).toBe('pre_fuzzy_if_exact_enabled');
			expect(typeof sh.durationMs).toBe('number');
			expect(sh.placesByOrigin).toEqual({ custom: 2, builtin: 1 });
			expect(sh.byRawTop.reduce((a: number, x: any) => a + x.places, 0) + sh.placesOther.places).toBe(3);
			expect(r.postAudit.shadowExactSkippedReason).toBeNull();
			// buildLogData 顯式帶出（漏帶整項白做）
			expect(r.pa.shadowExact.places).toBe(3);
			expect(r.pa.shadowExact.examples.length).toBeGreaterThan(0);
			expect(r.pa.shadowExactSkippedReason).toBeNull();
		} finally { await ctx.close(); }
	});

	test('G2-02 任一精確開關開：shadow 不跑＋exact 聚合封頂 other', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async (cfg) => {
				const T = (window as any).__t;
				const entries = Array.from({ length: 25 }, (_, i) => ({ raw: `誤字${i}號`, zh: `正字${i}號`, en: '' }));
				T.evalIn(`medicalDict.length = 0; medicalDict.push(...${JSON.stringify(entries)})`);
				const chunks = [{ timestamp: [0, 9], text: entries.map((e) => e.raw).join('、') }];
				const out = await T.applyPostProcessing(JSON.parse(JSON.stringify(chunks)), { cfg: { ...cfg, exactCorrection: true } });
				const postAudit = JSON.parse(JSON.stringify(T.evalIn('_lastPostAudit')));
				const out2 = await T.applyPostProcessing(JSON.parse(JSON.stringify(chunks)), { cfg: { ...cfg, medical: true } });
				const postAudit2 = JSON.parse(JSON.stringify(T.evalIn('_lastPostAudit')));
				return { outText: out[0].text, postAudit, postAudit2 };
			}, BASE_CFG);
			expect(r.postAudit.shadowExact).toBeNull();
			expect(r.postAudit.shadowExactSkippedReason).toBe('already_applied');
			expect(r.postAudit2.shadowExact).toBeNull();
			expect(r.postAudit2.shadowExactSkippedReason).toBe('already_applied');
			const exact = r.postAudit.steps.find((s: any) => s.step === 'medicalExact');
			expect(exact.changedPlaces).toBe(25);
			expect(exact.placesByRawTop).toHaveLength(20);
			expect(exact.placesOther.places).toBe(5);
			expect(exact.placesByRawTop.reduce((a: number, x: any) => a + x.places, 0) + exact.placesOther.places).toBe(25);
			expect(exact.placesByOrigin).toEqual({ custom: 25, builtin: 0 });
		} finally { await ctx.close(); }
	});

	test('G2-03 fuzzy 按 term 聚合＋歸屬（custom/builtin）', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async (cfg) => {
				const T = (window as any).__t;
				// 心肌梗塞條目改過 en → custom；微生物用內建原條目 → builtin
				T.evalIn(`medicalDict.length = 0;
					medicalDict.push({ raw: '心肌梗塞', zh: '心肌梗塞', en: '' });
					medicalDict.push(JSON.parse(JSON.stringify(DEFAULT_MEDICAL_DICT.find(e => e.zh === '微生物'))))`);
				const chunks = [
					{ timestamp: [0, 3], text: '病人心飢哽塞又心飢哽塞' },
					{ timestamp: [3, 6], text: '維生物的介紹' },
				];
				const out = await T.applyPostProcessing(JSON.parse(JSON.stringify(chunks)), { cfg: { ...cfg, fuzzy: true } });
				return { outText: out.map((c: any) => c.text.trim()),
					postAudit: JSON.parse(JSON.stringify(T.evalIn('_lastPostAudit'))) };
			}, BASE_CFG);
			const fuzzy = r.postAudit.steps.find((s: any) => s.step === 'fuzzy');
			expect(fuzzy.changedPlaces).toBe(3);
			expect(fuzzy.placesByTermTop.reduce((a: number, x: any) => a + x.places, 0) + fuzzy.placesOther.places).toBe(3);
			expect(fuzzy.placesByOrigin).toEqual({ custom: 2, builtin: 1 });
			expect(r.outText[0]).toContain('心肌梗塞');
		} finally { await ctx.close(); }
	});

	test('G2-04 詞典空 places=0 真值；shadow 例外隔離不影響完成', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async (cfg) => {
				const T = (window as any).__t;
				const chunks = [{ timestamp: [0, 3], text: '具勢細胞' }];
				T.evalIn('medicalDict.length = 0');
				const out1 = await T.applyPostProcessing(JSON.parse(JSON.stringify(chunks)), { cfg });
				const pa1 = JSON.parse(JSON.stringify(T.evalIn('_lastPostAudit')));
				// 壞條目 raw 非字串 → buildDictMap 丟例外，shadow 須隔離
				T.evalIn(`medicalDict.push({ raw: 123, zh: '壞條目', en: '' })`);
				const out2 = await T.applyPostProcessing(JSON.parse(JSON.stringify(chunks)), { cfg });
				const pa2 = JSON.parse(JSON.stringify(T.evalIn('_lastPostAudit')));
				return { out1: out1[0].text.trim(), pa1, out2: out2[0].text.trim(), pa2 };
			}, BASE_CFG);
			expect(r.pa1.shadowExact.places).toBe(0);
			expect(r.pa1.shadowExactSkippedReason).toBeNull();
			expect(r.out2).toBe('具勢細胞'); // 辨識/後處理照常完成
			expect(r.pa2.shadowExact).toBeNull();
			expect(r.pa2.shadowExactSkippedReason).toBe('error');
		} finally { await ctx.close(); }
	});

	test('G2-05 shadow 範例與 placeExamples 共用 20 預算', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(() => {
				const T = (window as any).__t;
				const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ segmentIndex: i, raw: '誤辨' + i, zh: '標準', en: '', places: 1, similarity: null, term: null }));
				const chunks = [{ timestamp: [0, 3], text: '正常段落' }];
				const item = { id: 941, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
					file: new File(['x'], 'budget.mp4', { type: 'video/mp4' }), chunks, reviewMarks: [] };
				T.batchQueue.push(item);
				T.freezeRecognitionSnapshot(item, { chunks, reviewMarks: [], totalSec: 3, elapsedSec: 1, skippedCount: 0,
					measure: { settings: { model: 'base', language: 'zh', task: 'transcribe', userPrompt: '', promptText: '', dictJson: '[]' },
						backend: 'wasm', dtype: 'fp32', postCfg: {}, skippedWindows: [], errorKinds: {},
						postAudit: { steps: [{ step: 'fuzzy', changedSegments: 15, segmentsBefore: 1, segmentsAfter: 1,
								changedIndexes: [], examples: [], changedPlaces: 15, placeExamples: mk(15),
								placesByOrigin: { custom: 15, builtin: 0 }, placesByTermTop: [], placesOther: { places: 15, segments: 15 } }],
							shadowExact: { places: 15, segments: 15, byRawTop: [], placesOther: { places: 15, segments: 15 },
								placesByOrigin: { custom: 15, builtin: 0 }, examples: mk(15), annotate: false,
								basis: 'pre_fuzzy_if_exact_enabled', durationMs: 1.5 },
							shadowExactSkippedReason: null } } });
				return T.buildLogData().files[0].postAudit;
			});
			const fuzzy = r.steps.find((s: any) => s.step === 'fuzzy');
			expect(fuzzy.placeExamples).toHaveLength(10);
			expect(r.shadowExact.examples).toHaveLength(10); // 20 − steps 已用 10
			expect(fuzzy.placeExamples.length + r.shadowExact.examples.length).toBeLessThanOrEqual(20);
			expect(fuzzy.placesByOrigin).toEqual({ custom: 15, builtin: 0 }); // 聚合欄位帶出
			expect(r.shadowExact.durationMs).toBe(1.5);
		} finally { await ctx.close(); }
	});

	test('G2-06 auto-extend 模擬：fixable/partial/colliding/末段＋log simulations', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(() => {
				const T = (window as any).__t;
				const t16 = '這一段文字非常多而且時間非常短促'; // 16 units
				const chunks = [
					{ timestamp: [0, 1], text: t16 },        // 太快，後有大空檔 → fixable
					{ timestamp: [3, 4], text: t16 + t16.slice(0, 8) }, // 24 units 太快，空檔不足 → partial
					{ timestamp: [4.5, 5.5], text: t16 },    // 與下一段貼齊 → colliding
					{ timestamp: [5.5, 6], text: t16 },      // 末段太快＋過短 → fixable
				];
				const sim = T.measureAutoExtendSim(chunks);
				const item = { id: 942, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
					file: new File(['x'], 'extend.mp4', { type: 'video/mp4' }), chunks, reviewMarks: [] };
				T.batchQueue.push(item);
				T.freezeRecognitionSnapshot(item, { chunks, reviewMarks: [], totalSec: 6, elapsedSec: 1, skippedCount: 0,
					measure: { settings: { model: 'base', language: 'zh', task: 'transcribe', userPrompt: '', promptText: '', dictJson: '[]' },
						backend: 'wasm', dtype: 'fp32', postCfg: {}, postAudit: { steps: [] }, skippedWindows: [], errorKinds: {} } });
				return { sim, fromLog: T.buildLogData().files[0].simulations.autoExtend };
			});
			expect(r.sim.basis).toBe('baseline');
			expect(r.sim.minGapSec).toBe(0.12);
			expect(r.sim.cps12).toMatchObject({ candidates: 4, fixable: 2, partial: 1, colliding: 1, remainingTooFast: 2 });
			expect(r.sim.cps12.extensionSecTotal).toBeGreaterThan(0);
			expect(r.sim.minDuration1_0).toEqual({ candidates: 1, fixable: 1, partial: 0, colliding: 0 });
			expect(r.fromLog.cps12.fixable).toBe(2); // simulations 第三型進 log
		} finally { await ctx.close(); }
	});
});
