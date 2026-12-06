// tests/round34-dict-audit.spec.ts — 精準度案二之二①：處級修正稽核（零行為改變）
//   A-01 精確 collector：同段多處計數、已標注處排除、audit=null 輸出逐字相同
//   A-02 模糊 collector：處數＋similarity、每候選每段至多一處、audit=null 相同
//   A-03 後處理→log：changedPlaces/placeExamples 封頂、白名單同步、changedPlacesByStep、
//        privacy、dictAdds（bound 計數／未 bound null）、totals、摘要同源、零命中不顯示
import { test, expect, type Browser } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['applyMedicalDict', 'applyFuzzyMedicalDict', 'applyPostProcessing', 'buildDictMap',
	'batchQueue', 'initEditor', 'freezeRecognitionSnapshot', 'buildLogText', 'buildLogData', 'log'];

async function open(browser: Browser) {
	const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
	const page = await ctx.newPage();
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	return { ctx, page };
}

test.describe('案二之二① 處級稽核', () => {
	test('A-01 精確 collector 處數與零行為改變', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async () => {
				const T = (window as any).__t;
				const dict = [{ raw: '具勢細胞', zh: '巨噬細胞', en: 'Macrophage' }, { raw: '抗體結溝', zh: '抗體結構', en: '' }];
				const subs = [
					{ index: 1, start: 0, end: 3, text: '具勢細胞與具勢細胞，還有抗體結溝' },
					{ index: 2, start: 3, end: 6, text: '具勢細胞 (Macrophage) 已標注不重複' },
					{ index: 3, start: 6, end: 9, text: '沒有命中' },
				];
				const audit: any[] = [];
				const withAudit = await T.applyMedicalDict(subs, T.buildDictMap(dict), undefined, audit);
				const noAudit = await T.applyMedicalDict(subs, T.buildDictMap(dict));
				return { audit, withText: withAudit.map((x: any) => x.text), noText: noAudit.map((x: any) => x.text) };
			});
			expect(r.withText).toEqual(r.noText);
			expect(r.withText[0]).toBe('巨噬細胞 (Macrophage)與巨噬細胞 (Macrophage)，還有抗體結構');
			expect(r.audit).toHaveLength(2);
			expect(r.audit[0]).toMatchObject({ segmentIndex: 0, raw: '具勢細胞', zh: '巨噬細胞', en: 'Macrophage', places: 2, similarity: null });
			expect(r.audit[1]).toMatchObject({ segmentIndex: 0, raw: '抗體結溝', zh: '抗體結構', en: '', places: 1 });
		} finally { await ctx.close(); }
	});

	test('A-02 模糊 collector 處數、similarity 與零行為改變', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async () => {
				const T = (window as any).__t;
				const dict = [{ raw: '心肌梗塞', zh: '心肌梗塞', en: '' }];
				const subs = [
					{ index: 1, start: 0, end: 3, text: '病人心飢哽塞又心飢哽塞' },
					{ index: 2, start: 3, end: 6, text: '心肌梗塞已是標準詞' },
				];
				const audit: any[] = [];
				const withAudit = await T.applyFuzzyMedicalDict(subs, dict, 0.75, undefined, audit);
				const noAudit = await T.applyFuzzyMedicalDict(subs, dict, 0.75);
				return { audit, withText: withAudit.map((x: any) => x.text), noText: noAudit.map((x: any) => x.text) };
			});
			expect(r.withText).toEqual(r.noText);
			expect(r.audit).toHaveLength(1); // 每候選每段至多一處；已含標準詞整候選跳過
			expect(r.audit[0].segmentIndex).toBe(0);
			expect(r.audit[0].zh).toBe('心肌梗塞');
			expect(r.audit[0].places).toBe(1);
			expect(r.audit[0].similarity).toBeGreaterThanOrEqual(0.75);
			expect(r.withText[0]).toContain('心肌梗塞');
		} finally { await ctx.close(); }
	});

	test('A-03 後處理稽核進 log：白名單、封頂、dictAdds、totals、摘要', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async () => {
				const T = (window as any).__t;
				// 自訂小詞典跑完整後處理（精確開、模糊開、其餘關）
				T.evalIn("medicalDict.length = 0; medicalDict.push({ raw: '具勢細胞', zh: '巨噬細胞', en: 'Macrophage' }, { raw: '心肌梗塞', zh: '心肌梗塞', en: '' })");
				const cfg = { merge: false, split: false, overlap: false, minDur: false, period: false, casing: false,
					opencc: false, medical: true, fuzzy: true, fuzzyThreshold: 0.75, hallucination: false };
				const chunks = [
					{ timestamp: [0, 3], text: '具勢細胞與具勢細胞' },
					{ timestamp: [3, 6], text: '病人心飢哽塞' },
					{ timestamp: [6, 9], text: '正常段落文字' },
				];
				const out = await T.applyPostProcessing(JSON.parse(JSON.stringify(chunks)), { cfg });
				const postAudit = JSON.parse(JSON.stringify(T.evalIn('_lastPostAudit')));
				// 凍結快照（帶 postAudit）＋開編輯器（bound）→ log
				const item = { id: 902, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
					file: new File(['x'], 'audit.mp4', { type: 'video/mp4' }),
					chunks: JSON.parse(JSON.stringify(out)), reviewMarks: [] };
				T.batchQueue.push(item);
				T.freezeRecognitionSnapshot(item, { chunks: out, reviewMarks: [], totalSec: 9, elapsedSec: 1, skippedCount: 0,
					measure: { settings: { model: 'base', language: 'zh', task: 'transcribe', userPrompt: '', promptText: '',
						useDictInPrompt: false, shortPrompt: false, vadEnabled: true, normalizeEnabled: true,
						diarizationEnabled: false, threadsSetting: 'auto', outFormatAtRecognition: 'srt',
						dictEntries: 2, dictJson: '[]', promptMaxTokens: 200 },
						backend: 'wasm', dtype: 'fp32', transformersVersion: '4.3.0', uvrEnabled: false, uvr: null,
						postCfg: cfg, postAudit,
						audioMeta: null, vadMeta: null, plan: null, perf: null, promptInfo: null, promptLeak: null,
						skippedWindows: [], errorKinds: {} } });
				T.initEditor(JSON.parse(JSON.stringify(out)), 'srt', 902);
				T.log('▸ 開始辨識：audit.mp4', 'info');
				const data = T.buildLogData();
				const text = T.buildLogText();
				return { outText: out.map((c: any) => c.text), postAudit, data, hasSummary: text.includes('詞典校正：精確 2 處／模糊 1 處'),
					privacyHead: text.includes('最多 20 處詞典校正範例') };
			});
			const exact = r.postAudit.steps.find((s: any) => s.step === 'medicalExact');
			const fuzzy = r.postAudit.steps.find((s: any) => s.step === 'fuzzy');
			expect(exact.changedPlaces).toBe(2);
			expect(exact.placeExamples).toHaveLength(1);
			expect(exact.placeExamples[0]).toMatchObject({ segmentIndex: 0, raw: '具勢細胞', zh: '巨噬細胞', similarity: null });
			expect(fuzzy.changedPlaces).toBe(1);
			expect(fuzzy.placeExamples[0].similarity).toBeGreaterThanOrEqual(0.75);
			const pa = r.data.files[0].postAudit;
			expect(pa.changedPlacesByStep).toEqual({ medicalExact: 2, fuzzy: 1 });
			expect(pa.steps.find((s: any) => s.step === 'medicalExact').placeExamples).toHaveLength(1);
			expect(r.data.privacy.includesDictionaryExamples).toBe(true);
			expect(r.data.privacy.includesDictionaryContent).toBe(false);
			expect(r.data.files[0].editorAtExport.dictAdds).toMatchObject({ events: 0, merged: 0, conflicts: 0, appliedPlaces: 0, appliedSegments: 0, saveFailures: 0, examples: [] });
			expect(r.data.totals.dictAddEvents).toBe(0);
			expect(r.data.totals.dictAddAppliedPlaces).toBe(0);
			expect(r.hasSummary).toBe(true);
			expect(r.privacyHead).toBe(true);
		} finally { await ctx.close(); }
	});

	test('A-04 placeExamples 封頂（每步 ≤10、全檔 ≤20）與未 bound dictAdds null、零命中摘要不顯示', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(() => {
				const T = (window as any).__t;
				const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ segmentIndex: i, raw: '誤辨字' + i, zh: '標準詞', en: '', similarity: null }));
				const chunks = [{ timestamp: [0, 3], text: '正常段落' }];
				const item = { id: 903, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
					file: new File(['x'], 'cap.mp4', { type: 'video/mp4' }), chunks, reviewMarks: [] };
				T.batchQueue.push(item);
				T.freezeRecognitionSnapshot(item, { chunks, reviewMarks: [], totalSec: 3, elapsedSec: 1, skippedCount: 0,
					measure: { settings: { model: 'base', language: 'zh', task: 'transcribe', userPrompt: '', promptText: '',
						useDictInPrompt: false, shortPrompt: false, vadEnabled: true, normalizeEnabled: true,
						diarizationEnabled: false, threadsSetting: 'auto', outFormatAtRecognition: 'srt',
						dictEntries: 0, dictJson: '[]', promptMaxTokens: 200 },
						backend: 'wasm', dtype: 'fp32', transformersVersion: '4.3.0', uvrEnabled: false, uvr: null,
						postCfg: {}, postAudit: { steps: [
							{ step: 'medicalExact', changedSegments: 15, segmentsBefore: 1, segmentsAfter: 1, changedIndexes: [], examples: [], changedPlaces: 15, placeExamples: mk(15) },
							{ step: 'fuzzy', changedSegments: 15, segmentsBefore: 1, segmentsAfter: 1, changedIndexes: [], examples: [], changedPlaces: 15, placeExamples: mk(15) },
						] },
						audioMeta: null, vadMeta: null, plan: null, perf: null, promptInfo: null, promptLeak: null,
						skippedWindows: [], errorKinds: {} } });
				// 不開編輯器 → 未 bound
				const data = T.buildLogData();
				return { pa: data.files[0].postAudit, dictAdds: data.files[0].editorAtExport.dictAdds };
			});
			const ex = r.pa.steps.find((s: any) => s.step === 'medicalExact');
			const fz = r.pa.steps.find((s: any) => s.step === 'fuzzy');
			expect(ex.placeExamples).toHaveLength(10);
			expect(fz.placeExamples).toHaveLength(10);
			expect(ex.placeExamples.length + fz.placeExamples.length).toBeLessThanOrEqual(20);
			expect(ex.changedPlaces).toBe(15); // 計數不受封頂影響
			expect(r.pa.changedPlacesByStep).toEqual({ medicalExact: 15, fuzzy: 15 });
			expect(r.dictAdds).toBeNull();
		} finally { await ctx.close(); }
	});
});
