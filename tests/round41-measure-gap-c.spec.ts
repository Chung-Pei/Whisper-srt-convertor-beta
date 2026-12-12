// tests/round41-measure-gap-c.spec.ts — 量測丙：N1 beforeunload/pagehide＋G3 pooled 腳本
import { test, expect, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'togglePreviewPanel', 'renderRightRail', 'syncStage'];

async function open(browser: Browser) {
	const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
	const page = await ctx.newPage();
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	return { ctx, page };
}

async function setupEditor(page: Page) {
	await page.evaluate(() => {
		const T = (window as any).__t;
		const chunks = [
			{ timestamp: [0, 3], text: '第一段辨識文字' },
			{ timestamp: [3, 6], text: '第二段辨識文字' },
		];
		const item = { id: 951, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], 'n1.mp4', { type: 'video/mp4' }),
			chunks: JSON.parse(JSON.stringify(chunks)), reviewMarks: [] };
		T.batchQueue.push(item);
		T.initEditor(JSON.parse(JSON.stringify(chunks)), 'srt', 951);
		const dl = document.getElementById('dlBtn') as HTMLAnchorElement;
		dl.href = URL.createObjectURL(new Blob(['OLD-SRT'], { type: 'text/plain' }));
		dl.download = 'n1.srt';
		T.renderBatchQueue();
		T.togglePreviewPanel(951);
		T.renderRightRail();
		T.syncStage('review');
	});
}

const fireBeforeUnload = (page: Page) => page.evaluate(() => {
	const e = new Event('beforeunload', { cancelable: true });
	window.dispatchEvent(e);
	return e.defaultPrevented;
});

test.describe('量測丙 N1 beforeunload＋pagehide', () => {
	test('N1-01 未綁定／乾淨不攔；未套用即時重算攔截；套用後不攔', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			expect(await fireBeforeUnload(page)).toBe(false); // 未綁定守衛：開頁未辨識不誤攔
			await setupEditor(page);
			expect(await fireBeforeUnload(page)).toBe(false); // 乾淨
			// 直接改內容、不經 markEditorEdited：handler 即時重算仍須攔（不依賴 UI 旗標）
			await page.evaluate(() => (window as any).__t.evalIn("_editorChunks[0].text = '改過的文字'"));
			expect(await fireBeforeUnload(page)).toBe(true);
			await page.evaluate(() => (document.getElementById('editorApplyBtn') as HTMLButtonElement).click());
			// M1a MF-6：已套用但草稿保存未完成（revision 落後）仍攔；保存完成後不攔
			expect(await fireBeforeUnload(page)).toBe(true);
			await expect(page.locator('#draftSaveStatus')).toContainText('草稿已保存', { timeout: 5000 });
			expect(await fireBeforeUnload(page)).toBe(false);
		} finally { await ctx.close(); }
	});

	test('N1-02 dirty 重整跳原生確認；回收不在 beforeunload（殭屍頁回歸）', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			await setupEditor(page);
			// 真實輸入（beforeunload 原生確認需要使用者互動才會跳）
			await page.locator('.editor-text').first().fill('未套用文字', { timeout: 5000 });
			// 合成 beforeunload 後下載 blob 仍可讀：回收已搬 pagehide，選「留下」不會變殭屍頁
			// （headless dismiss 後 context 無法關閉，留下路徑以此＋N1-03 persisted 驗證，真機列未驗證）
			expect(await fireBeforeUnload(page)).toBe(true);
			const before = await page.evaluate(async () => fetch((document.getElementById('dlBtn') as HTMLAnchorElement).href).then((r) => r.text()));
			expect(before).toContain('OLD-SRT');
			let dialogType = '';
			page.once('dialog', async (d) => { dialogType = d.type(); await d.accept(); }); // 離開重整
			await page.reload();
			expect(dialogType).toBe('beforeunload');
			await page.waitForFunction(() => !!(window as any).__t);
			expect(await fireBeforeUnload(page)).toBe(false); // 重載後未綁定不攔
		} finally { await ctx.close(); }
	});

	test('N1-03 pagehide persisted 不回收、非 persisted 才回收', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			await setupEditor(page);
			const r = await page.evaluate(async () => {
				const dl = document.getElementById('dlBtn') as HTMLAnchorElement;
				const fire = (persisted: boolean) => {
					const e = new Event('pagehide') as any;
					Object.defineProperty(e, 'persisted', { value: persisted });
					window.dispatchEvent(e);
				};
				fire(true); // bfcache 可能返回：不可回收
				const afterPersisted = await fetch(dl.href).then((x) => x.text()).catch(() => 'REVOKED');
				fire(false); // 真正卸載：回收
				const afterHide = await fetch(dl.href).then((x) => x.text()).catch(() => 'REVOKED');
				return { afterPersisted, afterHide };
			});
			expect(r.afterPersisted).toBe('OLD-SRT');
			expect(r.afterHide).toBe('REVOKED');
		} finally { await ctx.close(); }
	});
});

