// tests/round45-openasr-measure.spec.ts — M2a OpenASR log-only 量測欄位（覆核 MF-1~MF-10，G3 燈號屬 M2b）
//   F01 短尾分類/可併性/finalTail/分桶/歸屬/範例封頂   F02 守衛候選三類＋repetition/abruptEnd 代理
//   F03 seam reducer 對帳＋restoredOrUnknown            F04 outcome actionable 主看/刪除計入/覆蓋率
//   F05 凍結→log 隱私（internal 不外洩）＋舊 snapshot null  F06 剝 origin 等值/輸入不可變/效能
//   F07 internal 純 JSON 往返 outcome 等值（草稿介面 MF-4）
import { test, expect, type Browser } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['planChunkWindows', 'measureOpenAsrFreeze', 'measureOpenAsrOutcome', 'createSeamMeasureState',
	'seamMeasureEvent', 'finalizeSeamMeasure', 'freezeRecognitionSnapshot', 'buildLogData', 'batchQueue'];

async function open(browser: Browser) {
	const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
	const page = await ctx.newPage();
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	return { ctx, page };
}

const FIXTURE = `
const windows = [
  { startSec: 0, endSec: 28, leadSec: 0, origin: 'packed' },
  { startSec: 29, endSec: 31, leadSec: 0, origin: 'packed' },
  { startSec: 40, endSec: 42, leadSec: 0, origin: 'packed' },
  { startSec: 50, endSec: 80, leadSec: 0, origin: 'splitHead' },
  { startSec: 75, endSec: 82, leadSec: 5, origin: 'splitTail' },
  { startSec: 90, endSec: 91.5, leadSec: 0, origin: 'packed' },
];
const baselineChunks = [
  { timestamp: [0, 3], text: '開場白內容文字', _eid: 1 },
  { timestamp: [29.5, 31], text: '短窗裡的一句話', _eid: 2 },
  { timestamp: [40.5, 42], text: '孤立短窗一句話', _eid: 3 },
  { timestamp: [80.5, 82], text: '切分尾窗新內容', _eid: 4 },
  { timestamp: [90.2, 91], text: '最後尾巴一句話', _eid: 5 },
  { timestamp: [null, null], text: '沒有時間的段落', _eid: 6 },
  { timestamp: [60, 63], text: '一般視窗的段落', _eid: 7 },
];
`;

