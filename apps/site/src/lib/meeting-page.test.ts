/** 会议规划器页的接线约束（文件层），防止字典缺键 / 孤岛页 / iOS 缩放。 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zh from '../i18n/zh.json';
import en from '../i18n/en.json';

const ROOT = join(process.cwd(), 'src');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

const KEYS = [
  'nav.meeting', 'meeting.h1', 'meeting.subtitle', 'meeting.desc',
  'meeting.dateLabel', 'meeting.citiesLabel', 'meeting.addCity', 'meeting.remove',
  'meeting.workStart', 'meeting.workEnd', 'meeting.axisTitle', 'meeting.workBand',
  'meeting.overlapTitle', 'meeting.noOverlap', 'meeting.copy', 'meeting.copied',
  'meeting.ics', 'meeting.needTwo', 'meeting.hourMark',
  'meeting.recommend', 'meeting.recommended', 'meeting.visitorTitle', 'meeting.visitorNote',
  'meeting.yourZone', 'meeting.withinWork', 'meeting.earlyNote', 'meeting.lateNote',
  'meeting.prevDay', 'meeting.nextDay', 'meeting.inviteCopied', 'meeting.inviteHint',
] as const;

describe('会议规划器页的接线约束', () => {
  it('中英字典 meeting.* 键对齐且无空串', () => {
    const zk = Object.keys(zh).filter((k) => k === 'nav.meeting' || k.startsWith('meeting.')).sort();
    const ek = Object.keys(en).filter((k) => k === 'nav.meeting' || k.startsWith('meeting.')).sort();
    expect(zk).toEqual(ek);
    for (const key of KEYS) {
      expect(zh, `zh 缺 ${key}`).toHaveProperty(key);
      expect(en, `en 缺 ${key}`).toHaveProperty(key);
      expect(zh[key as keyof typeof zh].trim()).not.toBe('');
      expect(en[key as keyof typeof en].trim()).not.toBe('');
    }
  });

  it('两语页面成对存在，lang 与路径一致，语言切换指向对方', () => {
    const z = read('pages/meeting.astro');
    const e = read('pages/en/meeting.astro');
    expect(z).toMatch(/const lang = 'zh' as const/);
    expect(e).toMatch(/const lang = 'en' as const/);
    expect(z).toContain("altPath('en', Astro.url.pathname)");
    expect(e).toContain("altPath('zh', Astro.url.pathname)");
  });

  it('两语页面都渲染 MeetingApp 且用 appGraph', () => {
    for (const f of ['pages/meeting.astro', 'pages/en/meeting.astro']) {
      const src = read(f);
      expect(src).toContain('MeetingApp');
      expect(src).toContain('appGraph');
      expect(src).not.toContain('toolGraph');
    }
  });

  it('sitemap 收录会议规划器这一对 URL', () => {
    expect(read('pages/sitemap.xml.ts')).toContain("pair('/meeting/', '/en/meeting/'");
  });

  it('首页 footer 有会议规划器入口', () => {
    const home = read('components/ClockApp.astro');
    expect(home).toMatch(/\/meeting/);
    expect(home).toContain("t(lang, 'nav.meeting')");
  });

  it('输入控件字号 ≥16px', () => {
    expect(/\.conv-select, \.conv-input \{[^}]*font-size:\s*1rem/.exec(read('components/MeetingApp.astro'))).not.toBeNull();
  });

  it('共享层接线：组件 import meeting-share 并处理 pick 参数（M4①）', () => {
    const comp = read('components/MeetingApp.astro');
    expect(comp).toContain("from '../lib/meeting-share'");
    expect(comp).toContain('detectVisitorZone');
    expect(comp).toContain('visitorView');
    expect(comp).toContain("parsePick(p.get('pick')");
    // 死键防护：shareQuery / parsePick 必须被组件真实引用（新键 visitorNote 等在 KEYS 已查）
    expect(comp).toContain('shareQuery');
  });
});
