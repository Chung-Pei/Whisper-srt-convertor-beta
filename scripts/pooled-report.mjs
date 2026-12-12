#!/usr/bin/env node
// scripts/pooled-report.mjs — G3 離線 pooled 判讀（量測丙）
// 吃處理紀錄 .txt 尾端 WHISPER-LOG-DATA v1 JSON，輸出逐堂／pooled／觸發燈號判讀表。
// 純本機、不連網、無新依賴；log 檔不進 repo。build 不複製 scripts/，不進產品 bundle。
//
// 門檻凍結（2026-12-07 判讀表，專家 B 精準度 §3＋量測覆核 D10）：
// 變更門檻須使用者決策，並在此註解記日期與理由，不事後挪移。
// 誠實性四則：不合格列原因不進分母；缺欄顯示「—」不填 0（pooled 分母只計有欄位的堂）；
// 聽錯型／範例誤傷抽查是人工項，輸出「待人工」不以代理欄位冒充；
// 累積不足燈號只顯「未達累積」，不顯示「未觸發」冒充已判讀。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const THRESHOLDS = Object.freeze({
	qualifiedReviewRate: 0.8,          // 打勾率 ≥80% 才合格（total=0 視為通過）
	exactPlacesPerLesson: 5,           // 精確命中 ≥5 處/堂連 2 堂＋抽查 ≥20 零誤傷 → 議預設開
	exactConsecutiveLessons: 2,
	exactManualCheckPlaces: 20,
	seamRegionShare: 0.2,              // seam 區域佔比 ≥20% 且補聽失敗平均 ≥5/堂 且真錯率 ≥50%，pooled 3 堂
	seamGapFailuresAvg: 5,
	seamPrecision: 0.5,
	seamLessons: 3,
	heuristicFalseRate: 0.3,           // 某類虛驚率 >30%，pooled 標記 ≥40
	heuristicMinReviewed: 40,
	cpsMinTooFast: 40,                 // pooled 太快段 ≥40；被改率 <15% 議 15、>50% 且標記率 <1% 議 9、≥30% 且 1–3% 維持 12
	channelDiffDb: 10,                 // 兩聲道差 >10 dB（比值 >3.16），1 堂成立
	rmsBeforeMin: 0.03,                // rmsBefore <0.03 連續 2 堂 → RMS 正規化 A/B
	vadSpeechRatioMin: 0.9,
	largeModelPrecision: 0.7,          // 大模型三條件基線：真錯率 ≥70% 且涵蓋率 ≥50% 且聽錯型 ≥50%（人工），pooled 3 堂
	largeModelCoverage: 0.5,
	largeModelLessons: 3,
	fuzzyHarmRate: 0.1,                // 誤傷率 >10% 且 ≥3 處 pooled 調門檻（誤傷判定靠抽查）
	blackbearRealtimeFactor: 0.5,      // realtimeFactor 持續 >0.5 → spike（另須使用者速度痛點，人工）
	autoExtendMinFixable: 5,           // auto-extend 功能化：每堂 CPS12 fixable ≥5 且占候選 ≥50%
	autoExtendMinShare: 0.5,
	// M2b OpenASR 燈號（2026-12-12 凍結，M2 規劃 §8＋覆核 MF-1/MF-5/MF-8/D7）：
	// 短尾主看 actionable 子集修正率（全短窗僅診斷）；守衛 (b) 主看標記內三類聯集精確率（代理併入僅診斷），
	// (c) coverage 維持全候選；每堂門檻假設堂≈單章節，另並列每小時率，時長差異大時人工分層（D7）。
	// 不完整型人工分類口徑：outcomeUnits 中因漏字/截斷而補字或新增段者計 1，純標點/同音字/專名修正不計；
	// (a) 分母為 outcomeUnits（含手動刪除，口徑變更註明於此）。
	openAsrDefinitionVersion: 1,
	openAsrLessons: 3,
	shortTailActionableAvg: 2,         // actionable 平均 ≥2 窗/堂
	shortTailRateRatio: 2,             // actionable 短窗修正率 ≥ 對照組 2 倍
	shortTailMinFixes: 10,             // pooled actionable 純修正＋手動刪除 ≥10
	shortTailMinSegments: 20,          // pooled actionable 短窗段分母 ≥20
	finalTailSevereLessons: 2,         // finalTail 嚴重度例外：3 堂中 ≥2 堂（待人工，不自動轉綠）
	guardIncompleteAvg: 5,             // (a) 不完整型修正平均 ≥5/堂（人工）或占 outcomeUnits ≥25%
	guardIncompleteShare: 0.25,
	guardPrecision: 0.5,               // (b) 標記聯集精確率 ≥50% 且 pooled 聯集候選 ≥30
	guardMinUnionCandidates: 30,
	guardCoverage: 0.5,                // (c) 全候選 coverage ≥50%
});

const MISSING = '—';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const fmt = (v, digits = 0) => (isNum(v) ? v.toFixed(digits) : MISSING);
const pct = (v) => (isNum(v) ? `${(v * 100).toFixed(1)}%` : MISSING);
const sumPresent = (rows, get) => {
	const vals = rows.map(get).filter(isNum);
	return vals.length ? { sum: vals.reduce((a, b) => a + b, 0), n: vals.length } : { sum: null, n: 0 };
};
const ratioOf = (rows, num, den) => {
	let n = 0, d = 0, lessons = 0;
	for (const r of rows) {
		const a = num(r), b = den(r);
		if (isNum(a) && isNum(b)) { n += a; d += b; lessons++; }
	}
	return { value: d > 0 ? n / d : null, num: lessons ? n : null, den: lessons ? d : null, lessons };
};

