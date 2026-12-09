import { describe, expect, it } from 'vitest';
import {
  ZONE_TZDB_VERSION,
  allZoneSlugs,
  listZones,
  zoneById,
  zoneCountryName,
  zoneIdBySlug,
  zoneSlug,
  zoneSlugOf,
} from '../src/index';
import { ZONE_ALIAS_MAP } from '../src/generated/zone-aliases';

describe('listZones', () => {
  it('数量与 tzdb canonical 口径一致（317）', () => {
    expect(listZones().length).toBe(317);
  });

  it('按标识排序（不按当前偏移——那会随夏令时变，导致页面顺序不稳定）', () => {
    const zones = listZones().map((z) => z.zone as string);
    expect(zones).toEqual([...zones].sort());
  });

  it('每个时区都能被 zoneById 取到', () => {
    for (const z of listZones()) {
      expect(zoneById(z.zone as string)).toBeDefined();
    }
  });

  it('tzdb 版本号是四位数年份 + 字母，可写进验收记录', () => {
    expect(ZONE_TZDB_VERSION).toMatch(/^\d{4}[a-z]$/);
  });

  it('国家码是 2 位 ISO 3166-1 alpha-2，或空（无国家归属的科考站）', () => {
    for (const z of listZones()) {
      expect(z.countryCode === '' || /^[A-Z]{2}$/.test(z.countryCode)).toBe(true);
    }
  });

  it('有国家归属的时区能本地化出国家名', () => {
    expect(zoneCountryName('Asia/Shanghai', 'zh')).toBe('中国');
    expect(zoneCountryName('Asia/Shanghai', 'en')).toBe('China');
    // 南极科考站的国家码是 AQ（Antarctica），不是空串
    expect(zoneCountryName('Antarctica/Troll', 'zh')).toBe('南极洲');
    expect(zoneCountryName('Antarctica/Troll', 'en')).toBe('Antarctica');
  });
});

describe('铁律 3 · 时区元数据里不许有 UTC 偏移', () => {
  it('ZoneMeta 没有 offset 相关字段', () => {
    for (const z of listZones()) {
      const keys = Object.keys(z);
      expect(keys.some((k) => /offset/i.test(k))).toBe(false);
      expect(keys.some((k) => /utc/i.test(k))).toBe(false);
    }
  });

  it('产物文件里不含 offset 数字字段名（防止生成脚本将来加进去）', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/generated/zones.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/offsetMinutes|offsetInMinutes|utcOffset/);
  });

  it('每个时区的运行时偏移都能问 Intl 问到（不靠静态数据）', () => {
    // 用一个固定的绝对时刻：偏移是「这个时刻的偏移」，与 DST 有关
    const at = Date.UTC(2026, 6, 15, 12, 0, 0);
    for (const z of listZones()) {
      const name = z.zone as string;
      const fmt = new Intl.DateTimeFormat('en-US', { timeZone: name, timeZoneName: 'longOffset' });
      const part = fmt.formatToParts(new Date(at)).find((p) => p.type === 'timeZoneName');
      expect(part?.value, `${name} 应当有可解析的偏移`).toBeTruthy();
    }
  });
});

