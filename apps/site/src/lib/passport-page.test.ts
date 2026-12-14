/** 城市护照页的接线约束（文件层）。 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zh from '../i18n/zh.json';
import en from '../i18n/en.json';

const read = (rel: string): string => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

describe('城市护照页', () => {
  it('中英字典 passport.* + play.passport 对齐、无空串', () => {
    const keys = (dict: Record<string, string>) =>
      Object.keys(dict).filter((k) => k.startsWith('passport.') || k === 'play.passport').sort();
    const zk = keys(zh);
    const ek = keys(en);
    expect(zk).toEqual(ek);
    expect(zk.length).toBeGreaterThan(10);
    for (const k of zk) {
      expect(zh[k as keyof typeof zh].trim()).not.toBe('');
      expect(en[k as keyof typeof en].trim()).not.toBe('');
    }
  });

  it('两语页面成对存在，共用 PassportPage，且 noindex', () => {
    const e = read('pages/play/passport.astro');
    const z = read('pages/zh/play/passport.astro');
    expect(e).toContain("const lang = 'en' as const");
    expect(z).toContain("const lang = 'zh' as const");
    expect(e).toContain('PassportPage');
    expect(z).toContain('PassportPage');
    const component = read('components/PassportPage.astro');
    expect(component).toContain('noindex');
    expect(component).toContain('allCities');
    expect(component).toContain('parsePassportExport');
    expect(component).toContain('data-role="export"');
    expect(component).toContain('data-role="import"');
  });

  it('不进 sitemap；/play 结果页有入口', () => {
    expect(read('pages/sitemap.xml.ts')).not.toContain('/play/passport/');
    const play = read('components/ChallengeGame.astro');
    expect(play).toContain('/play/passport/');
    expect(play).toContain("t(lang, 'play.passport')");
  });

  it('首页 dock 加入城市也算「比过」，会写进同一本护照', () => {
    const home = read('components/GlobeHome.astro');
    expect(home).toContain("import { readInStorage, unlockInStorage } from '../lib/game-storage'");
    expect(home).toContain('markSlugsUnlocked');
    expect(home).toContain('unlockInStorage(slug)');
  });

  it('首页与城市时钟都在真实加城后给里程碑轻提示，并能直接分享', () => {
    const home = read('components/GlobeHome.astro');
    expect(home).toContain('data-role="dock-milestone"');
    expect(home).toContain('announceHomeAchievements');
    expect(home).toContain('shareDockMilestone');
    expect(home).toContain("import('../lib/share-passport')");

    const clock = read('components/ClockApp.astro');
    expect(clock).toContain('data-role="clock-milestone"');
    expect(clock).toContain('syncGlobe(true)');
    expect(clock).toContain('announceClockAchievements');
    expect(clock).toContain("import('../lib/share-passport')");
  });

  it('护照页渲染成就，并从构建期城市表带大洲码', () => {
    const component = read('components/PassportPage.astro');
    expect(component).toContain('data-achievement');
    expect(component).toContain("t(lang, 'passport.achievements')");
    expect(component).toContain('passportProgress');
    expect(component).toContain('zoneById(zone)?.continentCode');
  });

  it('护照页可以从当前进度生成分享卡', () => {
    const component = read('components/PassportPage.astro');
    expect(component).toContain('data-role="share"');
    expect(component).toContain("t(lang, 'passport.share')");
    expect(component).toContain('renderPassportShareCard');
    expect(component).toContain('passportShareFileName');
    expect(component).toContain('saveShareCard');
    expect(component).toContain('data-share-url={shareUrl}');
  });

  it('新成就出现时弹出提示，并可从提示直接分享', () => {
    const component = read('components/PassportPage.astro');
    expect(component).toContain('data-role="achievement-toast"');
    expect(component).toContain("t(lang, 'passport.toastKicker')");
    expect(component).toContain('announceFreshAchievements');
    expect(component).toContain('data-role="toast-share"');

    const play = read('components/ChallengeGame.astro');
    expect(play).toContain('data-role="achievement-toast"');
    expect(play).toContain('announceRunAchievements');
    expect(play).toContain('renderPassportShareCard');
  });
});