/** 切出 log 尾端 WHISPER-LOG-DATA v1 JSON；無標記或損壞回 null。 */
export function parseLogData(text) {
	const m = String(text).match(/=== WHISPER-LOG-DATA v1 BEGIN ===\s*([\s\S]*?)\s*=== WHISPER-LOG-DATA v1 END ===/);
	if (!m) return null;
	try { return JSON.parse(m[1]); } catch { return null; }
}

function stepPlaces(file, step) {
	const pa = file?.postAudit;
	if (isNum(pa?.changedPlacesByStep?.[step])) return pa.changedPlacesByStep[step];
	const s = (pa?.steps ?? []).find((x) => x.step === step);
	return isNum(s?.changedPlaces) ? s.changedPlaces : null;
}
function originCustom(file) {
	let total = 0, seen = false;
	for (const s of file?.postAudit?.steps ?? []) {
		if (isNum(s?.placesByOrigin?.custom)) { total += s.placesByOrigin.custom; seen = true; }
	}
	if (isNum(file?.postAudit?.shadowExact?.placesByOrigin?.custom)) {
		total += file.postAudit.shadowExact.placesByOrigin.custom; seen = true;
	}
	return seen ? total : null;
}
function exampleCount(file) {
	let total = 0, seen = false;
	for (const s of file?.postAudit?.steps ?? []) {
		if (Array.isArray(s?.placeExamples)) { total += s.placeExamples.length; seen = true; }
	}
	if (Array.isArray(file?.postAudit?.shadowExact?.examples)) {
		total += file.postAudit.shadowExact.examples.length; seen = true;
	}
	return seen ? total : null;
}

/** 一個 log 檔 → 一列（多檔 log 以 files[] 逐檔展開，合格判定以整份 log 為準）。 */
export function lessonRows(name, data) {
	const files = Array.isArray(data?.files) ? data.files : [];
	const total = sumPresent(files, (f) => f?.editorAtExport?.review?.total ?? f?.recognition?.review?.total);
	const reviewed = sumPresent(files, (f) => f?.editorAtExport?.review?.reviewed);
	const reviewRate = total.sum === 0 ? 1
		: (isNum(total.sum) && isNum(reviewed.sum) && total.sum > 0 ? reviewed.sum / total.sum : null);
	const reasons = [];
	if (data?.exportStage !== 'after_editing') reasons.push(`exportStage=${data?.exportStage ?? MISSING}（須 after_editing）`);
	if (data?.exportState?.completionDeclared !== true) reasons.push('未宣告完成編輯');
	if (reviewRate == null) reasons.push('打勾率缺欄');
	else if (reviewRate < THRESHOLDS.qualifiedReviewRate) reasons.push(`打勾率 ${Math.round(reviewRate * 100)}% < 80%`);
	if (data?.privacy?.includeFullSnapshot !== true) reasons.push('未含完整快照');
	const qualified = reasons.length === 0;
	return files.map((f, i) => ({
		name: files.length > 1 ? `${name}#${i + 1}` : name,
		exportedAt: data?.exportedAt ?? null,
		qualified, reasons, reviewRate, file: f,
		draftBasis: f?.editorAtExport?.draft?.activeEditBasis ?? 'normal',
	}));
}

