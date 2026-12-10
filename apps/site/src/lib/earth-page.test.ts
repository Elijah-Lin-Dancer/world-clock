/** 2D 地球页的接线约束（文件层）。 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zh from '../i18n/zh.json';
import en from '../i18n/en.json';

const read = (rel: string): string => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

describe('此刻的地球页', () => {
  it('中英字典 earth.* + nav.earth 对齐、无空串', () => {
    const zk = Object.keys(zh).filter((k) => k === 'nav.earth' || k.startsWith('earth.')).sort();
    const ek = Object.keys(en).filter((k) => k === 'nav.earth' || k.startsWith('earth.')).sort();
    expect(zk).toEqual(ek);
    for (const k of zk) {
      expect(zh[k as keyof typeof zh].trim()).not.toBe('');
      expect(en[k as keyof typeof en].trim()).not.toBe('');
    }
  });

  it('两语页面成对存在，lang 与路径一致，渲染 EarthApp + appGraph', () => {
    const z = read('pages/earth.astro');
    const e = read('pages/en/earth.astro');
    expect(z).toMatch(/const lang = 'zh' as const/);
    expect(e).toMatch(/const lang = 'en' as const/);
    for (const src of [z, e]) {
      expect(src).toContain('EarthApp');
      expect(src).toContain('appGraph');
    }
  });

  it('组件无 WebGL 依赖，用 Canvas 2D + 复用 earth-mask.png 与真实太阳向量', () => {
    const c = read('components/EarthApp.astro');
    expect(c).toContain("getContext('2d')");
    expect(c).not.toContain('webgl');
    expect(c).toContain('earth-mask.png');
    expect(c).toContain('subsolarVector');
  });

  it('sitemap 收录 earth 这一对，首页 footer 有入口', () => {
    expect(read('pages/sitemap.xml.ts')).toContain("pair('/earth/', '/en/earth/'");
    const home = read('components/ClockApp.astro');
    expect(home).toMatch(/\/earth/);
    expect(home).toContain("t(lang, 'nav.earth')");
  });
});
