/** 时区冷知识页的接线约束（文件层）。 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zh from '../i18n/zh.json';
import en from '../i18n/en.json';

const ROOT = join(process.cwd(), 'src');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

describe('时区冷知识页', () => {
  it('中英字典 facts.* + nav.facts 键对齐、12 条事实齐全、无空串', () => {
    const zk = Object.keys(zh).filter((k) => k === 'nav.facts' || k.startsWith('facts.')).sort();
    const ek = Object.keys(en).filter((k) => k === 'nav.facts' || k.startsWith('facts.')).sort();
    expect(zk).toEqual(ek);
    for (let i = 1; i <= 12; i++) {
      for (const suffix of ['t', 'b']) {
        const key = `facts.c${i}${suffix}` as keyof typeof zh;
        expect(zh[key].trim(), `zh ${key} 空`).not.toBe('');
        expect(en[key as keyof typeof en].trim(), `en ${key} 空`).not.toBe('');
      }
    }
    for (const key of ['nav.facts', 'facts.h1', 'facts.kicker', 'facts.lead', 'facts.desc', 'facts.crumb'] as const) {
      expect(zh[key].trim()).not.toBe('');
      expect(en[key].trim()).not.toBe('');
    }
  });

  it('英文页文件本身不含中文正文（内容全走字典）', () => {
    const src = read('pages/en/facts.astro');
    expect(src).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('两语页面成对存在，lang 与路径一致', () => {
    const z = read('pages/facts.astro');
    const e = read('pages/en/facts.astro');
    expect(z).toMatch(/const lang = 'zh' as const/);
    expect(e).toMatch(/const lang = 'en' as const/);
    expect(z).toContain('FactsPage');
    expect(e).toContain('FactsPage');
  });

  it('sitemap 收录 facts 这一对，首页 footer 有入口', () => {
    expect(read('pages/sitemap.xml.ts')).toContain("pair('/facts/', '/en/facts/'");
    const home = read('components/ClockApp.astro');
    expect(home).toMatch(/\/facts/);
    expect(home).toContain("t(lang, 'nav.facts')");
  });
});