const oaShortTail = (r) => r.file?.recognition?.windowing?.shortTail ?? null;
const oaShortOutcome = (r) => r.file?.editorAtExport?.shortTailOutcome ?? null;
const oaGuard = (r) => r.file?.recognition?.guardCandidates ?? null;
const oaGuardOutcome = (r) => r.file?.editorAtExport?.guardOutcome ?? null;
const oaVersionOk = (x) => x?.definitionVersion === THRESHOLDS.openAsrDefinitionVersion;
// MF-8：兩燈號各用各分母，條件須在同一組堂上同時成立；版本不符/缺欄不進分母。
// MF-3：續傳堂（replanned_on_resume）短尾規劃口徑不同，排除短尾燈號分母並計數標示。
function openAsrStats(q) {
	const shortAll = q.filter((r) => oaVersionOk(oaShortTail(r)) && oaVersionOk(oaShortOutcome(r)));
	const resumed = shortAll.filter((r) => String(oaShortTail(r).basis ?? '').startsWith('replanned_on_resume'));
	const short = shortAll.filter((r) => !resumed.includes(r));
	const guard = q.filter((r) => oaVersionOk(oaGuard(r)) && oaVersionOk(oaGuardOutcome(r)));
	const sum = (rows, get) => rows.reduce((n, r) => n + (isNum(get(r)) ? get(r) : 0), 0);
	const actFix = (r) => (oaShortOutcome(r).actionable?.pureChanged ?? 0) + (oaShortOutcome(r).actionable?.manualDeleted ?? 0);
	const restFix = (r) => (oaShortOutcome(r).restPureChanged ?? 0) + (oaShortOutcome(r).restManualDeleted ?? 0);
	const guardAgg = (rows) => ({
		lessons: rows.length,
		markedNum: sum(rows, (r) => oaGuardOutcome(r).markedUnionManualChanged),
		markedDen: sum(rows, (r) => oaGuardOutcome(r).markedUnionCandidates),
		unionNum: sum(rows, (r) => oaGuardOutcome(r).unionManualChanged),
		unionDen: sum(rows, (r) => oaGuardOutcome(r).unionCandidates),
		covered: sum(rows, (r) => oaGuardOutcome(r).coveredOutcomeUnits),
		units: sum(rows, (r) => oaGuardOutcome(r).outcomeUnits),
		candidatesTotal: sum(rows, (r) => oaGuard(r).candidatesTotal),
		reviewedNum: sum(rows, (r) => ['loopTruncated', 'seamGapUnfilled', 'speedSuspect']
			.reduce((n, k) => n + (oaGuardOutcome(r).byReason?.[k]?.reviewedManualChanged ?? 0), 0)),
		reviewedDen: sum(rows, (r) => ['loopTruncated', 'seamGapUnfilled', 'speedSuspect']
			.reduce((n, k) => n + (oaGuardOutcome(r).byReason?.[k]?.reviewedCandidates ?? 0), 0)),
	});
	return {
		short: {
			rows: short, lessons: short.length, resumedLessons: resumed.length,
			actionable: sum(short, (r) => oaShortTail(r).mergeability?.actionable),
			durationSec: sum(short, (r) => r.file?.durationSec),
			actFix: sum(short, actFix), actDen: sum(short, (r) => oaShortOutcome(r).actionable?.segmentsTotal),
			restFix: sum(short, restFix), restDen: sum(short, (r) => oaShortOutcome(r).restSegmentsTotal),
			allFix: sum(short, (r) => (oaShortOutcome(r).shortPureChanged ?? 0) + (oaShortOutcome(r).shortManualDeleted ?? 0)),
			allDen: sum(short, (r) => oaShortOutcome(r).shortSegmentsTotal),
			finalTailSevere: short.filter((r) => oaShortTail(r).finalTailActionable === true
				&& ((oaShortOutcome(r).finalTailPureChanged ?? 0) + (oaShortOutcome(r).finalTailManualDeleted ?? 0)
					+ (oaShortOutcome(r).finalTailAdded ?? 0)) >= 1).length,
		},
		guard: { rows: guard, ...guardAgg(guard), agg: guardAgg },
		versionMismatch: q.filter((r) => (oaShortTail(r) && !oaVersionOk(oaShortTail(r)))
			|| (oaGuard(r) && !oaVersionOk(oaGuard(r)))).length,
	};
}

/** 人工註記驗證（MF-8）：鍵＝逐堂列名（basename 或 basename#i）；重名歧義/未知鍵/非法值逐筆忽略並報告。 */
export function parseAnnotations(obj, rows) {
	const map = new Map(), notes = [];
	if (obj == null) return { map, notes };
	if (typeof obj !== 'object' || Array.isArray(obj)) return { map, notes: ['annotations 非物件，整份忽略'] };
	const counts = new Map();
	for (const r of rows) counts.set(r.name, (counts.get(r.name) ?? 0) + 1);
	for (const [key, val] of Object.entries(obj)) {
		const count = val?.incompleteFixCount;
		if (!counts.has(key)) { notes.push(`annotations「${key}」無對應 log 列，忽略`); continue; }
		if (counts.get(key) > 1) { notes.push(`annotations「${key}」重名歧義（${counts.get(key)} 列），忽略`); continue; }
		if (!Number.isInteger(count) || count < 0) { notes.push(`annotations「${key}」incompleteFixCount 非非負整數，忽略`); continue; }
		map.set(key, count);
	}
	return { map, notes };
}

function pooledStats(rows) {
	const q = rows.filter((r) => r.qualified);
	const F = (get) => (r) => get(r.file);
	const byKind = {};
	for (const kind of ['suspect', 'seam', 'loop']) {
		byKind[kind] = ratioOf(q,
			F((f) => f?.editorAtExport?.review?.byKind?.[kind]?.reviewedAndChanged),
			F((f) => f?.editorAtExport?.review?.byKind?.[kind]?.reviewed));
	}
	return {
		lessons: q.length,
		marks: sumPresent(q, F((f) => f?.editorAtExport?.review?.total ?? f?.recognition?.review?.total)),
		precisionManual: ratioOf(q,
			F((f) => f?.editorAtExport?.review?.reviewedAndChangedManual),
			F((f) => f?.editorAtExport?.review?.reviewed)),
		byKind,
		coverage: ratioOf(q,
			F((f) => f?.editorAtExport?.review?.manualChangedInMarks),
			F((f) => f?.editorAtExport?.manualChangedSegments)),
		tooFastRate: ratioOf(q,
			F((f) => f?.editorAtExport?.tooFastManualChanged),
			F((f) => f?.editorAtExport?.tooFastBaseline12)),
		tooFastMarkRate: ratioOf(q,
			F((f) => f?.editorAtExport?.tooFastBaseline12),
			F((f) => f?.recognition?.stats?.segments)),
		seamShare: ratioOf(q,
			F((f) => f?.recognition?.review?.regions?.byKind?.seam),
			F((f) => f?.recognition?.review?.regions?.total)),
		gapFailures: sumPresent(q, F((f) => f?.recognition?.gapFillFailures)),
		exactPlaces: q.map((r) => stepPlaces(r.file, 'medicalExact') ?? r.file?.postAudit?.shadowExact?.places ?? null),
		fuzzyPlaces: sumPresent(q, (r) => stepPlaces(r.file, 'fuzzy')),
		examples: sumPresent(q, (r) => exampleCount(r.file)),
		customHits: sumPresent(q, (r) => originCustom(r.file)),
		dictAdds: sumPresent(q, F((f) => f?.editorAtExport?.dictAdds?.events)),
		dictApplied: sumPresent(q, F((f) => f?.editorAtExport?.dictAdds?.appliedPlaces)),
		autoExtend: q.map((r) => r.file?.simulations?.autoExtend?.cps12 ?? null),
		// M1a MF-3：draft_restored 堂的 activeEditSec 跨 session 不可比，排除 pooled 並標示
		activeEdit: sumPresent(q.filter((r) => r.draftBasis !== 'draft_restored'),
			F((f) => f?.editorAtExport?.activeEditSecEstimate)),
		draftRestoredLessons: q.filter((r) => r.draftBasis === 'draft_restored').length,
		openAsr: openAsrStats(q),
	};
}

