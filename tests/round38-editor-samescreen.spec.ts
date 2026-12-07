// tests/round38-editor-samescreen.spec.ts — PR-B 同屏主體
// E-01 左清單桌機單檔退場/手機批次保留/resize；E-02 身分行瘦身；
// E-03 更多收納（disclosure/Esc/外點/門檻/自動合併焦點/順序）；E-04 同屏 rect 預算
// 注意：E-04 媒體高度為版面替身（固定 wrap 高），非真機像素驗證。
import { test, expect, type Browser, type Page } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['initEditor', 'batchQueue', 'renderBatchQueue', 'renderRightRail', 'togglePreviewPanel', 'syncStage', 'syncPreviewReviewVisibility', 'railJumpToMark', 'updateFocusCard', 'syncMediaZoom', '_rail'];

async function setup(page: Page, items = 1) {
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	await page.evaluate((n) => {
		document.getElementById('resultCard')?.classList.add('show');
		const T = (window as any).__t;
		const chunks = Array.from({ length: 30 }, (_, i) => ({
			timestamp: [i * 4, i * 4 + (i % 5 === 0 ? 0.5 : 3)], text: `第${i + 1}段辨識文字內容`,
		}));
		for (let k = 0; k < n; k++) {
			T.batchQueue.push({
				id: 901 + k, status: 'done', previewOpen: false, dlUrl: null, skippedCount: 0,
				file: new File(['x'], `t${k}.mp4`, { type: 'video/mp4' }),
				chunks: JSON.parse(JSON.stringify(chunks)),
				reviewMarks: [{ startSec: 40, endSec: 43, reason: '這段可能漏字' }],
			});
		}
		T.initEditor(chunks, 'srt', 901);
		T.renderBatchQueue();
		T.togglePreviewPanel(901);
		T.renderRightRail();
		T.syncStage();
	}, items);
	await expect(page.locator('#editorToolbar')).toBeVisible();
}
async function ctxWith(browser: Browser, width: number, height = 900, opts: any = {}) {
	return browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, ...opts });
}

