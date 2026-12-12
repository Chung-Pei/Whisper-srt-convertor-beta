// tests/round46-m2b-g3-lights.spec.ts — M2b G3 OpenASR 兩燈號＋annotations（離線 Node）
import { test, expect } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const SCRIPT = path.join(__dirname, '..', 'scripts', 'pooled-report.mjs');

function oaLog(over: any = () => {}) {
	const file: any = {
		file: { name: 'lesson.mp4' }, status: 'done', durationSec: 3600,
		settings: { model: 'm', backend: 'wasm', dtype: 'fp32', settingsHash: 'a', dictHash: 'b' },
		recognition: {
			stats: { segments: 700 }, review: { total: 20, byKind: { suspect: 14, seam: 5, loop: 1 }, regions: { total: 17, byKind: { suspect: 12, seam: 4, loop: 1 } } },
			windowing: { shortTail: { definitionVersion: 1, basis: 'normal; effectiveDur<3s',
				mergeability: { actionable: 3 }, finalTailActionable: false, shortWindowSegments: 12 } },
			guardCandidates: { definitionVersion: 1, candidatesTotal: 20, unionCandidates: 16 },
		},
		editorAtExport: {
			review: { total: 20, reviewed: 20, reviewedAndChangedManual: 16,
				byKind: { suspect: { reviewed: 14, reviewedAndChanged: 12 }, seam: { reviewed: 5, reviewedAndChanged: 3 }, loop: { reviewed: 1, reviewedAndChanged: 1 } },
				manualChangedInMarks: 18 },
			manualChangedSegments: 30,
			shortTailOutcome: { definitionVersion: 1, shortPureChanged: 5, shortManualDeleted: 1, shortSegmentsTotal: 12,
				restPureChanged: 20, restManualDeleted: 0, restSegmentsTotal: 600,
				actionable: { segmentsTotal: 10, pureChanged: 4, manualDeleted: 1, added: 0 },
				finalTailPureChanged: 0, finalTailManualDeleted: 0, finalTailAdded: 0 },
			guardOutcome: { definitionVersion: 1, markedUnionCandidates: 12, markedUnionManualChanged: 8,
				unionCandidates: 16, unionManualChanged: 9, outcomeUnits: 30, coveredOutcomeUnits: 20, candidateCoverage: 20 / 30,
				byReason: { loopTruncated: { reviewedCandidates: 1, reviewedManualChanged: 1 },
					seamGapUnfilled: { reviewedCandidates: 5, reviewedManualChanged: 3 },
					speedSuspect: { reviewedCandidates: 14, reviewedManualChanged: 12 } } },
		},
	};
	const data: any = { schemaVersion: 1, exportStage: 'after_editing', exportedAt: '2026-12-12T01:00:00.000Z',
		privacy: { includeFullSnapshot: true }, exportState: { completionDeclared: true }, files: [file] };
	over(data);
	return data;
}
function writeLog(dir: string, name: string, data: any) {
	const p = path.join(dir, name);
	fs.writeFileSync(p, `檔頭\n\n=== WHISPER-LOG-DATA v1 BEGIN ===\n${JSON.stringify(data)}\n=== WHISPER-LOG-DATA v1 END ===\n`);
	return p;
}
function run(dir: string, logs: any[], annotations?: any) {
	const paths = logs.map((d, i) => writeLog(dir, `l${i + 1}.txt`, d));
	const args = [SCRIPT];
	if (annotations !== undefined) {
		const ap = path.join(dir, 'notes.json');
		fs.writeFileSync(ap, JSON.stringify(annotations));
		args.push('--annotations', ap);
	}
	return execFileSync('node', [...args, ...paths], { encoding: 'utf8' });
}
const three = (over?: any) => [oaLog(over), oaLog(over), oaLog(over)];

test.describe('M2b G3 OpenASR 燈號', () => {
	test('兩燈號達標 go（annotations 人工分類）', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm2b-'));
		try {
			const out = run(dir, three(), { 'l1.txt': { incompleteFixCount: 6 }, 'l2.txt': { incompleteFixCount: 6 }, 'l3.txt': { incompleteFixCount: 6 } });
			expect(out).toMatch(/短尾併窗／重平衡立項（OpenASR）[\s\S]*?已觸發建議立項/);
			expect(out).toMatch(/守衛候選重試立項（OpenASR）[\s\S]*?已觸發建議立項/);
			expect(out).toContain('3/12'); // 逐堂短尾欄
			expect(out).toContain('20/66.7%'); // 逐堂守衛欄
			expect(out).toContain('/小時');
		} finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});
	test('缺 annotations 守衛至多待人工；(b) 不足直接否決不待人工', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm2b-'));
		try {
			expect(run(dir, three())).toMatch(/守衛候選重試立項（OpenASR）[\s\S]*?待人工/);
			const weak = three((d: any) => { d.files[0].editorAtExport.guardOutcome.markedUnionManualChanged = 2; });
			const out = run(dir, weak);
			expect(out).toMatch(/守衛候選重試立項（OpenASR）[\s\S]*?未觸發維持/);
			expect(out).toContain('否決：(b)');
		} finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});
	test('未達累積、版本不符與續傳堂不進短尾分母', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm2b-'));
		try {
			const logs = [oaLog(), oaLog((d: any) => { d.files[0].recognition.windowing.shortTail.definitionVersion = 2; }),
				oaLog((d: any) => { d.files[0].recognition.windowing.shortTail.basis = 'replanned_on_resume; x'; })];
			const out = run(dir, logs);
			expect(out).toContain('openAsr 堂 1（續傳排除 1）');
			expect(out).toMatch(/短尾併窗／重平衡立項（OpenASR）[\s\S]*?未達累積/);
		} finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});
	test('finalTail 嚴重度例外待人工（主條件不達）', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm2b-'));
		try {
			const logs = three((d: any) => {
				d.files[0].recognition.windowing.shortTail.mergeability.actionable = 1;
				d.files[0].recognition.windowing.shortTail.finalTailActionable = true;
				d.files[0].editorAtExport.shortTailOutcome.finalTailAdded = 1;
			});
			expect(run(dir, logs)).toMatch(/短尾併窗／重平衡立項（OpenASR）[\s\S]*?待人工/);
		} finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});
	test('annotations 逐筆忽略：未知鍵/非法值/重名歧義；CLI 旗標錯誤', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm2b-'));
		try {
			const out = run(dir, [oaLog(), oaLog()], { 'l1.txt': { incompleteFixCount: -1 }, 'nope.txt': { incompleteFixCount: 3 } });
			expect(out).toContain('人工註記忽略');
			expect(out).toContain('非非負整數');
			expect(out).toContain('無對應 log 列');
			// 重名：同 basename 兩檔（不同目錄）
			const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'm2b2-'));
			const p1 = writeLog(dir, 'same.txt', oaLog()); const p2 = writeLog(d2, 'same.txt', oaLog());
			const ap = path.join(dir, 'n.json'); fs.writeFileSync(ap, JSON.stringify({ 'same.txt': { incompleteFixCount: 5 } }));
			const out2 = execFileSync('node', [SCRIPT, '--annotations', ap, p1, p2], { encoding: 'utf8' });
			expect(out2).toContain('重名歧義');
			fs.rmSync(d2, { recursive: true, force: true });
			expect(spawnSync('node', [SCRIPT, '--annotations']).status).toBe(2);
			expect(spawnSync('node', [SCRIPT, '--bogus', 'x.txt']).status).toBe(2);
		} finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});
});