const LIGHT = { wait: '未達累積', hold: '未觸發維持', go: '已觸發建議立項', manual: '待人工' };

export function triggerLights(rows, p, annotations = new Map()) {
	const q = rows.filter((r) => r.qualified);
	const lights = [];
	const add = (name, threshold, current, status) => lights.push({ name, threshold, current, status });

	// 模糊守衛：顯內視鏡類誤傷再現 ≥1 立即查（範例候選）；誤傷率靠抽查
	const recurrence = q.reduce((n, r) => n + (r.file?.postAudit?.steps ?? [])
		.flatMap((s) => s.placeExamples ?? [])
		.filter((e) => e.zh === '內視鏡' && String(e.raw ?? '').includes('微鏡')).length, 0);
	add('模糊守衛驗收／再調', '誤傷再現 ≥1 立即查；誤傷率 >10% 且 ≥3 處 pooled 調門檻（抽查）',
		`再現候選 ${recurrence} 處；fuzzy 命中 ${fmt(p.fuzzyPlaces.sum)} 處；待抽查範例 ${fmt(p.examples.sum)} 處`,
		recurrence >= 1 ? LIGHT.go : q.length < 3 ? LIGHT.wait : LIGHT.manual);

	// 精確預設開
	const exactRun = p.exactPlaces.some((v, i) => isNum(v) && v >= THRESHOLDS.exactPlacesPerLesson
		&& isNum(p.exactPlaces[i + 1]) && p.exactPlaces[i + 1] >= THRESHOLDS.exactPlacesPerLesson);
	add('精確替換預設開', `命中 ≥${THRESHOLDS.exactPlacesPerLesson} 處/堂連 ${THRESHOLDS.exactConsecutiveLessons} 堂且抽查 ≥${THRESHOLDS.exactManualCheckPlaces} 零誤傷`,
		`逐堂命中 ${p.exactPlaces.map((v) => fmt(v)).join('／') || MISSING}；待抽查範例 ${fmt(p.examples.sum)} 處`,
		exactRun ? LIGHT.manual : q.length < THRESHOLDS.exactConsecutiveLessons ? LIGHT.wait : LIGHT.hold);

	add('提示詞預設開', '同檔 A/B 有感（修正 −15% 且 ≥8 或待確認 −25%）且 leak=0、耗時增幅 <20%',
		'pooled log 算不出，須同檔 A/B', LIGHT.manual);

	const gapAvg = p.gapFailures.n ? p.gapFailures.sum / p.gapFailures.n : null;
	const seamReady = q.length >= THRESHOLDS.seamLessons && isNum(p.seamShare.value) && isNum(gapAvg) && isNum(p.byKind.seam.value);
	add('seam padding／邊界', `區域佔比 ≥20% 且補聽失敗平均 ≥${THRESHOLDS.seamGapFailuresAvg}/堂 且 seam 真錯率 ≥50%，pooled ${THRESHOLDS.seamLessons} 堂`,
		`佔比 ${pct(p.seamShare.value)}；失敗平均 ${fmt(gapAvg, 1)}；真錯率 ${pct(p.byKind.seam.value)}`,
		!seamReady ? LIGHT.wait
			: (p.seamShare.value >= THRESHOLDS.seamRegionShare && gapAvg >= THRESHOLDS.seamGapFailuresAvg
				&& p.byKind.seam.value >= THRESHOLDS.seamPrecision) ? LIGHT.go : LIGHT.hold);

	const channelDb = q.map((r) => {
		const rms = r.file?.audio?.decode?.channelRms;
		if (!Array.isArray(rms) || rms.length < 2 || !(rms[0] > 0) || !(rms[1] > 0)) return null;
		return Math.abs(20 * Math.log10(rms[0] / rms[1]));
	}).filter(isNum);
	add('聲道選擇', `兩聲道差 >${THRESHOLDS.channelDiffDb} dB，1 堂成立`,
		channelDb.length ? `最大 ${Math.max(...channelDb).toFixed(1)} dB` : MISSING,
		!channelDb.length ? LIGHT.wait : Math.max(...channelDb) > THRESHOLDS.channelDiffDb ? LIGHT.go : LIGHT.hold);

	const rmsBefore = q.map((r) => r.file?.audio?.normalize?.rmsBefore ?? null);
	const rmsRun = rmsBefore.some((v, i) => isNum(v) && v < THRESHOLDS.rmsBeforeMin
		&& isNum(rmsBefore[i + 1]) && rmsBefore[i + 1] < THRESHOLDS.rmsBeforeMin);
	add('RMS 正規化', `rmsBefore <${THRESHOLDS.rmsBeforeMin} 連續 2 堂`,
		`逐堂 ${rmsBefore.map((v) => fmt(v, 4)).join('／') || MISSING}`,
		rmsRun ? LIGHT.go : q.length < 2 ? LIGHT.wait : LIGHT.hold);

	const vadBad = q.some((r) => (r.file?.recognition?.skippedCount ?? 0) > 0);
	const vadRatioBad = q.some((r) => isNum(r.file?.vad?.speechRatio) && r.file.vad.speechRatio < THRESHOLDS.vadSpeechRatioMin);
	add('VAD 參數', 'skippedCount>0 或 speechRatio <0.9 且有漏字證據（人工）',
		`skipped>0：${vadBad ? '是' : '否'}；speechRatio<0.9：${vadRatioBad ? '是' : '否'}`,
		vadBad ? LIGHT.go : vadRatioBad ? LIGHT.manual : q.length ? LIGHT.hold : LIGHT.wait);

	// 啟發式：分 kind 虛驚率
	const kindFalse = Object.entries(p.byKind)
		.filter(([, v]) => isNum(v.den) && v.den > 0)
		.map(([k, v]) => [k, 1 - v.value, v.den]);
	const reviewedTotal = p.precisionManual.den;
	add('啟發式門檻（speed/gap）', `某類虛驚率 >30%，pooled 標記 ≥${THRESHOLDS.heuristicMinReviewed}`,
		kindFalse.length ? kindFalse.map(([k, v, d]) => `${k} ${pct(v)}（n=${d}）`).join('；') : MISSING,
		!isNum(reviewedTotal) || reviewedTotal < THRESHOLDS.heuristicMinReviewed ? LIGHT.wait
			: kindFalse.some(([, v]) => v > THRESHOLDS.heuristicFalseRate) ? LIGHT.go : LIGHT.hold);

	const cpsReady = isNum(p.tooFastRate.den) && p.tooFastRate.den >= THRESHOLDS.cpsMinTooFast;
	let cpsStatus = LIGHT.wait, cpsNote = '';
	if (cpsReady && isNum(p.tooFastRate.value)) {
		if (p.tooFastRate.value < 0.15) { cpsStatus = LIGHT.go; cpsNote = '議 15'; }
		else if (p.tooFastRate.value > 0.5 && isNum(p.tooFastMarkRate.value) && p.tooFastMarkRate.value < 0.01) { cpsStatus = LIGHT.go; cpsNote = '議 9'; }
		else cpsStatus = LIGHT.hold;
	}
	add('CPS 門檻檔位', `pooled 太快段 ≥${THRESHOLDS.cpsMinTooFast}；被改率 <15% 議 15、>50% 且標記率 <1% 議 9、≥30% 且標記率 1–3% 維持 12`,
		`太快 ${fmt(p.tooFastRate.den)} 段；被改率 ${pct(p.tooFastRate.value)}；標記率 ${pct(p.tooFastMarkRate.value)}${cpsNote ? `；${cpsNote}` : ''}`,
		cpsStatus);

	const mergeReversalLessons = q.filter((r) => (r.file?.editorAtExport?.autoMergeRuns ?? [])
		.some((run) => isNum(run.tooFastAfter) && isNum(run.tooFastBefore) && run.tooFastAfter > run.tooFastBefore)).length;
	add('自動合併門檻／CPS 護欄', 'tooFastAfter>tooFastBefore 出現 2 堂 → 護欄小案',
		`反轉堂數 ${mergeReversalLessons}`,
		mergeReversalLessons >= 2 ? LIGHT.go : q.length < 2 ? LIGHT.wait : LIGHT.hold);

	add('16 字／2 行／>7 秒標記', '複合條件離線模擬標記率 1–3% 且使用者明示可讀性痛點（人工）',
		'pooled log 不判讀，離線模擬先行', LIGHT.manual);

	const saveFailures = sumPresent(q, (r) => r.file?.editorAtExport?.dictAdds?.saveFailures);
	add('詞彙閉環成效', 'adds ≥3/堂且 applied ≥5、conflicts/events <20%、saveFailures=0、次堂自訂命中 ≥5（2–3 堂）',
		`adds ${fmt(p.dictAdds.sum)}；applied ${fmt(p.dictApplied.sum)}；自訂命中 ${fmt(p.customHits.sum)}；saveFailures ${fmt(saveFailures.sum)}`,
		isNum(saveFailures.sum) && saveFailures.sum > 0 ? LIGHT.go : q.length < 2 ? LIGHT.wait : LIGHT.manual);

	const largeReady = q.length >= THRESHOLDS.largeModelLessons && isNum(p.precisionManual.value) && isNum(p.coverage.value);
	add('大模型重跑待確認立項', `真錯率 ≥70% 且涵蓋率 ≥50% 且聽錯型 ≥50%（人工分類），pooled ${THRESHOLDS.largeModelLessons} 堂；涵蓋率 <50% 直接否決局部重跑`,
		`真錯率 ${pct(p.precisionManual.value)}；涵蓋率 ${pct(p.coverage.value)}；聽錯型 待人工分類`,
		!largeReady ? LIGHT.wait
			: p.coverage.value < THRESHOLDS.largeModelCoverage ? '否決（涵蓋率不足）'
			: p.precisionManual.value >= THRESHOLDS.largeModelPrecision ? LIGHT.manual : LIGHT.hold);

	const rtf = q.map((r) => r.file?.performance?.realtimeFactor ?? null).filter(isNum);
	add('BlackBear spike', `realtimeFactor 持續 >${THRESHOLDS.blackbearRealtimeFactor} 或使用者明示等待痛點（人工）`,
		rtf.length ? `逐堂 ${rtf.map((v) => v.toFixed(2)).join('／')}` : MISSING,
		rtf.filter((v) => v > THRESHOLDS.blackbearRealtimeFactor).length >= 2 ? LIGHT.go
			: q.length ? LIGHT.hold : LIGHT.wait);

	const reloads = sumPresent(q, (r) => r.file?.recognition?.workerReloads);
	add('後端穩定性（插隊項）', 'workerReloads >0 或耗時退化 >30%（人工比對）',
		`reloads ${fmt(reloads.sum)}`,
		isNum(reloads.sum) && reloads.sum > 0 ? LIGHT.go : q.length ? LIGHT.hold : LIGHT.wait);

	const extendMeet = p.autoExtend.filter((x) => x && isNum(x.fixable) && isNum(x.candidates) && x.candidates > 0
		&& x.fixable >= THRESHOLDS.autoExtendMinFixable && x.fixable / x.candidates >= THRESHOLDS.autoExtendMinShare).length;
	add('auto-extend 功能化', `每堂 CPS12 fixable ≥${THRESHOLDS.autoExtendMinFixable} 且占候選 ≥50%`,
		`逐堂 ${p.autoExtend.map((x) => (x ? `${fmt(x.fixable)}/${fmt(x.candidates)}` : MISSING)).join('／') || MISSING}`,
		extendMeet >= 2 ? LIGHT.go : extendMeet === 1 || !p.autoExtend.some(Boolean) ? LIGHT.wait : LIGHT.hold);


	// M2b 燈號一：短尾併窗／重平衡（MF-1 actionable 主看；finalTail 例外待人工）
	{
		const st = p.openAsr.short;
		const avg = st.lessons ? st.actionable / st.lessons : null;
		const perHour = st.durationSec > 0 ? st.actionable / (st.durationSec / 3600) : null;
		const actRate = st.actDen > 0 ? st.actFix / st.actDen : null;
		const restRate = st.restDen > 0 ? st.restFix / st.restDen : null;
		const ratio = isNum(actRate) && restRate > 0 ? actRate / restRate : null;
		const cond1 = isNum(avg) && avg >= THRESHOLDS.shortTailActionableAvg;
		const cond2 = st.actFix >= THRESHOLDS.shortTailMinFixes && st.actDen >= THRESHOLDS.shortTailMinSegments
			&& ((isNum(ratio) && ratio >= THRESHOLDS.shortTailRateRatio) || (restRate === 0 && st.actFix > 0));
		const status = st.lessons < THRESHOLDS.openAsrLessons ? LIGHT.wait
			: cond1 && cond2 ? LIGHT.go
			: st.finalTailSevere >= THRESHOLDS.finalTailSevereLessons ? LIGHT.manual : LIGHT.hold;
		add('短尾併窗／重平衡立項（OpenASR）',
			`pooled ≥${THRESHOLDS.openAsrLessons} 堂：actionable 平均 ≥${THRESHOLDS.shortTailActionableAvg}/堂，且 actionable 短窗修正率 ≥對照組 ${THRESHOLDS.shortTailRateRatio} 倍、pooled 修正 ≥${THRESHOLDS.shortTailMinFixes}、分母 ≥${THRESHOLDS.shortTailMinSegments}；finalTail 嚴重度 ≥${THRESHOLDS.finalTailSevereLessons} 堂例外待人工`,
			`openAsr 堂 ${st.lessons}（續傳排除 ${st.resumedLessons}）；actionable 平均 ${fmt(avg, 2)}/堂、${fmt(perHour, 2)}/小時；actionable 修正率 ${pct(actRate)}（${st.actFix}/${st.actDen}）vs 對照 ${pct(restRate)}（${st.restFix}/${st.restDen}）${restRate === 0 && st.actFix > 0 ? '（對照組零修正）' : `，倍率 ${fmt(ratio, 2)}`}；全短窗診斷 ${st.allFix}/${st.allDen}；finalTail 嚴重度 ${st.finalTailSevere} 堂`,
			status);
	}

	// M2b 燈號二：守衛候選重試（MF-5 標記聯集主看；(a) 人工分類，缺註記至多待人工）
	{
		const g = p.openAsr.guard;
		const annotatedRows = g.rows.filter((r) => annotations.has(r.name));
		const useAnnotated = annotatedRows.length >= THRESHOLDS.openAsrLessons;
		const agg = useAnnotated ? g.agg(annotatedRows) : g;
		const precision = agg.markedDen > 0 ? agg.markedNum / agg.markedDen : null;
		const coverage = agg.units > 0 ? agg.covered / agg.units : null;
		const condB = isNum(precision) && precision >= THRESHOLDS.guardPrecision
			&& agg.markedDen >= THRESHOLDS.guardMinUnionCandidates;
		const condC = isNum(coverage) && coverage >= THRESHOLDS.guardCoverage;
		const incompleteSum = annotatedRows.reduce((n, r) => n + annotations.get(r.name), 0);
		const incompleteAvg = annotatedRows.length ? incompleteSum / annotatedRows.length : null;
		const incompleteShare = agg.units > 0 && useAnnotated ? incompleteSum / agg.units : null;
		const condA = useAnnotated && ((isNum(incompleteAvg) && incompleteAvg >= THRESHOLDS.guardIncompleteAvg)
			|| (isNum(incompleteShare) && incompleteShare >= THRESHOLDS.guardIncompleteShare));
		let status, veto = '';
		if (g.lessons < THRESHOLDS.openAsrLessons) status = LIGHT.wait;
		else if (!condB || !condC) {
			status = LIGHT.hold;
			veto = `；否決：${!condB ? '(b) 標記聯集精確率/候選數不足（守衛太吵）' : ''}${!condB && !condC ? '＋' : ''}${!condC ? '(c) coverage 不足（錯誤散在候選外）' : ''}`;
		} else if (!useAnnotated) status = LIGHT.manual;
		else status = condA ? LIGHT.go : LIGHT.hold;
		if (status === LIGHT.hold && useAnnotated && condB && condC) veto = '；否決：(a) 不完整型修正不足（漏句不多）';
		const reviewedRate = g.reviewedDen > 0 ? g.reviewedNum / g.reviewedDen : null;
		add('守衛候選重試立項（OpenASR）',
			`pooled ≥${THRESHOLDS.openAsrLessons} 堂同組同時：(a) 不完整型修正（人工分類）平均 ≥${THRESHOLDS.guardIncompleteAvg}/堂或占 outcomeUnits ≥25%；(b) 標記聯集精確率 ≥50% 且聯集候選 ≥${THRESHOLDS.guardMinUnionCandidates}；(c) 全候選 coverage ≥50%`,
			`openAsr 堂 ${g.lessons}、已註記 ${annotatedRows.length} 堂；(a) ${useAnnotated ? `平均 ${fmt(incompleteAvg, 2)}/堂、占 ${pct(incompleteShare)}（人工分類）` : '待人工註記'}；(b) ${pct(precision)}（${agg.markedNum}/${agg.markedDen}，含代理診斷 ${agg.unionNum}/${agg.unionDen}）；(c) ${pct(coverage)}（${agg.covered}/${agg.units}）；reviewed 子集精確率 ${pct(reviewedRate)}（${g.reviewedNum}/${g.reviewedDen}，coverage 有未檢視區偏差、主值偏高）；聯集/候選總數 ${g.unionDen}/${g.candidatesTotal}${veto}`,
			status);
	}

	return lights;
}

