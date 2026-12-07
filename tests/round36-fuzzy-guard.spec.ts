// tests/round36-fuzzy-guard.spec.ts — 模糊守衛（2026-12-07 基線誤傷修復）
//   G-01 保護詞：顯微鏡（電子/光學/同段兩處）不被「胃鏡」別稱咬成顯內視鏡
//   G-02 合法命中不誤殺：做微鏡→內視鏡（鎖門檻≤0.85 與短別稱未排除）、維生物→微生物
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
});
