// tests/round39-measure-gap.spec.ts — 量測甲 G1：純手動修正／分 kind 精確率／區域／太快被改率
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['batchQueue', 'initEditor', 'freezeRecognitionSnapshot', 'buildLogData', '_rail',
	'executeEditorAutoMerge', 'undoEditor', 'measureChunkStats'];

async function setup(page: Page) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate(() => {
		const T = (window as any).__t;
		document.getElementById('resultCard')?.classList.add('show');
		const chunks = [
			{ timestamp: [0, 1], text: '這一段文字非常多而且時間非常短促' }, // CPS16 太快
			{ timestamp: [2, 5], text: '待確認段落的辨識文字' },
			{ timestamp: [6, 6.5], text: '短' },
			{ timestamp: [7, 10], text: '正常速度的段落文字內容' },
			{ timestamp: [11, 19], text: '很長的一段文字內容在這裡' }, // 8s
		];
		const marks = [
			{ startSec: 1.5, endSec: 5, reason: '接縫', kind: 'seam' },
			{ startSec: 2, endSec: 5, reason: '疑似', kind: 'suspect', codes: ['phrase'] },
			{ startSec: 10.5, endSec: 12, reason: '重複', kind: 'loop' },
		];
		const item = { id: 939, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], 'gap.mp4', { type: 'video/mp4' }),
			chunks: JSON.parse(JSON.stringify(chunks)), reviewMarks: marks };
		T.batchQueue.push(item);
		T.freezeRecognitionSnapshot(item, { chunks, reviewMarks: marks, totalSec: 19, elapsedSec: 2, skippedCount: 0,
			measure: { settings: { model: 'Xenova/whisper-base', language: 'zh', task: 'transcribe', userPrompt: '', promptText: '', dictJson: '[]' },
				backend: 'wasm', dtype: 'fp32', postCfg: {}, postAudit: { steps: [] }, skippedWindows: [], errorKinds: {},
				gapFillAttempts: 3, gapFillWords: 5, gapFillFailures: 1, gapFillEmpty: 1 } });
		T.initEditor(JSON.parse(JSON.stringify(chunks)), 'srt', 939);
	});
}
const editorData = (page: Page) => page.evaluate(() => (window as any).__t.buildLogData().files[0]);

