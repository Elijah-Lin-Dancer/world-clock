/**
 * 关于页的约束测试（ADR 0015）。
 *
 * 关于页几乎全是静态模板，页面层的呈现由 M6/M7 审计脚本覆盖。这里测的是
 * **文件层的硬约束**——这些约束不测，下次改字典或删页面时不会立刻红：
 *
 * 1. 关于页是 M6-c 点名的四类 100% 双语核心页之一 → 两个语言的文件必须成对存在；
 * 2. 每页的语言由路由决定 → 文件里硬编码的 `lang` 必须与路径一致（写反会生成
 *    「英文路径 + 中文内容」，M6-a 只在构建产物里扫到，那时已经晚了一步）；
 * 3. 文案全部走字典 → about.* 键中英齐全，且页面里没有写死的中文/英文正文；
 * 4. sitemap 必须收录这一对页面 → 否则爬虫只能从首页 footer 一个入口发现它。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zh from '../i18n/zh.json';
import en from '../i18n/en.json';

const ROOT = join(process.cwd(), 'src');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

const ABOUT_KEYS = [
  'nav.about',
  'about.title',
  'about.description',
  'about.kicker',
  'about.h1',
  'about.lead',
  'about.why.title',
  'about.why.body',
  'about.step1',
  'about.step2',
  'about.step3',
  'about.data.title',
  'about.data.body',
  'about.lang.title',
  'about.lang.body',
  'about.scope.title',
  'about.scope.body',
  'about.crumb',
] as const;

describe('关于页（ADR 0015）', () => {
  it('中英字典的 about.* 键完全对齐', () => {
    for (const key of ABOUT_KEYS) {
      expect(zh, `zh 缺键 ${key}`).toHaveProperty(key);
      expect(en, `en 缺键 ${key}`).toHaveProperty(key);
    }
    const zhAbout = Object.keys(zh).filter((k) => k === 'nav.about' || k.startsWith('about.')).sort();
    const enAbout = Object.keys(en).filter((k) => k === 'nav.about' || k.startsWith('about.')).sort();
    expect(zhAbout).toEqual(enAbout);
  });

  it('about.* 文案无空串（空串会让界面莫名少一块）', () => {
    for (const key of ABOUT_KEYS) {
      expect(zh[key as keyof typeof zh].trim(), `zh ${key} 为空`).not.toBe('');
      expect(en[key as keyof typeof en].trim(), `en ${key} 为空`).not.toBe('');
    }
  });

  it('两个语言的页面文件成对存在，且 lang 与路径一致', () => {
    const zhPage = read('pages/about.astro');
    const enPage = read('pages/en/about.astro');
    // 语言由路由决定：硬编码的 lang 必须与路径一致
    expect(zhPage).toMatch(/const lang = 'zh' as const/);
    expect(enPage).toMatch(/const lang = 'en' as const/);
    // 语言切换指向对方，且落在等价页
    expect(zhPage).toContain("altPath('en', Astro.url.pathname)");
    expect(enPage).toContain("altPath('zh', Astro.url.pathname)");
  });

  it('页面正文文案全部走 t()/tf()，不写死字典里的句子', () => {
    for (const file of ['pages/about.astro', 'pages/en/about.astro']) {
      const src = read(file);
      for (const sentence of ['about.why.body', 'about.data.body', 'about.scope.body']) {
        expect(src).toContain(sentence);
      }
      // 字典中的整句正文不应以字面量出现在模板里（取 where/scope 的一小段作为探针）
      expect(src).not.toContain('时区规则来自 IANA');
      expect(src).not.toContain('City pages answer');
    }
  });

  it('sitemap 收录关于页这一对 URL', () => {
    const sitemap = read('pages/sitemap.xml.ts');
    expect(sitemap).toContain("pair('/about/', '/en/about/'");
  });

  it('首页 footer 有关于页入口（M6-c 核心页不能是孤岛）', () => {
    const home = read('components/ClockApp.astro');
    expect(home).toMatch(/\/about/);
    expect(home).toContain("t(lang, 'nav.about')");
  });
});