export function renderReport(rows, skipped, annotations = new Map(), annotationNotes = []) {
	const p = pooledStats(rows);
	const lines = ['# Pooled 判讀報告', ''];
	if (skipped.length) {
		lines.push('## 跳過（無標記／JSON 損壞）', ...skipped.map((s) => `- ${s}：跳過`), '');
	}
	if (annotationNotes.length) {
		lines.push('## 人工註記忽略（逐筆）', ...annotationNotes.map((s) => `- ${s}`), '');
	}
	// 設定可比性：與多數堂 model/backend/dtype 不同者示警，不自動剔除
	const settingKey = (r) => [r.file?.settings?.model, r.file?.settings?.backend, r.file?.settings?.dtype]
		.map((v) => v ?? MISSING).join('/');
	const counts = new Map();
	for (const r of rows) counts.set(settingKey(r), (counts.get(settingKey(r)) ?? 0) + 1);
	const majority = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

	lines.push('## 逐堂表', '',
		'| 檔名 | 日期 | 合格 | 段數 | 待確認（byKind） | 打勾率 | 精確率 manual | 純手動修正 | 涵蓋率 | 太快/被改率 | fuzzy/exact(shadow) | dictAdds | 校對秒代理 | RTF | 短尾 actionable/短窗段 | 守衛候選/覆蓋率 | model/backend/dtype | settings/dict hash |',
		'|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
	for (const r of rows) {
		const f = r.file, e = f?.editorAtExport, rev = e?.review;
		const byKind = f?.recognition?.review?.byKind;
		const exact = stepPlaces(f, 'medicalExact') ?? f?.postAudit?.shadowExact?.places ?? null;
		const warn = settingKey(r) !== majority ? '（設定不同，判讀分層）' : '';
		const oaSt = oaShortTail(r), oaGo = oaGuardOutcome(r), oaGc = oaGuard(r);
		const oaShortCell = oaVersionOk(oaSt) ? `${fmt(oaSt.mergeability?.actionable)}/${fmt(oaSt.shortWindowSegments)}` : MISSING;
		const oaGuardCell = oaVersionOk(oaGc) && oaVersionOk(oaGo) ? `${fmt(oaGc.candidatesTotal)}/${pct(oaGo.candidateCoverage)}` : MISSING;
		lines.push(`| ${r.name} | ${r.exportedAt?.slice(0, 10) ?? MISSING} | ${r.qualified ? '合格' : `不合格：${r.reasons.join('；')}`} | ${fmt(f?.recognition?.stats?.segments)} | ${fmt(rev?.total ?? f?.recognition?.review?.total)}（${byKind ? Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join('、') : MISSING}） | ${pct(r.reviewRate)} | ${pct(rev?.precisionProxyManual)} | ${fmt(e?.manualChangedSegments)} | ${pct(rev?.coverageRate)} | ${fmt(e?.tooFastBaseline12)}/${pct(e?.tooFastManualChangedRate)} | ${fmt(stepPlaces(f, 'fuzzy'))}/${fmt(exact)} | ${fmt(e?.dictAdds?.events)} | ${r.draftBasis === 'draft_restored' ? '—（草稿還原，排除）' : fmt(e?.activeEditSecEstimate)} | ${fmt(f?.performance?.realtimeFactor, 2)} | ${oaShortCell} | ${oaGuardCell} | ${settingKey(r)}${warn} | ${f?.settings?.settingsHash ?? MISSING}/${f?.settings?.dictHash ?? MISSING} |`);
	}
	lines.push('', '## Pooled 表（僅合格堂；缺欄不進分母）', '',
		`- 合格堂數：${p.lessons}`,
		`- pooled 標記：${fmt(p.marks.sum)}`,
		`- 精確率（manual 口徑）：${pct(p.precisionManual.value)}（${fmt(p.precisionManual.num)}/${fmt(p.precisionManual.den)}）`,
		...Object.entries(p.byKind).map(([k, v]) => `- 分 kind ${k}：精確率 ${pct(v.value)}、虛驚率 ${isNum(v.value) ? pct(1 - v.value) : MISSING}（n=${fmt(v.den)}）`),
		`- 涵蓋率：${pct(p.coverage.value)}（${fmt(p.coverage.num)}/${fmt(p.coverage.den)}）`,
		`- 太快被改率：${pct(p.tooFastRate.value)}（${fmt(p.tooFastRate.num)}/${fmt(p.tooFastRate.den)}）`,
		`- seam 區域佔比：${pct(p.seamShare.value)}；gapFillFailures 平均：${p.gapFailures.n ? (p.gapFailures.sum / p.gapFailures.n).toFixed(1) : MISSING}/堂`,
		`- exact/shadow 逐堂命中：${p.exactPlaces.map((v) => fmt(v)).join('／') || MISSING}；範例待抽查：${fmt(p.examples.sum)} 處（待人工）`,
		`- 詞彙 adds/applied/自訂命中：${fmt(p.dictAdds.sum)}/${fmt(p.dictApplied.sum)}/${fmt(p.customHits.sum)}`,
		`- 校對秒代理（僅 normal 堂）：${p.activeEdit.n ? `${fmt(p.activeEdit.sum / p.activeEdit.n)} 秒/堂（n=${p.activeEdit.n}）` : MISSING}；草稿還原堂 ${p.draftRestoredLessons} 堂排除 activeEditSec（跨 session 不可比，其餘欄位照常計入）`,
		`- OpenASR 短尾：堂 ${p.openAsr.short.lessons}（續傳排除 ${p.openAsr.short.resumedLessons}、版本不符 ${p.openAsr.versionMismatch}）；actionable ${p.openAsr.short.actionable} 窗；actionable 修正 ${p.openAsr.short.actFix}/${p.openAsr.short.actDen} vs 對照 ${p.openAsr.short.restFix}/${p.openAsr.short.restDen}`,
		`- OpenASR 守衛：堂 ${p.openAsr.guard.lessons}；標記聯集 ${p.openAsr.guard.markedNum}/${p.openAsr.guard.markedDen}；coverage ${p.openAsr.guard.covered}/${p.openAsr.guard.units}；已註記 ${rows.filter((r) => annotations.has(r.name)).length} 堂`,
		'', '## 觸發燈號', '', '| 決策 | 門檻 | 現值 | 燈號 |', '|---|---|---|---|',
		...triggerLights(rows, p, annotations).map((l) => `| ${l.name} | ${l.threshold} | ${l.current} | ${l.status} |`),
		'', '註：聽錯型、範例誤傷抽查與不完整型分類為人工項，腳本不自動判讀；累積不足只顯「未達累積」。不完整型口徑：因漏字/截斷補字或新增段計 1，純標點/同音字/專名不計（--annotations 注入，標人工分類）。');
	return lines.join('\n') + '\n';
}

function main(argv) {
	const args = argv.slice(2);
	let outPath = null, annotationsPath = null;
	const files = [];
	for (let i = 0; i < args.length; i++) {
		if (args[i] === '--out' || args[i] === '--annotations') {
			const val = args[++i];
			if (!val || val.startsWith('--')) { console.error(`${args[i - 1]} 缺值`); process.exit(2); }
			if (args[i - 1] === '--out') outPath = val; else annotationsPath = val;
		} else if (args[i].startsWith('--') && args[i] !== '--help') { console.error(`未知旗標：${args[i]}`); process.exit(2); }
		else files.push(args[i]);
	}
	if (args.includes('--help') || args.includes('-h')) {
		console.log('用法：node scripts/pooled-report.mjs [--out report.md] [--annotations notes.json] log1.txt [log2.txt …]');
		return;
	}
	if (!files.length) {
		console.error('用法：node scripts/pooled-report.mjs [--out report.md] [--annotations notes.json] log1.txt [log2.txt …]');
		process.exit(2);
	}
	const rows = [], skipped = [];
	for (const file of files) {
		let data = null;
		try { data = parseLogData(fs.readFileSync(file, 'utf8')); } catch { data = null; }
		if (!data || !Array.isArray(data.files)) { skipped.push(path.basename(file)); continue; }
		rows.push(...lessonRows(path.basename(file), data));
	}
	let annotations = new Map(), annotationNotes = [];
	if (annotationsPath) {
		try {
			({ map: annotations, notes: annotationNotes } =
				parseAnnotations(JSON.parse(fs.readFileSync(annotationsPath, 'utf8')), rows));
		} catch { annotationNotes = ['annotations 檔讀取/JSON 解析失敗，整份忽略']; }
	}
	const report = renderReport(rows, skipped, annotations, annotationNotes);
	if (outPath) fs.writeFileSync(outPath, report);
	else process.stdout.write(report);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv);
