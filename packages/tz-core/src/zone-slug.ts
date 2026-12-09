/**
 * 时区页 URL 的 slug —— 一个 IANA 时区标识在互联网上的稳定地址。
 *
 * 与 `slug.ts`（城市页）是同一类问题的两个解，规则刻意不同：
 *
 * | | 城市页 | 时区页 |
 * |---|---|---|
 * | 标识来源 | 城市英文名（`Tokyo`） | IANA 标识（`Asia/Tokyo`） |
 * | 推导 | `citySlug()`：去重音 + 折叠标点 | `zoneSlug()`：标识非字母数字全折成连字符 |
 * | 冲突消解 | 人口 → 国家码 → zone 尾段 | 不需要（317 个零碰撞，实测） |
 *
 * 为什么不用 `citySlug()` 那套重音处理：IANA 标识里**只有 ASCII**，
 * 不存在 `Zürich` 那种需要转写的情况。规则越简单越不会错。
 *
 * 为什么时区 slug 不能直接用 IANA 原名：`America/Argentina/Buenos_Aires`
 * 当路径段要转义成 `%2F`，复制粘贴就废了；而且 `Asia/Kolkata` 与
 * `Asia/Calcutta` 会撞车（同一时区的两个名字）。
 *
 * **两条硬规矩**（与城市页同源）：
 * 1. 必须 ASCII —— 中文名做 slug 会被百分号编码成一串乱码
 * 2. 必须稳定 —— URL 一变，外链、收藏、搜索结果全断
 */
import { ZONE_ALIAS_MAP } from './generated/zone-aliases';
import { ZONE_ROWS } from './generated/zones';

export interface ZoneSlugEntry {
  readonly slug: string;
  readonly zone: string;
}

/**
 * IANA 标识 → URL slug。
 *
 * `America/Argentina/Buenos_Aires` → `america-argentina-buenos-aires`
 * `Asia/Kolkata` → `asia-kolkata`
 *
 * 只折非字母数字，不做重音转写——IANA 标识本来就是 ASCII。
 */
export function zoneSlug(zone: string): string {
  return zone
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

let slugToZone: ReadonlyMap<string, string> | null = null;
let zoneToSlug: ReadonlyMap<string, string> | null = null;
let entries: readonly ZoneSlugEntry[] = [];

function build(): void {
  if (slugToZone && zoneToSlug) return;

  const toZone = new Map<string, string>();
  const toSlug = new Map<string, string>();

  for (const row of ZONE_ROWS) {
    const zone = row[0];
    const slug = zoneSlug(zone);
    // 冲突在生成阶段就该暴露：一个 slug 对两个 zone 意味着两个 URL 抢一个地址。
    // 实测 317 个零碰撞，这里是**兜底断言**——数据升级后若真撞了，构建直接失败，
    // 而不是让两个时区页悄悄共用一个地址。
    const prev = toZone.get(slug);
    if (prev !== undefined && prev !== zone) {
      throw new Error(`时区 slug 冲突：${prev} 与 ${zone} 都推出 ${slug}`);
    }
    toZone.set(slug, zone);
    toSlug.set(zone, slug);
  }

  slugToZone = toZone;
  zoneToSlug = toSlug;
  entries = [...toZone].map(([slug, zone]) => ({ slug, zone }));
}

/** 时区标识 → slug。未知标识返回 `undefined`。 */
export function zoneSlugOf(zone: string): string | undefined {
  build();
  return zoneToSlug!.get(zone);
}

/**
 * slug → 时区标识。时区页 `getStaticPaths` 用它。
 *
 * 叫 `zoneIdBySlug` 而不是 `zoneBySlug`：城市模块 `./slug` 里已经有一个
 * `zoneBySlug`（城市 slug → IANA 时区），那个名字在 ADR 0003 决策 5 的冻结面里，
 * 不能改。两个 slug 空间不同（城市名 vs IANA 标识），所以这里另起一个名字。
 */
export function zoneIdBySlug(slug: string): string | undefined {
  build();
  return slugToZone!.get(slug);
}

/** 全部 slug（含标识），供 sitemap 与静态路径生成使用。 */
export function allZoneSlugs(): readonly ZoneSlugEntry[] {
  build();
  return entries;
}

/**
 * 别名 → canonical 的 slug 对，供 `_redirects` 生成用（ADR 0012 决策 3.5）。
 *
 * **为什么返回 slug 而不是 IANA 标识**：重定向规则写的是 URL 路径，
 * 而 URL 路径是 slug。中间那一步转换放在这里做，
 * 就不会出现「slug 规则在两个文件里各写一份、日后漂移」的事——
 * 这正是上一轮 `firstInstantOf` 的教训（同一策略写两份必然漂移）。
 *
 * 顺序按 slug 排（而不是按 IANA 标识排），让产出的 `_redirects` 文件
 * **逐行稳定**：tzdb 升级后只有真正变化的行会变，diff 一眼能看出改了什么。
 */
export function zoneAliasTable(): readonly (readonly [aliasSlug: string, canonicalSlug: string])[] {
  return ZONE_ALIAS_MAP.map(([alias, canonical]) => {
    const aliasSlug = zoneSlug(alias);
    const canonicalSlug = zoneSlug(canonical);
    if (aliasSlug === canonicalSlug) {
      throw new Error(`别名 ${alias} 与 canonical ${canonical} 的 slug 相同——重定向会成环`);
    }
    return [aliasSlug, canonicalSlug] as const;
  }).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}