test.describe('量測甲 G1', () => {
	test('G1-01 基線新欄位：gapFill 分開計、promptInfoReason、durationBuckets、lineLength、baseline eid、regions', async ({ browser }) => {
		const ctx = await browser.newContext({ serviceWorkers: 'block' });
		try {
			const page = await ctx.newPage(); await setup(page);
			const f = await editorData(page);
			expect(f.recognition.gapFillFailures).toBe(1);
			expect(f.recognition.gapFillEmpty).toBe(1);
			expect(f.settings.promptInfoReason).toBe('not_enabled');
			expect(f.recognition.stats.durationBuckets).toEqual({ under0_8: 1, over7: 1, over10: 0 });
			expect(f.recognition.stats.lineLength.basis).toBe('literal_newline');
			expect(f.recognition.stats.lineLength.segmentsOver32Units).toBe(0);
			expect(f.recognition.review.regions).toEqual({ total: 2, byKind: { seam: 1, suspect: 1, loop: 1 }, mixed: 1 });
			expect(f.recognition.review.markCoveredSec).toBeCloseTo(5, 5);
			// 未編輯：手動 0、涵蓋率 null（分母 0）、太快基線 1
			expect(f.editorAtExport.manualChangedSegments).toBe(0);
			expect(f.editorAtExport.review.coverageRate).toBeNull();
			expect(f.editorAtExport.tooFastBaseline12).toBe(1);
			expect(f.editorAtExport.tooFastManualChangedRate).toBe(0);
			expect(f.editorAtExport.review.byKind.seam.precisionProxy).toBeNull();
		} finally { await ctx.close(); }
	});

	test('G1-02 手動改太快段＋打勾：manual/pure/太快被改率/分 kind 精確率/涵蓋率', async ({ browser }) => {
		const ctx = await browser.newContext({ serviceWorkers: 'block' });
		try {
			const page = await ctx.newPage(); await setup(page);
			await page.locator('.editor-text').first().fill('改短了');
			await page.evaluate(() => { const T = (window as any).__t; T._rail.reviewed.add('939:0'); T._rail.reviewed.add('939:1'); });
			const f = await editorData(page);
			const e = f.editorAtExport;
			expect(e.manualChangedSegments).toBe(1);
			expect(e.pureManualChangedSegments).toBe(1);
			expect(e.tooFastManualChanged).toBe(1);
			expect(e.tooFastManualChangedRate).toBe(1);
			expect(e.changeExamples[0].source).toBe('manual');
			// 手動段 [0,1] 與 seam[1.5,5] 不重疊 → 打勾精確率 manual 口徑 0
			expect(e.review.precisionProxyManual).toBe(0);
			expect(e.review.byKind.seam.reviewed).toBe(1);
			expect(e.review.byCode.phrase.total).toBe(1);
			expect(e.review.coverageRate).toBe(0);
			expect(e.review.regions.reviewedAll).toBe(1);
			// 改待確認段 → 精確率變 1、涵蓋率 1/2
			await page.locator('.editor-text').nth(1).fill('待確認段落已修正');
			const e2 = (await editorData(page)).editorAtExport;
			expect(e2.manualChangedSegments).toBe(2);
			expect(e2.review.precisionProxyManual).toBe(1);
			expect(e2.review.byKind.suspect.reviewedAndChanged).toBe(1);
			expect(e2.review.coverageRate).toBeCloseTo(0.5, 5);
			// 刪回原文 → 淨計數歸零（該段）
			await page.locator('.editor-text').nth(1).fill('待確認段落的辨識文字');
			expect((await editorData(page)).editorAtExport.manualChangedSegments).toBe(1);
		} finally { await ctx.close(); }
	});

	test('G1-03 自動合併不算手動；手動段被吸收傳播；undo 還原集合', async ({ browser }) => {
		const ctx = await browser.newContext({ serviceWorkers: 'block' });
		try {
			const page = await ctx.newPage(); await setup(page);
			// 先手動改「短」段（會被自動合併吸收）
			await page.locator('.editor-text').nth(2).fill('短改');
			await page.evaluate(() => (window as any).__t.executeEditorAutoMerge(1.0));
			let e = (await editorData(page)).editorAtExport;
			expect(e.manualChangedSegments).toBe(1); // 傳播至存活段，不消失
			expect(e.pureManualChangedSegments).toBe(0); // 已被 autoMerge 污染，不算純手動
			expect(e.autoMergeChangedSegments).toBeGreaterThanOrEqual(1);
			// undo 自動合併 → 集合還原，純手動回來
			await page.evaluate(() => (window as any).__t.undoEditor());
			e = (await editorData(page)).editorAtExport;
			expect(e.manualChangedSegments).toBe(1);
			expect(e.pureManualChangedSegments).toBe(1);
		} finally { await ctx.close(); }
	});

	test('G1-04 未綁定檔案手動欄位 null、totals 不把 null 當 0', async ({ browser }) => {
		const ctx = await browser.newContext({ serviceWorkers: 'block' });
		try {
			const page = await ctx.newPage(); await setup(page);
			const data = await page.evaluate(() => {
				const T = (window as any).__t;
				const chunks = [{ timestamp: [0, 3], text: '第二檔未開編輯器' }];
				const item = { id: 940, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
					file: new File(['y'], 'b.mp3', { type: 'audio/mpeg' }), chunks, reviewMarks: [] };
				T.batchQueue.push(item);
				T.freezeRecognitionSnapshot(item, { chunks, reviewMarks: [], totalSec: 3, elapsedSec: 1, skippedCount: 0,
					measure: { settings: { model: 'Xenova/whisper-base', userPrompt: '', dictJson: '[]' }, backend: 'wasm', dtype: 'fp32', postCfg: {}, postAudit: { steps: [] } } });
				return T.buildLogData();
			});
			expect(data.files[1].editorAtExport.manualChangedSegments).toBeNull();
			expect(data.files[1].editorAtExport.review.precisionProxyManual).toBeNull();
			expect(data.totals.manualChangedSegments).toBeNull();
		} finally { await ctx.close(); }
	});
});