test.describe('PR-B 同屏主體', () => {
	test('E-01 左清單：桌機單檔 hidden、手機保留、批次保留、resize 跨斷點', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1440);
		const page = await ctx.newPage();
		await setup(page);
		await expect(page.locator('details.preview-review')).toBeHidden();
		const h = await page.evaluate(() => document.querySelector('details.preview-review')!.getBoundingClientRect().height);
		expect(h).toBe(0);
		// 右欄等價功能在場
		await expect(page.locator('#railReviewList .rail-review-item').first()).toBeVisible();
		// resize 到手機：左清單回來且可展開跳轉
		await page.setViewportSize({ width: 800, height: 900 });
		await expect(page.locator('details.preview-review')).toBeVisible();
		await page.locator('.preview-review-title').click();
		await expect(page.locator('.preview-review-item').first()).toBeVisible();
		// 焦點在左清單內 resize 回桌機：焦點不落 hidden
		await page.locator('.preview-review-item').first().focus();
		await page.setViewportSize({ width: 1440, height: 900 });
		await expect(page.locator('details.preview-review')).toBeHidden();
		const focusInHidden = await page.evaluate(() =>
			!!document.querySelector('details.preview-review')!.contains(document.activeElement));
		expect(focusInHidden).toBe(false);
		await ctx.close();
		// 批次桌機保留
		const ctx2 = await ctxWith(browser, 1440);
		const page2 = await ctx2.newPage();
		await setup(page2, 2);
		await expect(page2.locator('details.preview-review').first()).toBeVisible();
		await ctx2.close();
	});

	test('E-02 身分行瘦身：無段數欄、目前段只段號＋秒數', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1440);
		const page = await ctx.newPage();
		await setup(page);
		await expect(page.locator('#editorSegCount')).toHaveCount(0);
		const info = await page.locator('#editorCurrentInfo').textContent();
		expect(info).toMatch(/^第 1／30 段・0\.5 秒$/);
		expect(info).not.toContain('含待確認');
		await ctx.close();
	});

	test('E-03 更多收納：順序、開關/Esc/外點、門檻、自動合併焦點歸還', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1440);
		const page = await ctx.newPage();
		await setup(page);
		// 加入詞典位置不動：搜尋→加入詞典→更多；自動合併在面板內
		const order = await page.evaluate(() => [...document.querySelectorAll('.editor-toolbar-ops > *')]
			.map((e: any) => e.id).filter(Boolean));
		expect(order.indexOf('editorAddDictBtn')).toBe(order.indexOf('editorSearchBtn') + 1);
		// 過短訊號在鈕面（30 段中 6 段 0.5 秒）
		await expect(page.locator('#editorMoreBtn')).toContainText('過短 6');
		await expect(page.locator('#editorMorePanel')).toBeHidden();
		await page.locator('#editorMoreBtn').click();
		await expect(page.locator('#editorMorePanel')).toBeVisible();
		await expect(page.locator('#editorMoreBtn')).toHaveAttribute('aria-expanded', 'true');
		await expect(page.locator('#editorShortThresholdSel')).toBeFocused();
		// 門檻改值不關面板、計數同步
		await page.locator('#editorShortThresholdSel').selectOption('0.8');
		await expect(page.locator('#editorMorePanel')).toBeVisible();
		await expect(page.locator('#editorAutoMergeBtn')).toContainText('（6 段）');
		// Esc 關閉歸還更多鈕
		await page.keyboard.press('Escape');
		await expect(page.locator('#editorMorePanel')).toBeHidden();
		await expect(page.locator('#editorMoreBtn')).toBeFocused();
		// 自動合併：開面板點自動合併→面板關、預覽開；取消焦點歸還更多鈕
		await page.locator('#editorMoreBtn').click();
		await page.locator('#editorAutoMergeBtn').click();
		await expect(page.locator('#editorMorePanel')).toBeHidden();
		await expect(page.locator('#editorAutoMergePanel')).toBeVisible();
		await page.locator('#editorAutoMergeCancelBtn').click();
		await expect(page.locator('#editorMoreBtn')).toBeFocused();
		// 外點關閉
		await page.locator('#editorMoreBtn').click();
		await expect(page.locator('#editorMorePanel')).toBeVisible();
		await page.locator('#editorCurrentInfo').click();
		await expect(page.locator('#editorMorePanel')).toBeHidden();
		await ctx.close();
	});

	test('E-04 同屏 rect：四視窗工具列列數預算與夾層距離', async ({ browser }) => {
		for (const [w, hgt, maxTb] of [[1551, 757, 110], [1440, 900, 110], [1280, 800, 150], [1024, 768, 150]] as const) {
			const ctx = await ctxWith(browser, w, hgt);
			const page = await ctx.newPage();
			await setup(page);
			// 媒體高度替身：360 寬 4:3 ≈270（版面預算測試，非真機像素）
			await page.evaluate(() => {
				const wrap = document.querySelector('.preview-media-wrap') as HTMLElement;
				if (wrap) { wrap.style.height = '270px'; wrap.style.maxHeight = '270px'; }
				const v = document.querySelector('.preview-media-el') as HTMLElement;
				if (v) { v.style.height = '768px'; }
				document.querySelector('.preview-media-wrap')?.scrollIntoView({ block: 'start' });
			});
			await page.waitForTimeout(150);
			const m = await page.evaluate(() => {
				const r = (sel: string) => document.querySelector(sel)?.getBoundingClientRect();
				const media = r('.preview-media-wrap')!, tb = r('#editorToolbar')!;
				const row = r('.editor-row--current')!;
				return { tbH: tb.height, gap: tb.top - media.bottom, rowBottom: row.bottom, vh: innerHeight };
			});
			expect(m.tbH, `${w} 工具列高`).toBeLessThanOrEqual(maxTb);
			expect(m.gap, `${w} 播放器→工具列夾層`).toBeLessThanOrEqual(220);
			expect(m.rowBottom, `${w} 目前列同屏`).toBeLessThanOrEqual(m.vh);
			await ctx.close();
		}
	});

	test('E-05 真機視窗 1169x562@1.35：外觀退場、封頂、跳轉同屏', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1169, 562, { deviceScaleFactor: 1.35 });
		const page = await ctx.newPage();
		await setup(page);
		await page.evaluate(() => {
			const T = (window as any).__t;
			T.batchQueue[0].reviewMarks[0].reason = '這段辨識文字可能有誤，字太多時間太短，請重聽確認後再修正這一處內容';
			T.updateFocusCard(T.batchQueue[0]);
			// 真 aspect-ratio 替身（不寫死高度，封頂 CSS 實測）
			const v = document.querySelector('.preview-media-el') as HTMLElement;
			v.style.aspectRatio = '4/3'; v.style.width = 'auto'; v.style.height = '768px';
			window.scrollTo(0, 0);
		});
		await expect(page.locator('.preview-style-details')).toBeHidden();
		await expect(page.locator('#railPreviewCell')).toBeHidden();
		const rowH = await page.evaluate(() => document.querySelector('.preview-collapse-row')!.getBoundingClientRect().height);
		expect(rowH, '收合列空列高').toBe(0);
		// 跳轉中段標記（第 11 段）
		await page.evaluate(() => (window as any).__t.railJumpToMark(901, 0));
		await page.waitForTimeout(700);
		const m = await page.evaluate(() => {
			const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
			const media = r('.preview-media-wrap'), focus = r('.focus-card'), tb = r('#editorToolbar');
			const row = r('.editor-row--current'), act = r('#actionBar');
			return { mediaH: media.height, mediaTop: media.top, focusBottom: focus.bottom, tbH: tb.height,
				tbBottom: tb.bottom, rowTop: row.top, rowBottom: row.bottom, actTop: act.top,
				textBottom: document.querySelector('.editor-row--current .editor-text')!.getBoundingClientRect().bottom,
				current: document.querySelector('.editor-row--current')?.getAttribute('data-idx'),
				hScroll: document.documentElement.scrollWidth > innerWidth + 1 };
		});
		console.log('E-05 measure', JSON.stringify(m));
		expect(m.mediaH, '媒體高 ≤32vh+2').toBeLessThanOrEqual(562 * 0.32 + 2);
		expect(m.mediaTop).toBeGreaterThanOrEqual(-2);
		expect(m.focusBottom, '焦點卡底 ≤ 操作列頂').toBeLessThanOrEqual(m.actTop);
		expect(m.tbBottom, '工具列底 ≤ 操作列頂（D6 必達）').toBeLessThanOrEqual(m.actTop);
		// 焦點 textarea 增高後目前列同屏為加分項（D6 必達＝影片＋焦點卡＋工具列，上兩條）；
		// 列頂仍須在操作列上方（看得到列首），完整列底記錄於 measure log 不硬斷言。
		expect(m.rowTop, '目前列頂 ≤ 操作列頂').toBeLessThanOrEqual(m.actTop);
		expect(m.current).toBe('10');
		expect(m.hScroll).toBe(false);
		await ctx.close();
	});

	test('E-06 宣告往返：外觀原地顯隱、右欄同步、返回自動收合、焦點安全', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1169, 562);
		const page = await ctx.newPage();
		await setup(page);
		await expect(page.locator('.preview-style-details')).toBeHidden();
		await expect(page.locator('#railPreviewCell')).toBeHidden();
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('.preview-style-details > summary')).toBeVisible();
		await expect(page.locator('#railPreviewCell')).toBeVisible();
		await page.locator('.preview-style-details > summary').click();
		await expect(page.locator('.preview-slider-row').first()).toBeVisible();
		// 焦點在滑桿時返回編輯：外觀藏、焦點不落 hidden
		await page.locator('.preview-fontsize-slider').focus();
		await page.locator('#btnBackToEdit').click();
		await expect(page.locator('.preview-style-details')).toBeHidden();
		const focusHidden = await page.evaluate(() =>
			!!document.querySelector('.preview-style-details')!.contains(document.activeElement));
		expect(focusHidden).toBe(false);
		// 再宣告：外觀收合出現（Q7）
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('.preview-style-details')).toHaveJSProperty('open', false);
		await expect(page.locator('.preview-style-details > summary')).toBeVisible();
		await ctx.close();
	});

	test('E-07 批次豁免與他檔守衛', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1440, 900);
		const page = await ctx.newPage();
		await setup(page, 2);
		// 綁定檔 901 編輯中外觀藏；他檔 902 外觀顯示（批次豁免逐檔）
		await page.evaluate(() => (window as any).__t.togglePreviewPanel(902));
		await expect(page.locator('.item-preview-panel[data-id="901"] .preview-style-details')).toBeHidden();
		await expect(page.locator('.item-preview-panel[data-id="902"] .preview-style-details > summary')).toBeVisible();
		// 純批次（編輯器未綁定）：外觀全顯示
		await page.evaluate(() => {
			const T = (window as any).__t;
			T._rail.editorActive = false;
			T.evalIn('_editorItemId = null');
			T.evalIn('syncAppearanceVisibility()');
		});
		await expect(page.locator('.item-preview-panel[data-id="901"] .preview-style-details > summary')).toBeVisible();
		await ctx.close();
		// 他檔標記不捲綁定檔編輯列
		const ctx2 = await ctxWith(browser, 1440, 900);
		const page2 = await ctx2.newPage();
		await setup(page2, 2);
		const before = await page2.evaluate(() => document.querySelector('.editor-row--current')?.getAttribute('data-idx'));
		await page2.evaluate(() => (window as any).__t.railJumpToMark(902, 0));
		await page2.waitForTimeout(300);
		const after = await page2.evaluate(() => ({
			current: document.querySelector('.editor-row--current')?.getAttribute('data-idx'),
			focusInEditor: !!document.getElementById('editorList')!.contains(document.activeElement),
		}));
		expect(after.current).toBe(before);
		expect(after.focusInEditor).toBe(false);
		await ctx2.close();
	});

	test('E-08 放大切換：封頂才出現、480/縮回、重建保留、高視窗不出現', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1169, 562);
		const page = await ctx.newPage();
		await setup(page);
		await page.evaluate(() => {
			const v = document.querySelector('.preview-media-el') as any;
			Object.defineProperty(v, 'videoWidth', { value: 1024, configurable: true });
			Object.defineProperty(v, 'videoHeight', { value: 768, configurable: true });
			v.style.aspectRatio = '4/3'; v.style.width = 'auto'; v.style.height = '768px';
			const T = (window as any).__t;
			T.syncMediaZoom(document.querySelector('.item-preview-panel'), T.batchQueue[0]);
		});
		const pill = page.locator('.preview-media-zoom');
		await expect(pill).toBeVisible();
		await expect(pill).toHaveText('放大影片');
		await pill.click();
		await expect(pill).toHaveText('縮回同屏');
		await expect(pill).toHaveAttribute('aria-pressed', 'true');
		const w1 = await page.evaluate(() => document.querySelector('.preview-media-wrap')!.getBoundingClientRect().width);
		expect(w1).toBeGreaterThan(400);
		// 面板重建後狀態保留
		await page.evaluate(() => { const T = (window as any).__t; T.togglePreviewPanel(901); T.togglePreviewPanel(901); });
		await expect(page.locator('.preview-media-zoom')).toHaveText('縮回同屏');
		await page.locator('.preview-media-zoom').click();
		await expect(page.locator('.preview-media-zoom')).toHaveText('放大影片');
		// 高視窗封頂不生效：pill 不出現（非死按鈕）
		await page.setViewportSize({ width: 1440, height: 1200 });
		await page.waitForTimeout(200);
		await expect(page.locator('.preview-media-zoom')).toBeHidden();
		await ctx.close();
	});

	test('E-09 長寬比：16:9 與直式 9:16 封頂不變形、overlay 在畫面內', async ({ browser }) => {
		for (const [ar, vw, vh] of [['16/9', 1280, 720], ['9/16', 720, 1280]] as const) {
			const ctx = await ctxWith(browser, 1169, 562);
			const page = await ctx.newPage();
			await setup(page);
			const m = await page.evaluate(([ar, vw, vh]) => {
				const v = document.querySelector('.preview-media-el') as any;
				Object.defineProperty(v, 'videoWidth', { value: vw, configurable: true });
				Object.defineProperty(v, 'videoHeight', { value: vh, configurable: true });
				v.style.aspectRatio = ar; v.style.width = 'auto'; v.style.height = vh + 'px';
				const vr = v.getBoundingClientRect();
				const ov = document.querySelector('.preview-overlay')!.getBoundingClientRect();
				return { h: vr.height, ratio: vr.width / vr.height, ovIn: ov.left >= vr.left - 1 && ov.right <= vr.right + 1 };
			}, [ar, vw, vh] as const);
			expect(m.h, `${ar} 高 ≤32vh+2`).toBeLessThanOrEqual(562 * 0.32 + 2);
			expect(Math.abs(m.ratio - vw / vh), `${ar} 不變形`).toBeLessThan(0.05);
			expect(m.ovIn).toBe(true);
			await ctx.close();
		}
	});

	test('E-10 跳轉落點：重疊段/seam/首段前/末段後、已對齊不捲、捲離對齊', async ({ browser }) => {
		const ctx = await ctxWith(browser, 1169, 562);
		const page = await ctx.newPage();
		await setup(page);
		const jump = async (mark: any) => page.evaluate((mk) => {
			const T = (window as any).__t;
			T.batchQueue[0].reviewMarks = [mk];
			T.railJumpToMark(901, 0);
			return {
				current: document.querySelector('.editor-row--current')?.getAttribute('data-idx'),
				live: document.getElementById('railLive')?.textContent || '',
				focused: (document.activeElement as HTMLElement)?.classList.contains('editor-text'),
			};
		}, mark);
		// #104/#105 型：mark start 早於重疊段開始（段10:40-43，前段9:36-39）→ 落段10
		let r = await jump({ startSec: 39.5, endSec: 43, reason: 'x' });
		expect(r.current).toBe('10');
		// seam 空隙（段10 結束43、段11 開始44）→ 維持前段10＋播報無字幕段
		r = await jump({ startSec: 43.2, endSec: 43.8, reason: '漏字', kind: 'seam' });
		expect(r.current).toBe('10');
		expect(r.live).toContain('沒有字幕段');
		// 首段之前 → 首段；末段之後 → 末段＋outOfRange 播報
		r = await jump({ startSec: -5, endSec: -1, reason: 'x' });
		expect(r.current).toBe('0');
		r = await jump({ startSec: 999, endSec: 1000, reason: 'x' });
		expect(r.current).toBe('29');
		expect(r.live).toContain('超出段落範圍');
		expect(r.focused).toBe(true);
		// 已對齊不捲；捲離後跳轉對齊媒體頂
		await page.evaluate(() => (window as any).__t.railJumpToMark(901, 0));
		await page.waitForTimeout(700);
		const y0 = await page.evaluate(() => scrollY);
		await page.evaluate(() => (window as any).__t.railJumpToMark(901, 0));
		await page.waitForTimeout(300);
		expect(Math.abs(await page.evaluate(() => scrollY) - y0), '已對齊不捲').toBeLessThanOrEqual(2);
		await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
		await page.evaluate(() => (window as any).__t.railJumpToMark(901, 0));
		await page.waitForTimeout(700);
		const top = await page.evaluate(() => document.querySelector('.preview-media-wrap')!.getBoundingClientRect().top);
		expect(Math.abs(top), '捲離後對齊媒體頂').toBeLessThanOrEqual(6);
		await ctx.close();
	});

	test('E-11 寬度帶：375 外觀隱藏省高/無橫捲/宣告往返；768/1024 封頂同屏', async ({ browser }) => {
		const ctx = await ctxWith(browser, 375, 667);
		const page = await ctx.newPage();
		await setup(page);
		await expect(page.locator('.preview-style-details')).toBeHidden();
		await expect(page.locator('.preview-media-zoom')).toBeHidden();
		const hScroll = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
		expect(hScroll).toBe(false);
		await page.locator('#btnDeclareComplete').click();
		await expect(page.locator('.preview-style-details > summary')).toBeVisible();
		await page.locator('#btnBackToEdit').click();
		await expect(page.locator('.preview-style-details')).toBeHidden();
		await ctx.close();
		for (const [w, hgt] of [[768, 1024], [1024, 768]] as const) {
			const c2 = await ctxWith(browser, w, hgt);
			const p2 = await c2.newPage();
			await setup(p2);
			await p2.evaluate(() => {
				const v = document.querySelector('.preview-media-el') as HTMLElement;
				v.style.aspectRatio = '4/3'; v.style.width = 'auto'; v.style.height = '768px';
				(window as any).__t.railJumpToMark(901, 0);
			});
			await p2.waitForTimeout(700);
			const m = await p2.evaluate(() => {
				const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
				return { mediaH: r('.preview-media-wrap').height, tbBottom: r('#editorToolbar').bottom, actTop: r('#actionBar').top };
			});
			expect(m.mediaH, `${w} 封頂`).toBeLessThanOrEqual(hgt * 0.32 + 2);
			expect(m.tbBottom, `${w} 工具列底 ≤ 操作列頂`).toBeLessThanOrEqual(m.actTop);
			await c2.close();
		}
	});

});
