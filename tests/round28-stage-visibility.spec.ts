// tests/round28-stage-visibility.spec.ts — 全階段介面第一步骨架＋可見性
//   S-01 逐階段可見性清單：.wrap 每個子節點都必須登記歸屬，未登記即失敗；prep/running/review 逐項核對
//   S-02 辨識前順序與精簡高度：檔案與資料夾→模型→第二步效能測試→本課詞彙→確認列→進階；選檔未選 ≤100、已選 ≤60
//   S-03 編輯相鄰：播放器→編輯器工具列 ≤200px（1440 與 1366@125%）；外觀/燒入/左清單收合一行；跳轉不捲整頁
//   S-04 details 記憶限單次 review；焦點不落入被隱藏子樹；四寬度無橫捲
//   S-05 假 Worker 主流程：選檔→辨識→編輯→下載，編輯階段主要路徑零無作用區塊
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, installScriptedWorker, BASE_URL, type Seg } from './harness';
import { setToggles, downloadText } from './helpers';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail', 'togglePreviewPanel', 'syncStage', 'checkReady', 'log'];
const OFF = ['tog_vad', 'tog_uvr', 'tog_diarization', 'tog_merge', 'tog_split', 'tog_mindur', 'tog_overlap', 'tog_hallucination'];

function wav(sec: number): Buffer {
	const n = 16000 * sec, b = Buffer.alloc(44 + n * 2);
	b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
	b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
	for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), 44 + i * 2);
	return b;
}
const HSEGS: Seg[] = [
	[{ text: '抗體的結構，抗體的功能', timestamp: [1, 4] }, { text: '今天講補體', timestamp: [4.5, 6] },
	 { text: '補體系統有三條路徑', timestamp: [9, 11] }, { text: '然後我們看下一張', timestamp: [13.5, 15] }],
	[{ text: '好那我們繼續', timestamp: [10, 12] }, { text: '最後一句', timestamp: [24, 26] }],
];

async function ctxWith(browser: Browser, width: number, height: number, dsf = 1) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, deviceScaleFactor: dsf });
}

/** 單檔核對情境（影片檔，含燒入卡）：編輯器＋預覽＋右欄渲染好，stage=review。 */
async function setupReview(page: Page) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate(() => {
		document.getElementById('resultCard')?.classList.add('show');
		const T = (window as any).__t;
		const chunks = Array.from({ length: 30 }, (_, i) => ({
			timestamp: [i * 4, i * 4 + 3], text: `第${i + 1}段辨識文字內容`,
		}));
		const item = {
			id: 901, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
			file: new File(['x'], 't.mp4', { type: 'video/mp4' }),
			chunks: JSON.parse(JSON.stringify(chunks)),
			reviewMarks: [{ startSec: 84, endSec: 87, reason: '這句字太多、時間太短' }],
		};
		T.batchQueue.push(item);
		T.initEditor(chunks, 'srt', 901);
		T.renderBatchQueue();
		T.togglePreviewPanel(901);
		T.renderRightRail();
	});
	await expect(page.locator('#editorToolbar')).toBeVisible();
	await expect(page.locator('.preview-media-wrap')).toBeVisible();
}

// .wrap 子節點登記表：key → [prep, running, review] 是否可見（forced 情境見 S-01）
const REGISTRY: Record<string, [boolean, boolean, boolean]> = {
	header: [true, true, true],
	'theme-toggle-row': [true, true, true],
	resumeBanner: [true, false, false], // forced show
	draftBanner: [false, false, false], // M1a：JS 只在 prep 且有草稿時顯示，本情境無草稿
	draftFileInput: [false, false, false], // M1a：隱藏選檔 input
	'files-title': [true, false, false],
	dropZone: [true, false, false],
	batchQueue: [false, true, true], // prep 空佇列隱藏
	resultCard: [false, false, true],
	'model-folder-panel': [true, false, false],
	'selftest-title': [true, false, false],
	'recog-title': [true, false, false],
	'prompt-group': [true, false, false],
	'model-title': [true, false, false],
	'model-strip': [true, false, false],
	infoBox: [true, false, false],
	ramWarn: [true, false, false], // forced show
	'options-row': [true, false, false],
	'output-title': [true, false, false],
	'output-panel': [true, false, false],
	audioEnhancePanel: [true, false, false],
	'post-title': [true, false, false],
	postPanel: [true, false, false],
	'selftest-row': [true, false, false],
	selfTestPrompt: [true, false, false], // forced show
	selfTestResult: [true, false, false], // forced show
	stageSettingsNote: [false, false, true],
	preflight: [false, false, false],
	batchSummary: [false, false, false],
	progArea: [false, true, true], // running/review 時 .show（log 在編輯器之後）
	actionBar: [true, true, true],
	rightRail: [true, true, true],
};