// ── G3 pooled 腳本（離線 Node，不進產品 bundle）──
const SCRIPT = path.join(__dirname, '..', 'scripts', 'pooled-report.mjs');

function qualifiedLog(over: any = {}) {
	const file = {
		file: { name: 'lesson.mp4' }, status: 'done', durationSec: 3300,
		settings: { model: 'Xenova/whisper-base', backend: 'wasm', dtype: 'fp32', settingsHash: 'aaaa1111', dictHash: 'bbbb2222', dictCustomEntries: 2 },
		audio: { decode: { channelRms: [0.1, 0.1] }, normalize: { rmsBefore: 0.1, rmsAfter: 0.11 } },
		vad: { speechRatio: 0.99 },
		recognition: { stats: { segments: 700, cps: { tooFastByThreshold: { '12': 20 } } },
			review: { total: 20, byKind: { suspect: 14, seam: 5, loop: 1 }, byCode: { speed: 14 },
				regions: { total: 17, byKind: { suspect: 12, seam: 4, loop: 1 }, mixed: 0 } },
			gapFillAttempts: 12, gapFillFailures: 6, gapFillEmpty: 2, seamMarks: 5, skippedCount: 0,
			chunkFailures: 0, workerReloads: 0, promptLeak: { segments: 0 } },
		postAudit: { changedPlacesByStep: { medicalExact: 0, fuzzy: 40 },
			steps: [{ step: 'fuzzy', changedPlaces: 40, placeExamples: [], placesByOrigin: { custom: 6, builtin: 34 } }],
			shadowExact: { places: 6, segments: 6, examples: [{ raw: '誤', zh: '正' }], placesByOrigin: { custom: 1, builtin: 5 } },
			shadowExactSkippedReason: null },
		performance: { elapsedSec: 870, realtimeFactor: 0.26, backendAtStart: 'wasm' },
		editorAtExport: { boundToEditor: true, dirty: false, changedSegments: 30,
			review: { total: 20, reviewed: 20, reviewedAndChanged: 16, reviewedUnchanged: 4, unreviewedChanged: 0,
				precisionProxy: 0.8, precisionProxyBasis: 'legacy_all_changed', precisionProxyManual: 0.8,
				reviewedAndChangedManual: 16, reviewedUnchangedManual: 4, unreviewedChangedManual: 2,
				byKind: { suspect: { total: 14, reviewed: 14, reviewedAndChanged: 12, reviewedUnchanged: 2, precisionProxy: 12 / 14 },
					seam: { total: 5, reviewed: 5, reviewedAndChanged: 3, reviewedUnchanged: 2, precisionProxy: 0.6 },
					loop: { total: 1, reviewed: 1, reviewedAndChanged: 1, reviewedUnchanged: 0, precisionProxy: 1 } },
				byCode: { speed: { total: 14, reviewed: 14, reviewedAndChanged: 12, reviewedUnchanged: 2, precisionProxy: 12 / 14 } },
				regions: { total: 17, byKind: { suspect: 12, seam: 4, loop: 1 }, reviewedAll: 17, reviewedAndChanged: 14, precisionProxy: 14 / 17 },
				coverageRate: 0.6, manualChangedInMarks: 18 },
			manualChangedSegments: 30, pureManualChangedSegments: 28,
			tooFastBaseline12: 20, tooFastManualChanged: 10, tooFastManualChangedRate: 0.5,
			activeEditSecEstimate: 1800,
			dictAdds: { events: 3, merged: 0, conflicts: 0, appliedPlaces: 5, saveFailures: 0, examples: [] },
			ops: { split: 1, textEditEvents: 30 }, autoMergeRuns: [{ tooFastBefore: 20, tooFastAfter: 8 }] },
		simulations: { autoExtend: { basis: 'baseline', minGapSec: 0.12,
			cps12: { candidates: 20, fixable: 12, partial: 3, colliding: 5, remainingTooFast: 8 } } },
	};
	return {
		schemaVersion: 1, exportStage: 'after_editing', exportedAt: '2026-12-08T01:00:00.000Z',
		privacy: { includeFullSnapshot: true }, exportState: { completionDeclared: true },
		files: [file], totals: { files: 1 }, ...over,
	};
}

