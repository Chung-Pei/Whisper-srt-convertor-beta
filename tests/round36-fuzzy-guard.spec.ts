// tests/round36-fuzzy-guard.spec.ts — 模糊守衛（2026-12-07 基線誤傷修復）
//   G-01 保護詞：顯微鏡（電子/光學/同段兩處）不被「胃鏡」別稱咬成顯內視鏡
//   G-02 合法命中不誤殺：做微鏡→內視鏡（鎖門檻≤0.85 與短別稱未排除）、維生物→微生物
//   G-03 audit term：微鏡命中 term=胃鏡、zh=內視鏡；log placeExamples 含 term、精確步 term=null
// 注意：顯微鏡句不可放進 fixtures/benign-zh.txt（round12 TR-11 新舊逐字比對會紅）。
import { test, expect, type Browser } from '@playwright/test';
import { exposeInternals, BASE_URL } from './harness';

const HOOKS = ['applyFuzzyMedicalDict', 'applyPostProcessing'];

async function open(browser: Browser) {
	const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
	const page = await ctx.newPage();
	await exposeInternals(page, HOOKS);
	await page.goto(BASE_URL);
	await page.waitForFunction(() => !!(window as any).__t);
	return { ctx, page };
}

const DICT = [
	{ raw: '內視鏡|胃鏡|腸鏡', zh: '內視鏡', en: 'Endoscopy' },
	{ raw: '維生物|維收物', zh: '微生物', en: 'Microorganism' },
];

test.describe('模糊守衛', () => {
	test('G-01 顯微鏡保護：不被胃鏡別稱誤配', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async (dict) => {
				const T = (window as any).__t;
				const texts = [
					'我們用顯微鏡觀察細胞',
					'電子顯微鏡的解析度更高',
					'光學顯微鏡與電子顯微鏡不同',
					'顯微鏡下看到微生物，換一台顯微鏡再看',
				];
				const subs = texts.map((text, i) => ({ index: i + 1, start: i * 3, end: i * 3 + 3, text }));
				const audit: any[] = [];
				const out = await T.applyFuzzyMedicalDict(subs, dict, 0.75, undefined, audit);
				return { out: out.map((x: any) => x.text), audit };
			}, DICT);
			expect(r.out[0]).toBe('我們用顯微鏡觀察細胞');
			expect(r.out[1]).toBe('電子顯微鏡的解析度更高');
			expect(r.out[2]).toBe('光學顯微鏡與電子顯微鏡不同');
			expect(r.out[3]).toBe('顯微鏡下看到微生物，換一台顯微鏡再看');
			expect(r.audit.filter((a: any) => a.zh === '內視鏡')).toHaveLength(0);
			expect(r.out.join('')).not.toContain('顯內視鏡');
		} finally { await ctx.close(); }
	});

	test('G-02 合法命中不誤殺', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async (dict) => {
				const T = (window as any).__t;
				const texts = [
					'病人做微鏡檢查',
					'維生物會造成疾病',
				];
				const subs = texts.map((text, i) => ({ index: i + 1, start: i * 3, end: i * 3 + 3, text }));
				const audit: any[] = [];
				const out = await T.applyFuzzyMedicalDict(subs, dict, 0.75, undefined, audit);
				return { out: out.map((x: any) => x.text), audit };
			}, DICT);
			expect(r.out[0]).toContain('內視鏡 (Endoscopy)');
			expect(r.out[1]).toContain('微生物 (Microorganism)');
		} finally { await ctx.close(); }
	});

	test('G-03 audit 記 term：log 看得出候選詞真兇', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async (dict) => {
				const T = (window as any).__t;
				const audit: any[] = [];
				await T.applyFuzzyMedicalDict([{ index: 1, start: 0, end: 3, text: '病人做微鏡檢查' }], dict, 0.75, undefined, audit);
				// 後處理串接：精確（胃鏡→內視鏡）＋模糊（微鏡→內視鏡），稽核進 placeExamples
				T.evalIn("medicalDict.length = 0; medicalDict.push({ raw: '內視鏡|胃鏡|腸鏡', zh: '內視鏡', en: 'Endoscopy' })");
				const cfg = { merge: false, split: false, overlap: false, minDur: false, period: false, casing: false,
					opencc: false, medical: true, exactCorrection: false, fuzzy: true, fuzzyThreshold: 0.75, hallucination: false };
				const out = await T.applyPostProcessing([
					{ timestamp: [0, 3], text: '病人做胃鏡檢查' },
					{ timestamp: [3, 6], text: '病人做微鏡檢查' },
					{ timestamp: [6, 9], text: '用顯微鏡觀察' },
				], { cfg });
				const postAudit = JSON.parse(JSON.stringify(T.evalIn('_lastPostAudit')));
				return { audit, outText: out.map((c: any) => c.text), postAudit };
			}, DICT);
			expect(r.audit).toHaveLength(1);
			expect(r.audit[0]).toMatchObject({ raw: '微鏡', zh: '內視鏡', term: '胃鏡' });
			expect(r.audit[0].similarity).toBeCloseTo(0.85, 5);
			expect(r.outText[0]).toContain('內視鏡 (Endoscopy)');
			expect(r.outText[1]).toContain('內視鏡 (Endoscopy)');
			expect(r.outText[2].trim()).toBe('用顯微鏡觀察');
			const exact = r.postAudit.steps.find((s: any) => s.step === 'medicalExact');
			const fuzzy = r.postAudit.steps.find((s: any) => s.step === 'fuzzy');
			expect(exact.placeExamples[0].term).toBeNull();
			expect(fuzzy.placeExamples[0]).toMatchObject({ raw: '微鏡', zh: '內視鏡', term: '胃鏡' });
		} finally { await ctx.close(); }
	});

	test('G-04 D7 多處放寬：同段同詞全改', async ({ browser }) => {
		const { ctx, page } = await open(browser);
		try {
			const r = await page.evaluate(async (dict) => {
				const T = (window as any).__t;
				const texts = [
					'維生物很多，維生物會繁殖',
					'維生物維生物',
					'顯微鏡與顯微鏡，維生物與維生物',
				];
				const subs = texts.map((text, i) => ({ index: i + 1, start: i * 3, end: i * 3 + 3, text }));
				const audit: any[] = [];
				const withAudit = await T.applyFuzzyMedicalDict(subs, dict, 0.75, undefined, audit);
				const noAudit = await T.applyFuzzyMedicalDict(subs, dict, 0.75);
				return { out: withAudit.map((x: any) => x.text), noOut: noAudit.map((x: any) => x.text), audit };
			}, DICT);
			expect(r.out).toEqual(r.noOut);
			expect(r.out[0]).toBe('微生物 (Microorganism)很多，微生物 (Microorganism)會繁殖');
			expect(r.out[1]).toBe('微生物 (Microorganism)微生物 (Microorganism)');
			expect(r.out[2]).toBe('顯微鏡與顯微鏡，微生物 (Microorganism)與微生物 (Microorganism)');
			expect(r.out.join('')).not.toContain('\x00');
			expect(r.audit.filter((a: any) => a.zh === '微生物')).toHaveLength(6);
			expect(r.audit.filter((a: any) => a.zh === '內視鏡')).toHaveLength(0);
		} finally { await ctx.close(); }
	});
});