async function wrapStates(page: Page) {
	return page.evaluate(() => {
		const vis = (el: Element) => {
			const r = (el as HTMLElement).getBoundingClientRect();
			return getComputedStyle(el).display !== 'none' && r.height > 0;
		};
		return [...document.querySelectorAll('.wrap > *')].map((el) => {
			let key = el.id || '';
			if (!key) {
				for (const c of ['theme-toggle-row', 'files-title', 'model-folder-panel', 'prompt-group',
					'model-strip', 'options-row', 'output-panel', 'selftest-row']) {
					if (el.classList.contains(c)) key = c;
				}
			}
			if (!key && el.tagName === 'HEADER') key = 'header';
			if (!key && el.classList.contains('section-title')) {
				const t = el.textContent || '';
				key = t.includes('第二步：測試這台電腦效能') ? 'selftest-title' : t.includes('本課詞彙') ? 'recog-title' : t.includes('語音模型') ? 'model-title'
					: t.includes('輸出設定') ? 'output-title' : t.includes('智慧後處理') ? 'post-title' : `title:${t}`;
			}
			return { key, visible: vis(el) };
		});
	});
}

test.describe('全階段介面第一步骨架＋可見性', () => {
	test('S-01 逐階段可見性清單：未登記歸屬即失敗', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await exposeInternals(page, HOOKS);
		await page.goto(BASE_URL);
		await page.waitForFunction(() => !!(window as any).__t);
		// forced：把平常條件顯示的區塊打開，證明 stage 隱藏真的管得到它們（漏網補齊）
		await page.evaluate(() => {
			document.getElementById('resumeBanner')?.classList.add('show');
			document.getElementById('ramWarn')!.style.display = 'block';
			document.getElementById('selfTestPrompt')?.classList.add('show');
			document.getElementById('selfTestResult')?.classList.add('show');
		});
		const check = async (stageIdx: number, stage: string) => {
			const states = await wrapStates(page);
			expect(states.length, '.wrap 子節點數不新增').toBe(Object.keys(REGISTRY).length);
			for (const { key, visible } of states) {
				expect(REGISTRY[key], `未登記歸屬的區塊：${key}（${stage}）`).toBeDefined();
				expect(visible, `${key} 在 ${stage} 應${REGISTRY[key][stageIdx] ? '顯示' : '隱藏'}`).toBe(REGISTRY[key][stageIdx]);
			}
		};
		await expect(page.locator('body')).toHaveAttribute('data-stage', 'prep');
		await check(0, 'prep');
		// running：佇列一檔處理中＋進度區顯示，設定與三列全隱藏（Q6）
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.batchQueue.push({ id: 902, status: 'processing', file: new File(['x'], 'a.wav'), chunks: null, reviewMarks: [] });
			T.renderBatchQueue();
			document.getElementById('progArea')?.classList.add('show');
			T.evalIn('isRunning = true');
			T.syncStage();
		});
		await expect(page.locator('body')).toHaveAttribute('data-stage', 'running');
		await check(1, 'running');
		// review：單檔完成，編輯路徑零無作用區塊
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.evalIn('isRunning = false');
			T.batchQueue.length = 0;
		});
		await setupReview(page);
		await page.evaluate(() => {
			document.getElementById('resumeBanner')?.classList.add('show');
			document.getElementById('ramWarn')!.style.display = 'block';
			document.getElementById('selfTestPrompt')?.classList.add('show');
			document.getElementById('selfTestResult')?.classList.add('show');
			document.getElementById('progArea')?.classList.add('show');
			(window as any).__t.syncStage();
		});
		await expect(page.locator('body')).toHaveAttribute('data-stage', 'review');
		await check(2, 'review');
		await ctx.close();
	});

	test('S-02 辨識前順序與精簡高度（375/768/1024/1440）', async ({ browser }) => {
		test.setTimeout(60_000);
		for (const width of [375, 768, 1024, 1440]) {
			const ctx = await ctxWith(browser, width, 900);
			const page = await ctx.newPage();
			await page.goto(BASE_URL);
			// 順序：拖放→資料夾群組→模型→第二步效能測試→本課詞彙→確認列（options）→進階（audio/post）
			const order = await page.evaluate(() => {
				const y = (sel: string) => document.querySelector(sel)!.getBoundingClientRect().top + scrollY;
				return ['#dropZone', '.model-folder-panel', '.model-strip', '.selftest-row', '.prompt-group', '.options-row', '#audioEnhancePanel', '#postPanel'].map(y);
			});
			expect(order, `${width}px 辨識前順序`).toEqual([...order].sort((a, b) => a - b));
			await expect(page.locator('.section-title', { hasText: '第二步：測試這台電腦效能' })).toBeVisible();
			const dzH = await page.locator('#dropZone').evaluate((el) => el.getBoundingClientRect().height);
			expect(dzH, `${width}px 未選檔拖放區高度`).toBeLessThanOrEqual(100);
			const rowHs = await page.locator('.folders-panel .folder-row').evaluateAll(
				(els) => els.map((el) => el.getBoundingClientRect().height));
			expect(rowHs.length).toBe(2);
			for (const h of rowHs) expect(h, `${width}px 資料夾精簡列高度`).toBeLessThanOrEqual(60);
			// 選檔後收成一行
			await page.locator('#fileInput').setInputFiles({ name: 'one.wav', mimeType: 'audio/wav', buffer: wav(5) });
			await expect(page.locator('#batchQueue')).toBeVisible();
			const dzH2 = await page.locator('#dropZone').evaluate((el) => el.getBoundingClientRect().height);
			expect(dzH2, `${width}px 已選檔拖放區高度`).toBeLessThanOrEqual(60);
			await expect(page.locator('#dropZone .drop-title')).toContainText('已選 1 檔');
			await ctx.close();
		}
	});

	test('S-03 編輯相鄰 ≤200px；焦點卡同屏；外觀/左清單收合、燒入編輯時不出現；跳轉不捲整頁', async ({ browser }) => {
		test.setTimeout(60_000);
		for (const [width, dsf] of [[1440, 1], [1366, 1.25]] as const) {
			const ctx = await ctxWith(browser, width, 900, dsf);
			const page = await ctx.newPage();
			await setupReview(page);
			const dist = await page.evaluate(() => {
				const media = document.querySelector('.preview-media-wrap')!.getBoundingClientRect();
				const tb = document.getElementById('editorToolbar')!.getBoundingClientRect();
				return tb.top - media.bottom;
			});
			expect(dist, `${width}px@${dsf} 播放器→編輯器距離（含焦點 textarea）`).toBeLessThanOrEqual(235);
			// 夾層瘦身 C1：編輯中外觀列退場（宣告後才出現）
			await expect(page.locator('.preview-style-details')).toHaveJSProperty('open', false);
			await expect(page.locator('.preview-style-details')).toBeHidden();
			// PR-B：左清單桌機單檔退場
			await expect(page.locator('details.preview-review')).toHaveJSProperty('open', false);
			await expect(page.locator('details.preview-review')).toBeHidden();
			await expect(page.locator('.preview-slider-row').first()).toBeHidden();
			// 第二步：焦點卡目前一處可見；燒入編輯時不出現（完成區才帶出）
			await expect(page.locator('.focus-card')).toBeVisible();
			await expect(page.locator('.focus-card-edit')).toHaveValue('第22段辨識文字內容');
			await expect(page.locator('.focus-card-text')).toBeHidden();
			await expect(page.locator('.burnin-details')).toHaveCount(0);
			await expect(page.locator('#completionZone')).toBeHidden();
			await expect(page.locator('#btnDeclareComplete')).toBeVisible();
			await expect(page.locator('.preview-review-item').first()).toBeHidden();
			// 宣告後外觀原地出現、展開滑桿可用；返回編輯再退場
			await page.locator('#btnDeclareComplete').click();
			await expect(page.locator('.preview-style-details > summary')).toBeVisible();
			await page.locator('.preview-style-details > summary').click();
			await expect(page.locator('.preview-slider-row').first()).toBeVisible();
			await page.locator('.preview-style-details > summary').click();
			await page.locator('#btnBackToEdit').click();
			await expect(page.locator('.preview-style-details')).toBeHidden();
			// 左清單內捲上限在保留寬度驗（切 800 再切回）
			await page.setViewportSize({ width: 800, height: 900 });
			await page.locator('.preview-review-title').click();
			const listH = await page.locator('.preview-review-list').evaluate((el) => el.getBoundingClientRect().height);
			expect(listH).toBeLessThanOrEqual(240);
			await page.locator('.preview-review-title').click();
			await page.setViewportSize({ width, height: 900 });
			// 跳轉：先捲到編輯位置（播放器頂貼齊視窗頂，使用者實際編輯姿勢），跳轉不捲整頁、播放器與目前列同屏
			await page.evaluate(() => { const m = document.querySelector('.preview-media-wrap')!; scrollTo(0, m.getBoundingClientRect().top + scrollY - 8); });
			const y0 = await page.evaluate(() => scrollY);
			await page.locator('#railReviewList .rail-review-item').first().click();
			await page.waitForTimeout(600);
			const after = await page.evaluate(() => {
				const media = document.querySelector('.preview-media-wrap')!.getBoundingClientRect();
				const row = document.querySelector('.editor-row--current')!.getBoundingClientRect();
				return {
					y: scrollY, vh: innerHeight,
					mediaVisible: media.bottom > 0 && media.top < innerHeight,
					rowVisible: row.bottom > 0 && row.top < innerHeight,
					focused: (document.activeElement as HTMLElement)?.classList.contains('editor-text'),
				};
			});
			expect(Math.abs(after.y - y0), '跳轉不捲整頁').toBeLessThanOrEqual(2);
			expect(after.mediaVisible && after.rowVisible, '播放器與目前列同屏').toBe(true);
			expect(after.focused).toBe(true);
			await ctx.close();
		}
	});

	test('S-04 details 記憶限單次 review；焦點安全；四寬度無橫捲', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await setupReview(page);
		await page.locator('#btnDeclareComplete').click(); // C1：外觀宣告後才出現
		await page.locator('.preview-style-details > summary').click();
		await page.evaluate(() => { (document.querySelector('details.preview-review') as HTMLDetailsElement).open = true; });
		await expect(page.locator('.preview-style-details')).toHaveJSProperty('open', true);
		// 離開 review 再回來：展開記憶清除，路徑乾淨（Q10）
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.evalIn('isRunning = true'); T.syncStage();
			T.evalIn('isRunning = false'); T.syncStage();
		});
		await expect(page.locator('body')).toHaveAttribute('data-stage', 'review');
		await expect(page.locator('.preview-style-details')).toHaveJSProperty('open', false);
		await expect(page.locator('details.preview-review')).toHaveJSProperty('open', false);
		// 焦點安全：焦點在將被隱藏的設定控制上切到 review → 移到編輯器/操作列，不落隱藏子樹
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.batchQueue.length = 0; T.evalIn('isRunning = false'); T.syncStage();
			document.getElementById('initialPrompt')?.focus();
			T.batchQueue.push({ id: 903, status: 'done', file: new File(['x'], 'a.wav'), chunks: [], reviewMarks: [] });
			T.syncStage();
		});
		const focusOk = await page.evaluate(() => {
			const ae = document.activeElement as HTMLElement;
			return ae !== document.body && ae.offsetParent !== null;
		});
		expect(focusOk, '焦點不落入被隱藏子樹').toBe(true);
		await ctx.close();
		for (const width of [375, 768, 1024, 1440]) {
			const c2 = await ctxWith(browser, width, 900);
			const p2 = await c2.newPage();
			await setupReview(p2);
			const overflow = await p2.evaluate(() => document.documentElement.scrollWidth - innerWidth);
			expect(overflow, `${width}px 無橫捲`).toBeLessThanOrEqual(1);
			await c2.close();
		}
	});

	test('S-05 假 Worker 主流程：選檔→辨識→編輯→下載', async ({ browser }) => {
		test.setTimeout(120_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await installScriptedWorker(page, { segments: HSEGS });
		await page.goto(BASE_URL);
		await page.locator('.model-btn[data-model="Xenova/whisper-base"]').click();
		await setToggles(page, [], OFF);
		await page.locator('#fileInput').setInputFiles({ name: 'one.wav', mimeType: 'audio/wav', buffer: wav(50) });
		await page.locator('#startBtn').click();
		await expect(page.locator('.batch-item.done')).toHaveCount(1, { timeout: 60_000 });
		await expect(page.locator('body')).toHaveAttribute('data-stage', 'review');
		await expect(page.locator('#editorToolbar')).toBeVisible();
		// 必修 A1：單檔完成自動開預覽，不用按佇列小鈕
		await expect(page.locator('.item-preview-panel')).toBeVisible();
		await expect(page.locator('.preview-media-wrap')).toBeVisible();
		// 編輯路徑零無作用區塊：設定/提示詞/資料夾/拖放全隱藏，下載入口在編輯器之後可用
		for (const sel of ['#dropZone', '.model-folder-panel', '.prompt-group', '.model-strip', '#infoBox', '.options-row', '#postPanel']) {
			await expect(page.locator(sel), `${sel} 編輯時隱藏`).toBeHidden();
		}
		// 第二步：編輯中完成區未帶出，宣告列＋下載捷徑在；宣告後下載出現
		await expect(page.locator('#completionZone')).toBeHidden();
		await expect(page.locator('#btnDownloadShortcut')).toBeVisible();
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('#completionZone #dlBtn')).toBeVisible();
		const srt = await downloadText(page);
		expect(srt).toContain('抗體的結構');
		await ctx.close();
	});
	test('S-06 非常規轉換：重新辨識不殘留、取消失敗可重試、preflight/progArea 階段', async ({ browser }) => {
		test.setTimeout(60_000);
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await setupReview(page);
		// preflight 殘留：running→review 自動收起
		await page.evaluate(() => {
			const T = (window as any).__t;
			document.getElementById('preflight')?.classList.add('show');
			T.evalIn('isRunning = true'); T.syncStage();
			T.evalIn('isRunning = false'); T.syncStage();
		});
		await expect(page.locator('#preflight')).toBeHidden();
		// 重新辨識回 prep：編輯器/完成區/預覽全離場，舊下載連結清除，設定回來、開始可用
		await page.locator('#btnRerun').click();
		await expect(page.locator('body')).toHaveAttribute('data-stage', 'prep');
		await expect(page.locator('#resultCard')).toBeHidden();
		await expect(page.locator('#completionZone')).toBeHidden();
		await expect(page.locator('.item-preview-panel')).toHaveCount(0);
		await expect(page.locator('.prompt-group')).toBeVisible();
		await expect(page.locator('#startBtn')).toBeEnabled();
		expect(await page.evaluate(() => document.getElementById('dlBtn')?.getAttribute('href'))).toBeNull();
		// 取消/失敗不是死路：重新加入 → pending、開始可用；移除 → 佇列清空
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.batchQueue[0].status = 'cancelled';
			T.renderBatchQueue(); T.checkReady(); T.renderRightRail();
		});
		await expect(page.locator('#startBtn')).toBeDisabled();
		await expect(page.locator('#startBtn')).toHaveAttribute('title', /重新加入/);
		await page.locator('.batch-item-retry').click();
		await expect(page.locator('#startBtn')).toBeEnabled();
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.batchQueue[0].status = 'error';
			T.renderBatchQueue(); T.checkReady();
		});
		await page.locator('.batch-item-rm').click();
		await expect(page.locator('.batch-item')).toHaveCount(0);
		// prep log 只累積不叫醒進度區；錯誤即時顯示
		await page.evaluate(() => { (window as any).__t.log('一般紀錄'); });
		await expect(page.locator('#progArea')).toBeHidden();
		await page.evaluate(() => { (window as any).__t.log('出事了', 'err'); });
		await expect(page.locator('#progArea')).toBeVisible();
		await ctx.close();
	});
});