describe('别名 → canonical 映射（ADR 0012 决策 3.1）', () => {
  it('映射表非空且每一项的 canonical 都真实存在', () => {
    expect(ZONE_ALIAS_MAP.length).toBeGreaterThan(0);
    const known = new Set(listZones().map((z) => z.zone as string));
    for (const [alias, canonical] of ZONE_ALIAS_MAP) {
      expect(known.has(canonical), `${alias} → ${canonical} 的 canonical 不存在`).toBe(true);
    }
  });

  it('每个 canonical 的 aliases 字段与映射表完全一致（两处不能漂移）', () => {
    const fromMap = new Map<string, string[]>();
    for (const [alias, canonical] of ZONE_ALIAS_MAP) {
      const list = fromMap.get(canonical) ?? [];
      list.push(alias);
      fromMap.set(canonical, list);
    }
    for (const z of listZones()) {
      const canonical = z.zone as string;
      const expected = (fromMap.get(canonical) ?? []).sort();
      expect([...z.aliases].sort(), `${canonical} 的 aliases 与映射表不一致`).toEqual(expected);
    }
  });

  it('别名本身不是一个 canonical（不能自指）', () => {
    const known = new Set(listZones().map((z) => z.zone as string));
    for (const [alias] of ZONE_ALIAS_MAP) {
      expect(known.has(alias), `${alias} 同时是 canonical 与别名`).toBe(false);
    }
  });

  it('关键旧名指向正确的 canonical（抽查，避免映射整体错位）', () => {
    const m = new Map(ZONE_ALIAS_MAP);
    expect(m.get('Asia/Calcutta')).toBe('Asia/Kolkata');
    expect(m.get('Europe/Kiev')).toBe('Europe/Kyiv');
    expect(m.get('America/Detroit')).toBe('America/New_York');
    expect(m.get('Asia/Saigon')).toBe('Asia/Ho_Chi_Minh');
    expect(m.get('US/Eastern')).toBe('America/New_York');
    expect(m.get('PST8PDT')).toBe('America/Los_Angeles');
  });

  it('别名运行时偏移与它的 canonical 完全相同（这就是「不能建独立页」的理由）', () => {
    const at = Date.UTC(2026, 6, 15, 12, 0, 0);
    const offsetOf = (name: string): number => {
      const fmt = new Intl.DateTimeFormat('en-US', { timeZone: name, timeZoneName: 'longOffset' });
      const raw = fmt.formatToParts(new Date(at)).find((p) => p.type === 'timeZoneName')?.value ?? '';
      const m = raw.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
      if (!m) return 0;
      const sign = m[1] === '-' ? -1 : 1;
      return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
    };
    for (const [alias, canonical] of ZONE_ALIAS_MAP) {
      expect(offsetOf(alias), `${alias} 与 ${canonical} 偏移应相同`).toBe(offsetOf(canonical));
    }
  });

  it('_redirects 的规则数量在 Cloudflare 上限内（静态 2000 + 动态 100）', () => {
    // 每个别名两语各一条
    expect(ZONE_ALIAS_MAP.length * 2).toBeLessThan(2000);
  });
});

describe('时区 slug（ADR 0012 决策 3.4）', () => {
  it('slug 唯一，双向映射可逆', () => {
    const slugs = allZoneSlugs().map((e) => e.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const { slug, zone } of allZoneSlugs()) {
      expect(zoneIdBySlug(slug)).toBe(zone);
      expect(zoneSlugOf(zone)).toBe(slug);
    }
  });

  it('slug 全是小写 ASCII，URL 友好', () => {
    for (const { slug } of allZoneSlugs()) {
      expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it('多段标识全被折成连字符，斜杠不出现', () => {
    expect(zoneSlug('America/Argentina/Buenos_Aires')).toBe('america-argentina-buenos-aires');
    expect(zoneSlug('Asia/Kolkata')).toBe('asia-kolkata');
    expect(zoneSlug('Asia/Tokyo')).toBe('asia-tokyo');
  });

  it('未知标识返回 undefined（不抛错）', () => {
    expect(zoneSlugOf('Not/AZone')).toBeUndefined();
    expect(zoneIdBySlug('not-a-zone')).toBeUndefined();
  });

  it('与城市页的 slug 空间互不干扰（城市 slug 是城市名，时区 slug 是 IANA 标识）', () => {
    // 城市页里 Asia/Tokyo 的 slug 是 `tokyo`；时区页里是 `asia-tokyo`
    expect(zoneSlugOf('Asia/Tokyo')).toBe('asia-tokyo');
  });
});

describe('时区与城市表的关系（ADR 0012 决策 3.3）', () => {
  it('城市表覆盖的每个时区都能在时区表里找到', async () => {
    const { listCities } = await import('../src/index');
    const known = new Set(listZones().map((z) => z.zone as string));
    for (const c of listCities()) {
      expect(known.has(c.zone as string), `${c.zone} 不在时区表里`).toBe(true);
    }
  });

  it('时区表比城市表多出的，是没有代表城市的南极科考站', async () => {
    const { listCities } = await import('../src/index');
    const cityZones = new Set(listCities().map((c) => c.zone as string));
    const extra = listZones().filter((z) => !cityZones.has(z.zone as string));
    expect(extra.length).toBe(8);
    for (const z of extra) {
      expect(z.zone as string).toMatch(/^Antarctica\//);
      // 它们仍属 AQ（Antarctica），只是没有居民城市
      expect(z.countryCode).toBe('AQ');
    }
  });
});