function writeLog(dir: string, name: string, data: any) {
	const p = path.join(dir, name);
	fs.writeFileSync(p, `檔頭\n\n=== WHISPER-LOG-DATA v1 BEGIN ===\n${JSON.stringify(data)}\n=== WHISPER-LOG-DATA v1 END ===\n`);
	return p;
}

test.describe('量測丙 G3 pooled 腳本', () => {
	test('G3-01 不合格列原因不進分母、損壞檔跳過、燈號未達累積、缺欄不填 0', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pooled-'));
		try {
			const rec = qualifiedLog({ exportStage: 'recognition_done', exportState: { completionDeclared: false } });
			rec.files[0].editorAtExport.review.reviewed = 0;
			const unreviewed = qualifiedLog();
			unreviewed.files[0].editorAtExport.review.reviewed = 0;
			delete unreviewed.files[0].editorAtExport.manualChangedSegments; // 舊 log 缺欄
			const broken = path.join(dir, 'broken.txt');
			fs.writeFileSync(broken, '沒有標記的 log');
			const out = execFileSync('node', [SCRIPT,
				writeLog(dir, 'rec.txt', rec), writeLog(dir, 'unreviewed.txt', unreviewed), broken],
				{ encoding: 'utf8' });
			expect(out).toContain('不合格');
			expect(out).toContain('exportStage=recognition_done');
			expect(out).toContain('打勾率 0% < 80%');
			expect(out).toContain('broken.txt');
			expect(out).toContain('跳過');
			expect(out).toContain('合格堂數：0');
			expect(out).toContain('未達累積');
			expect(out).not.toContain('已觸發建議立項');
			expect(out).toContain('—'); // 缺欄顯示 —，不填 0
		} finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});

	test('G3-02 合成合格 log：pooled 數學＋人工項待人工＋燈號', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pooled-'));
		try {
			const a = writeLog(dir, 'l1.txt', qualifiedLog());
			const b = writeLog(dir, 'l2.txt', qualifiedLog({ exportedAt: '2026-12-09T01:00:00.000Z' }));
			const c = writeLog(dir, 'l3.txt', qualifiedLog({ exportedAt: '2026-12-10T01:00:00.000Z' }));
			const out = execFileSync('node', [SCRIPT, a, b, c], { encoding: 'utf8' });
			expect(out).toContain('合格堂數：3');
			expect(out).toContain('pooled 標記：60');
			expect(out).toContain('80.0%'); // 精確率 manual 48/60
			expect(out).toContain('待人工'); // 聽錯型／範例抽查不自動冒充
			expect(out).toContain('auto-extend');
			// 精確 shadow 連 2 堂 ≥5 但抽查未做 → 不可宣稱已觸發，須待人工抽查
			expect(out).toMatch(/精確替換預設開[\s\S]*?待人工/);
		} finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});

	test('G3-03 M1a draft_restored 堂排除 activeEditSec 並標示，其餘照常合格', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pooled-'));
		try {
			const normal = qualifiedLog();
			const restored = qualifiedLog({ exportedAt: '2026-12-11T01:00:00.000Z' });
			restored.files[0].editorAtExport.activeEditSecEstimate = 99999;
			restored.files[0].editorAtExport.draft = { restored: true, restoreCount: 1, saveCount: 5, saveFailures: 0, lastSavedAt: '2026-12-11T00:00:00.000Z', restoredFromSavedAt: '2026-12-10T00:00:00.000Z', activeEditBasis: 'draft_restored', forcedFileMismatch: false };
			const out = execFileSync('node', [SCRIPT, writeLog(dir, 'n.txt', normal), writeLog(dir, 'r.txt', restored)], { encoding: 'utf8' });
			expect(out).toContain('合格堂數：2');
			expect(out).toContain('草稿還原，排除');
			expect(out).toContain('1800 秒/堂（n=1）');
			expect(out).not.toContain('99999');
		} finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});
});
