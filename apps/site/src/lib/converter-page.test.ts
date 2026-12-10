/**
 * 换算器页的硬约束（文件层）。
 *
 * 数据层的正确性由同目录的 `converter.data.test.ts`... 实际上就在 `converter.test.ts`
 * 里测——本文件只钉「页面接线」层面的约束：字典对齐、页面成对、sitemap、首页入口。
 * 这些靠人记不住，写错立刻红（M6-c 关于页的教训：验收脚本只查成对不查存在）。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zh from '../i18n/zh.json';
import en from '../i18n/en.json';

const ROOT = join(process.cwd(), 'src');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

const CONVERTER_KEYS = [
  'nav.converter',
  'converter.h1',
  'converter.subtitle',
  'converter.desc',
  'converter.fromLabel',
  'converter.timeLabel',
  'converter.toLabel',
  'converter.addCity',
  'converter.remove',
  'converter.copy',
  'converter.copied',
  'converter.selectCity',
  'converter.resultTitle',
  'converter.gapNote',
  'converter.ambiguousNote',
  'converter.dstTag',
  'converter.shareHint',
] as const;

describe('时区换算器页的接线约束', () => {
  it('中英字典 converter.* 键完全对齐且无空串', () => {
    const zhKeys = Object.keys(zh).filter((k) => k === 'nav.converter' || k.startsWith('converter.')).sort();
    const enKeys = Object.keys(en).filter((k) => k === 'nav.converter' || k.startsWith('converter.')).sort();
    expect(zhKeys).toEqual(enKeys);
    for (const key of CONVERTER_KEYS) {
      expect(zh, `zh 缺 ${key}`).toHaveProperty(key);
      expect(en, `en 缺 ${key}`).toHaveProperty(key);
      expect(zh[key as keyof typeof zh].trim(), `zh ${key} 空`).not.toBe('');
      expect(en[key as keyof typeof en].trim(), `en ${key} 空`).not.toBe('');
    }
  });

  it('两语页面文件成对存在，lang 与路径一致，语言切换指向对方', () => {
    const z = read('pages/converter.astro');
    const e = read('pages/en/converter.astro');
    expect(z).toMatch(/const lang = 'zh' as const/);
    expect(e).toMatch(/const lang = 'en' as const/);
    expect(z).toContain("altPath('en', Astro.url.pathname)");
    expect(e).toContain("altPath('zh', Astro.url.pathname)");
  });

  it('两语页面都渲染 ConverterApp 且用 appGraph（不挂不可见的 FAQ）', () => {
    for (const f of ['pages/converter.astro', 'pages/en/converter.astro']) {
      const src = read(f);
      expect(src).toContain('ConverterApp');
      expect(src).toContain('appGraph');
      expect(src).not.toContain('toolGraph');
    }
  });

  it('sitemap 收录换算器这一对 URL', () => {
    expect(read('pages/sitemap.xml.ts')).toContain("pair('/converter/', '/en/converter/'");
  });

  it('首页 footer 有换算器入口（新工具页不能是孤岛）', () => {
    const home = read('components/ClockApp.astro');
    expect(home).toMatch(/\/converter/);
    expect(home).toContain("t(lang, 'nav.converter')");
  });

  it('输入框字号 ≥16px（防 iOS Safari 聚焦缩放，同 S6 #14）', () => {
    const css = read('components/ConverterApp.astro');
    const m = /\.conv-select, \.conv-input \{[^}]*font-size:\s*1rem/.exec(css);
    expect(m, '换算器输入控件字号必须 ≥16px').not.toBeNull();
  });
});
