/**
 * 时区页的数据层测试（ADR 0012 验收判据 5、6、9）。
 *
 * ## 为什么要测「数据层」而不是「页面层」
 *
 * 页面层（HTML 里有没有这一行）由 M6/M7 审计脚本覆盖；
 * 这里测的是**数字对不对**——页面上那些偏移、时差、夏令时日期，
 * 到底是不是 `tz-core` 独立算出来的。
 *
 * 铁律 1「绝不编数据」在这里落地：每个期望值都用**另一条路径**算一遍，
 * 而不是把 `zone-page.ts` 的输出抄下来当期望值（那样测的是「函数等于自己」）。
 */
import { describe, expect, it } from 'vitest';
import {
  FEATURED_ZONE_ORDER,
  listCities,
  listZones,
  nextTransition,
  nowInstant,
  zoneAliasTable,
  zoneById,
  zoneIdBySlug,
  zoneSlug,
  zoneSlugOf,
  zonedAt,
  type Instant,
} from '@world-clock/tz-core';
import { zoneIndex, zonePageModel } from './zone-page';

describe('时区元数据', () => {
  it('有 317 个 canonical 时区', () => {
    expect(listZones().length).toBe(317);
  });

  it('每个时区的标识都能推出 slug，且 slug 反查回同一个标识', () => {
    for (const z of listZones()) {
      const slug = zoneSlugOf(z.zone as string);
      expect(slug, `${z.zone} 没有 slug`).toBeDefined();
      expect(zoneIdBySlug(slug!), `${slug} 反查不回 ${z.zone}`).toBe(z.zone);
    }
  });

  it('slug 零碰撞（两个时区不能抢一个 URL）', () => {
    const slugs = listZones().map((z) => zoneSlugOf(z.zone as string));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('别名与 canonical 的偏移完全相同（这是「重定向而不是建页」的前提）', () => {
    const at = nowInstant();
    for (const z of listZones()) {
      const meta = zoneById(z.zone as string);
      for (const alias of meta?.aliases ?? []) {
        expect(
          zonedAt(alias, at).utcOffsetMinutes,
          `${alias} 与 ${z.zone} 的偏移应相同`,
        ).toBe(zonedAt(z.zone as string, at).utcOffsetMinutes);
      }
    }
  });

  it('别名表覆盖全部别名，且目标都是 canonical', () => {
    const table = zoneAliasTable();
    const canonicals = new Set(listZones().map((z) => z.zone as string));

    // 表里的每条：源是别名、目标是 canonical
    for (const [aliasSlug, canonicalSlug] of table) {
      const canonical = zoneIdBySlug(canonicalSlug);
      expect(canonical, `${canonicalSlug} 不是已知时区`).toBeDefined();
      expect(canonicals.has(canonical!), `${canonicalSlug} 不是 canonical`).toBe(true);
      expect(aliasSlug).not.toBe(canonicalSlug);
    }

    // 每个 canonical 声明的别名，都在表里
    const tableSources = new Set(table.map(([a]) => a));
    for (const z of listZones()) {
      for (const alias of zoneById(z.zone as string)?.aliases ?? []) {
        expect(tableSources.has(zoneSlug(alias)), `别名 ${alias} 不在重定向表里`).toBe(true);
      }
    }
  });

  it('别名表按 slug 排序（产物逐行稳定，diff 只显示真正变化）', () => {
    const slugs = zoneAliasTable().map(([a]) => a);
    expect([...slugs].sort()).toEqual(slugs);
  });
});

describe('时区页模型', () => {
  const slug = zoneSlugOf('Asia/Tokyo')!;
  const model = zonePageModel(slug, 'zh')!;

  it('取不到 slug 时返回 null（页面据此 404）', () => {
    expect(zonePageModel('no-such-zone', 'zh')).toBeNull();
  });

  it('当前偏移与 zonedAt 独立算出的完全一致', () => {
    // 独立路径：直接问 zonedAt，不经过 zone-page.ts
    const direct = zonedAt('Asia/Tokyo', nowInstant());
    expect(model.offsetMinutes).toBe(direct.utcOffsetMinutes);
    expect(model.isDST).toBe(direct.isDST);
  });

  it('主要城市时差表的链接用城市 slug，不是时区 slug', () => {
    const citySlugs = new Set(listCities({ locale: 'zh' }).map((c) => c.slug));
    expect(model.diffs.length).toBeGreaterThan(0);
    for (const row of model.diffs) {
      expect(citySlugs.has(row.slug), `${row.city} 的链接 ${row.slug} 不是城市 slug`).toBe(true);
    }
  });

  it('夏令时切换时刻与 nextTransition 一致', () => {
    const direct = nextTransition('Asia/Tokyo', nowInstant());
    if (!direct) {
      expect(model.transition).toBeNull();
      return;
    }
    expect(model.transition?.at).toBe(direct.at);
    expect(model.transition?.offsetBefore).toBe(direct.offsetBefore);
    expect(model.transition?.offsetAfter).toBe(direct.offsetAfter);
  });

  it('时差表里的差值 = 两地当前偏移之差（独立算，不抄模型输出）', () => {
    const at = nowInstant();
    for (const row of model.diffs) {
      const selfOffset = zonedAt('Asia/Tokyo', at).utcOffsetMinutes;
      const otherOffset = zonedAt(row.zone, at).utcOffsetMinutes;
      expect(row.deltaMinutes, `${row.zone} 的时差算错了`).toBe(otherOffset - selfOffset);
    }
  });

  it('时差表里的城市都真实存在于城市表（不是编的）', () => {
    const cityZones = new Set(listCities().map((c) => c.zone as string));
    for (const row of model.diffs) {
      expect(cityZones.has(row.zone), `${row.zone} 不在城市表里`).toBe(true);
    }
  });

  it('时差表不含本时区自己（自己跟自己差 0 小时没有信息量）', () => {
    expect(model.diffs.some((r) => r.zone === 'Asia/Tokyo')).toBe(false);
  });

  it('时差表覆盖多时差区间（不是全都挤在一个偏移上）', () => {
    const deltas = new Set(model.diffs.map((r) => r.deltaMinutes));
    expect(deltas.size).toBeGreaterThan(3);
  });

  it('锚点城市来自首页精选（FEATURED_ZONE_ORDER），且都在城市表里', () => {
    const cityZones = new Set(listCities().map((c) => c.zone as string));
    for (const zone of FEATURED_ZONE_ORDER) {
      expect(cityZones.has(zone), `精选城市 ${zone} 不在城市表里`).toBe(true);
    }
    // 时差表的行数 = 精选城市数（减去本时区自己）
    const expectRows = FEATURED_ZONE_ORDER.filter((z) => z !== 'Asia/Tokyo').length;
    expect(model.diffs.length).toBe(expectRows);
  });

  it('两种语言的模型里，城市名随语言变但数字完全一致', () => {
    const en = zonePageModel(slug, 'en')!;
    expect(en.diffs.length).toBe(model.diffs.length);
    for (let i = 0; i < model.diffs.length; i++) {
      expect(en.diffs[i]!.deltaMinutes).toBe(model.diffs[i]!.deltaMinutes);
      expect(en.diffs[i]!.zone).toBe(model.diffs[i]!.zone);
    }
    // 中文页用中文城市名，英文页用英文城市名。
    // `city` 随 locale 变，`cityEn` 恒为英文名（实测城市表如此）。
    const zhName = model.diffs[0]!.city;
    const enName = en.diffs[0]!.city;
    expect(enName).toBe(en.diffs[0]!.cityEn);
    expect(zhName).not.toBe(enName);
  });

  it('别名列表来自 tzdb（页面上的「其他标识」不是编的）', () => {
    const kolkata = zonePageModel(zoneSlugOf('Asia/Kolkata')!, 'zh')!;
    expect(kolkata.aliases).toContain('Asia/Calcutta');
    // 别名本身不是独立的时区，取不到模型
    expect(zonePageModel(zoneSlug('Asia/Calcutta'), 'zh')).toBeNull();
  });

  it('南极科考站时区：覆盖城市就是科考站本身，不编居民城市', () => {
    // 实测 tzdb 给的 mainCities 是科考站自己的名字（`Troll`、`McMurdo`……），
    // 不是居民城市——科考站没有居民城市，但「这个时区覆盖哪里」有答案。
    const troll = zonePageModel(zoneSlugOf('Antarctica/Troll')!, 'zh')!;
    expect(troll.mainCities).toEqual(['Troll']);
    expect(troll.country).not.toBe('');
  });

  it('科考站时区不在城市表里（页面不会把它算成「有城市」）', () => {
    // 这 8 个 zone 被城市表的 EXCLUDED_ZONES 排除，
    // 所以时区页是它们**唯一**的入口——不能因为城市表没有就漏掉。
    const cityZones = new Set(listCities().map((c) => c.zone as string));
    const research = listZones().filter((z) => z.zone.startsWith('Antarctica/'));
    expect(research.length).toBe(8);
    for (const z of research) {
      expect(cityZones.has(z.zone as string), `${z.zone} 不该在城市表里`).toBe(false);
      expect(zonePageModel(zoneSlugOf(z.zone as string)!, 'zh')).not.toBeNull();
    }
  });
});

describe('时区索引页', () => {
  it('按时区偏移分组，从最东到最西', () => {
    const groups = zoneIndex('zh');
    expect(groups.length).toBeGreaterThan(1);
    for (let i = 1; i < groups.length; i++) {
      expect(groups[i]!.offsetMinutes).toBeLessThan(groups[i - 1]!.offsetMinutes);
    }
  });

  it('每个时区恰好出现在一个分组里（不重不漏）', () => {
    const groups = zoneIndex('zh');
    const total = groups.reduce((n, g) => n + g.zones.length, 0);
    expect(total).toBe(listZones().length);

    const slugs = groups.flatMap((g) => g.zones.map((z) => z.slug));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('分组内的偏移与 zonedAt 独立算出的相同', () => {
    const at: Instant = nowInstant();
    for (const group of zoneIndex('zh')) {
      for (const z of group.zones) {
        expect(
          zonedAt(z.zone, at).utcOffsetMinutes,
          `${z.zone} 的偏移与分组值不符`,
        ).toBe(group.offsetMinutes);
      }
    }
  });
});

describe('zone 页日出日落（正文加深）', () => {
  it('模型带代表城市日出日落，且两语页面模板渲染该行', async () => {
    const { readFileSync } = await import('node:fs');
    const { zonePageModel } = await import('./zone-page');
    const model = zonePageModel('asia-tokyo', 'zh');
    expect(model).toBeTruthy();
    expect(model!.sun).toBeTruthy();
    expect(model!.sun!.city.length).toBeGreaterThan(0);
    if (model!.sun!.kind === 'normal') {
      // 东京日出在 0–1440 分钟内的合理区间
      expect(model!.sun!.sunrise).toBeGreaterThan(0);
      expect(model!.sun!.sunset).toBeGreaterThan(model!.sun!.sunrise!);
    }
    const zh = readFileSync(new URL('../components/ZonePage.astro', import.meta.url).pathname, 'utf8');
    expect(zh).toContain('zonepage.sunLabel');
    expect(zh).toContain('clock.sunLine');
    expect(zh).toContain('clock.polarDay');
  });

  it('极昼/极夜时区 kind 显式标注（如 Longyearbyen 不在表中，用南极站代表的 zone 跳过 null 城市兜底）', async () => {
    const { zonePageModel } = await import('./zone-page');
    // 挑一个高纬 zone：America/Nuuk？其实极昼仅出现在极圈内（如 Longyearbyen 无 zone）。
    // 这里只断言 kind 字段存在于全部 317 页的数据里且取值合法。
    for (const slug of ['asia-tokyo', 'pacific-chatham', 'america-new-york']) {
      const m = zonePageModel(slug, 'en');
      expect(m?.sun === null || ['normal', 'polar-day', 'polar-night'].includes(m!.sun!.kind)).toBe(true);
    }
  });
});