test.describe('M2a OpenASR 量測欄位', () => {
	test('F01 短尾分類/可併性/finalTail/分桶/歸屬', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		const r = await page.evaluate(`(() => { const T = window.__t; ${FIXTURE}
			const f = T.measureOpenAsrFreeze({ windows, baselineChunks, marks: [], usedVad: true });
			const strict = T.measureOpenAsrFreeze({ windows: [
				{ startSec: 0, endSec: 12, leadSec: 0, origin: 'splitHead' },
				{ startSec: 13, endSec: 15, leadSec: 0, origin: 'packed' }], baselineChunks: [], marks: [] });
			const boundary = T.measureOpenAsrFreeze({ windows: [
				{ startSec: 0, endSec: 3, leadSec: 0, origin: 'packed' },
				{ startSec: 10, endSec: 12.9, leadSec: 0, origin: 'packed' }], baselineChunks: [], marks: [] });
			const many = T.measureOpenAsrFreeze({ windows: Array.from({length: 15}, (_, i) =>
				({ startSec: i * 20, endSec: i * 20 + 2, leadSec: 0, origin: 'packed' })), baselineChunks: [], marks: [],
				skippedWindows: [{ idx: 14 }] });
			return { st: f.shortTail, internal: f.internal, strict: strict.shortTail, boundary: boundary.shortTail, many: many.shortTail };
		})()`);
		expect(r.st.windowsTotal).toBe(6); expect(r.st.shortWindows).toBe(4);
		expect(r.st.byClass).toEqual({ finalTail: 1, splitTail: 1, isolated: 2 });
		expect(r.st.byOrigin).toEqual({ packed: 3, splitHead: 0, splitMid: 0, splitTail: 1, noVadSplit: 0 });
		expect(r.st.mergeability).toEqual({ noPrev: 0, mergeableStrict: 0, rebalanceable: 1, mergeableButLongGap: 2, wouldExceedLimit: 1, actionable: 1 });
		expect(r.st.durationBuckets).toEqual({ under1: 0, under2: 1, under3: 4, under5: 4 }); // 累積
		expect(r.st.shortWindowSegments).toBe(4); expect(r.st.actionableShortWindowSegments).toBe(1);
		expect(r.st.emptyShortWindows).toBe(0); expect(r.st.unattributedSegments).toBe(1);
		expect(r.st.finalTailActionable).toBe(false); expect(r.st.finalTailMergeability).toBe('mergeableButLongGap');
		expect(r.internal.shortWindowEids).toEqual([2, 3, 4, 5]);
		expect(r.internal.actionableShortWindowEids).toEqual([2]);
		expect(r.internal.restEids).toEqual([1, 7]);
		expect(r.strict.mergeability.mergeableStrict).toBe(1);
		expect(r.strict.finalTailActionable).toBe(true);
		expect(r.boundary.shortWindows).toBe(1); // effectiveDur 3.0 不算短、2.9 算
		expect(r.many.examples.length).toBe(10);
		expect(r.many.examples.some((e: any) => e.class === 'finalTail')).toBe(true); // finalTail 恆入選
		expect(r.many.failedShortWindows).toBe(1); // 失敗短窗不進 empty 漏字嫌疑
		expect(r.many.emptyShortWindows).toBe(14);
		await ctx.close();
	});

	test('F02 守衛候選：三類對映＋repetition/abruptEnd 代理＋聯集', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		const r = await page.evaluate(() => {
			const T = (window as any).__t;
			const marks = [
				{ startSec: 0, endSec: 10, kind: 'loop', codes: [] },
				{ startSec: 20, endSec: 25, kind: 'seam', codes: [] },
				{ startSec: 30, endSec: 35, kind: 'suspect', codes: ['speed'] },
				{ startSec: 40, endSec: 45, kind: 'suspect', codes: ['phrase'] },
			];
			const baselineChunks = [
				{ timestamp: [50, 53], text: '這是重複的句子內容', _eid: 1 },
				{ timestamp: [53.5, 56.5], text: '這是重複的句子內容', _eid: 2 },
				{ timestamp: [27, 29.9], text: '這句話還沒有講完', _eid: 3 },
				{ timestamp: [32, 35], text: '下一句隔了一段時間。', _eid: 4 },
				{ timestamp: [52, 54.9], text: '最後一句也沒講完', _eid: 5 },
			];
			const windows = [
				{ startSec: 0, endSec: 30, leadSec: 0, origin: 'splitHead' },
				{ startSec: 25, endSec: 55, leadSec: 5, origin: 'splitTail' },
			];
			return T.measureOpenAsrFreeze({ windows, baselineChunks, marks }).guardCandidates;
		});
		expect(r.byReason.loopTruncated.candidates).toBe(1);
		expect(r.byReason.seamGapUnfilled.candidates).toBe(1);
		expect(r.byReason.speedSuspect.candidates).toBe(1);
		expect(r.byReason.repetitionSuspect.candidates).toBe(1);
		expect(r.byReason.repetitionSuspect.outsideMarks).toBe(1);
		expect(r.byReason.abruptEndSuspect.candidates).toBe(2);
		expect(r.byReason.abruptEndSuspect.byBoundaryType).toEqual({ splitBoundary: 1, fileEnd: 1 });
		expect(r.candidatesTotal).toBe(6); // phrase 不入聯集
		expect(r.markedUnionCandidates).toBe(3);
		expect(r.unionCandidates).toBe(5); // repetition 與 fileEnd abrupt 重疊傳遞併
		expect(JSON.stringify(r.examples)).not.toContain('重複的句子'); // 範例無文字
		await ctx.close();
	});

	test('F03 seam reducer 對帳＋restoredOrUnknown', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		const r = await page.evaluate(() => {
			const T = (window as any).__t;
			const st = T.createSeamMeasureState();
			T.seamMeasureEvent(st, { type: 'seam', how: 'text' });
			T.seamMeasureEvent(st, { type: 'seam', how: 'time' });
			T.seamMeasureEvent(st, { type: 'gap', gapSec: 3 });   // 邊界含等號 → from1_5to3
			T.seamMeasureEvent(st, { type: 'gap', gapSec: 5 });   // → from3to5
			T.seamMeasureEvent(st, { type: 'gap', gapSec: 7 });
			T.seamMeasureEvent(st, { type: 'gapClippedVoiced' });
			T.seamMeasureEvent(st, { type: 'seamMark', source: 'clipped' });
			T.seamMeasureEvent(st, { type: 'gapFill', result: 'filled' });
			T.seamMeasureEvent(st, { type: 'gapFill', result: 'failed' });
			T.seamMeasureEvent(st, { type: 'seamMark', source: 'fillFailed' });
			T.seamMeasureEvent(st, { type: 'gapNotAttempted', cause: 'tooShortSlice' });
			return T.finalizeSeamMeasure(st, 4, true); // seamMarks 總數 4（含續傳帶入 2）
		});
		expect(r.seamsTotal).toBe(2);
		expect(r.gapSecBuckets).toEqual({ from1_5to3: 1, from3to5: 1, over5: 1 });
		expect(r.gapDetected).toBe(r.gapFillAttempted + r.gapNotAttempted);
		expect(r.gapFillAttempted).toBe(r.gapFillFilled + r.gapFillEmpty + r.gapFillFailed);
		expect(r.gapClippedVoicedMarks).toBeLessThanOrEqual(r.gapDetected);
		expect(r.seamMarksBySource).toEqual({ clipped: 1, fillFailed: 1, restoredOrUnknown: 2 });
		expect(r.basis).toBe('post_resume_partial');
		await ctx.close();
	});

	test('F04 outcome：actionable 主看、刪除計入、marked 聯集精確率、覆蓋率', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		const r = await page.evaluate(`(() => { const T = window.__t; ${FIXTURE}
			const f = T.measureOpenAsrFreeze({ windows, baselineChunks, marks: [
				{ startSec: 29, endSec: 31, kind: 'loop', codes: [] },
				{ startSec: 60, endSec: 63, kind: 'seam', codes: [] }] });
			const ctx = { bound: true, pureChangedEids: new Set([2]), deletedEids: new Set([3]),
				pureAddedRanges: [[90.3, 91]],
				outcomeUnits: [{ eid: 2, startSec: 29.5, endSec: 31 }, { eid: 3, startSec: 40.5, endSec: 42 }, { eid: 99, startSec: 90.3, endSec: 91 }],
				reviewedIndexes: new Set([0]), resolveLineage: (e) => e };
			const out = T.measureOpenAsrOutcome(f.internal, ctx);
			const roundtrip = T.measureOpenAsrOutcome(JSON.parse(JSON.stringify(f.internal)), ctx);
			return { out, same: JSON.stringify(out) === JSON.stringify(roundtrip),
				unbound: T.measureOpenAsrOutcome(f.internal, { ...ctx, bound: false }),
				noInternal: T.measureOpenAsrOutcome(null, ctx) };
		})()`);
		const st = r.out.shortTailOutcome, g = r.out.guardOutcome;
		expect(st.shortSegmentsTotal).toBe(4); expect(st.shortPureChanged).toBe(1); expect(st.shortManualDeleted).toBe(1);
		expect(st.shortFixRate).toBeCloseTo(0.5); expect(st.actionable.fixRate).toBe(1);
		expect(st.restSegmentsTotal).toBe(2); expect(st.restFixRate).toBe(0); expect(st.rateRatio).toBeNull();
		expect(st.finalTailAdded).toBe(1); expect(st.addedInShortWindows).toBe(1);
		expect(g.markedUnionCandidates).toBe(2); expect(g.markedUnionManualChanged).toBe(1);
		expect(g.markedUnionPrecisionProxy).toBeCloseTo(0.5);
		expect(g.byReason.loopTruncated.reviewedPrecisionProxy).toBe(1);
		expect(g.outcomeUnits).toBe(3); expect(g.coveredOutcomeUnits).toBe(1);
		expect(g.candidateCoverage).toBeCloseTo(1 / 3);
		expect(g.incompleteFixCount).toBeNull();
		expect(r.same).toBe(true); // F07 純 JSON 往返等值
		expect(r.unbound.shortTailOutcome).toBeNull();
		expect(r.noInternal.guardOutcome).toBeNull();
		await ctx.close();
	});

	test('F05 凍結→log：欄位齊、internal 不外洩、舊 snapshot outcome null', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		const r = await page.evaluate(`(() => { const T = window.__t; ${FIXTURE}
			const item = { id: 901, status: 'done', file: { name: 'lesson.mp4', size: 100, lastModified: 1 },
				chunks: baselineChunks, reviewMarks: [] };
			T.freezeRecognitionSnapshot(item, { chunks: baselineChunks, reviewMarks: [], totalSec: 92, elapsedSec: 60,
				measure: { windows, plan: { usedVad: true, chunkSec: 30, strideSec: 5 }, settings: {}, seamMarks: 0 } });
			T.batchQueue.push(item);
			const log = T.buildLogData();
			const old = { id: 902, status: 'done', file: { name: 'old.mp4', size: 1, lastModified: 1 }, chunks: baselineChunks,
				snapshot: { file: { name: 'old.mp4' }, recognition: { stats: { segments: 7, cps: { tooFastByThreshold: {} } }, review: { total: 0 } },
					baselineChunks, performance: {} } };
			T.batchQueue.push(old);
			const log2 = T.buildLogData();
			return { rec: log.files[0].recognition, json: JSON.stringify(log),
				hasInternal: !!item.snapshot.openAsrInternal,
				oldOutcome: log2.files[1].editorAtExport.shortTailOutcome };
		})()`);
		expect(r.rec.windowing.shortTail.shortWindows).toBe(4);
		expect(r.rec.seamMeasure.definitionVersion).toBe(1);
		expect(r.rec.guardCandidates.definitionVersion).toBe(1);
		expect(r.rec.openAsrMeasureError).toBeNull();
		expect(r.hasInternal).toBe(true);
		expect(r.json).not.toContain('openAsrInternal');
		expect(r.json).not.toContain('shortWindowEids');
		expect(r.json).not.toContain('guardCandidateRecords');
		expect(r.oldOutcome).toBeNull();
		await ctx.close();
	});

	test('F06 剝 origin 等值＋輸入不可變＋效能（沙箱量測）', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		const r = await page.evaluate(() => {
			const T = (window as any).__t;
			const wins = T.planChunkWindows(100, [{ start: 1, end: 4 }, { start: 40, end: 95 }], 30, 5);
			const stripped = wins.map(({ origin, ...rest }: any) => rest);
			const input = { windows: wins, baselineChunks: Array.from({ length: 5000 }, (_, i) => ({
				timestamp: [i * 0.7, i * 0.7 + 0.6], text: '這是第' + i + '段課堂內容文字', _eid: i + 1 })),
				marks: Array.from({ length: 500 }, (_, i) => ({ startSec: i * 7, endSec: i * 7 + 3, kind: 'seam', codes: [] })) };
			const before = JSON.stringify(input);
			T.measureOpenAsrFreeze(input); // 暖機（JIT）；計時取 3 次中位數，沙箱量測非真機
			const times = []; let f;
			for (let k = 0; k < 3; k++) { const t0 = performance.now(); f = T.measureOpenAsrFreeze(input); times.push(performance.now() - t0); }
			const ms = times.sort((a, b) => a - b)[1];
			return { stripped, origins: wins.map((w: any) => w.origin), ms,
				unchanged: JSON.stringify(input) === before, candidates: f.guardCandidates.candidatesTotal };
		});
		expect(r.stripped).toEqual([
			{ startSec: 1, endSec: 4, leadSec: 0 }, { startSec: 40, endSec: 70, leadSec: 0 },
			{ startSec: 65, endSec: 95, leadSec: 5 }]);
		expect(r.origins).toEqual(['packed', 'splitHead', 'splitTail']);
		expect(r.unchanged).toBe(true);
		expect(r.candidates).toBeGreaterThanOrEqual(500);
		expect(r.ms).toBeLessThan(50);
		await ctx.close();
	});
});
