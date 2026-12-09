#!/usr/bin/env node
/**
 * 时区数据生成器：`@vvo/tzdb` → `src/generated/zones.ts`。
 *
 * 为什么单独一个产物而不是直接 import `@vvo/tzdb`：
 * `@vvo/tzdb` 解包 335 KB，**不能进首屏**。时区页需要的只是
 * 「标识 + 缩写 + 大陆 + 国家 + 主要城市 + 别名」，其余全部丢弃。
 *
 * 为什么产物要入库：
 * 与 `gen-cities` 同理——构建要可复现，产物 diff 能让人一眼看到
 * 「这次 tzdb 升级动了哪些时区」。
 *
 * **铁律 3：产物里不许出现 UTC 偏移。**
 * tzdb 的 `rawOffsetInMinutes` 是**标准偏移**（不含夏令时），
 * 与「当前偏移」在有夏令时的时区里差 1 小时，写进产物就是埋雷。
 * 偏移一律在运行时问 `Intl`，见 `src/internal.ts`。
 *
 * 用法：`pnpm -F @world-clock/tz-core gen:zones`
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const outFile = resolve(pkgRoot, 'src/generated/zones.ts');
/**
 * 别名映射单独成一个产物文件。
 *
 * 为什么分开：别名表**只有构建期用**（生成 `_redirects`），客户端永远不需要。
 * 放同一个文件里的话，客户端 import `ZONE_ROWS` 时 bundler 会把
 * `ZONE_ALIAS_MAP` 一起打进包——236 条映射白白占体积。
 * 分文件后 bundler 靠 tree-shaking 就把它甩掉了。
 */
const aliasFile = resolve(pkgRoot, 'src/generated/zone-aliases.ts');

const { rawTimeZones, tzdbVersion } = await import('@vvo/tzdb');

/**
 * 只保留 canonical zone。
 *
 * `rawTimeZones` 就是 canonical 集合（317 个），别名（`Asia/Calcutta` 之类）
 * 不在其中——别名指向 canonical，不是一条独立的规则。
 * 别名清单从每个 zone 的 `group` 字段里取（ADR 0012 决策 3.1）。
 */
const zones = rawTimeZones;

/**
 * 别名 → canonical 的映射。
 *
 * `group` 是 tzdb 自己给出的「这些标识指向同一个时区」，是权威答案。
 * 手写别名表就是手写一堆可能打错的东西。
 */
const aliasToCanonical = new Map();
/** canonical → 它的别名（不含自身，也不含 canonical 名单外的 POSIX 写法） */
const aliasesByCanonical = new Map();

for (const z of zones) {
  for (const g of z.group) {
    if (g === z.name) continue;
    // 一个标识只能指向一个 canonical；tzdb 数据里不会出现冲突，
    // 但真出现时必须报错而不是静默取最后一个。
    const prev = aliasToCanonical.get(g);
    if (prev !== undefined && prev !== z.name) {
      throw new Error(`别名 ${g} 同时指向 ${prev} 与 ${z.name}——tzdb 数据异常`);
    }
    aliasToCanonical.set(g, z.name);
  }
}

for (const z of zones) {
  const aliases = z.group.filter((g) => g !== z.name).sort();
  aliasesByCanonical.set(z.name, aliases);
}

/**
 * 别名页要 301 到 canonical 页，但**只对「真实存在的搜索词」建别名页**。
 *
 * `US/Eastern`、`EST5EDT`、`PST8PDT`、`HST` 这类 POSIX/旧式写法：
 * - `US/Eastern` 是美国法律里仍有效的时区名（US Code §261），真有人搜
 * - `EST5EDT` 这类是 POSIX TZ 字符串写法，只有写 cron 的人会碰到
 *
 * 判据：**别名标识本身要能被搜到**。全部 236 个别名都建 301 也不违规
 * （`_redirects` 上限 2000 条，236×2=472 远在限内），且建全了不会出现
 * 「某个别名没接住流量」的漏网。所以这里**全收**，
 * 但记录一下数量，测试里断言上限。
 */
const allAliases = [...aliasToCanonical.keys()].sort();

/* ── 组装行 ───────────────────────────────────────────── */

/**
 * 元组比对象省体积（与 `cities.ts` 同一取舍）：
 *   [zone, 大陆码, 国家码, 缩写, 夏令时缩写, 主要城市(|分隔), 别名(|分隔)]
 *
 * 大陆码/国家码给的是 **tzdb 的静态地理归属**，不是运行时算的。
 * 「这个时区属于哪个国家」在 tzdb 里是唯一答案（一个 zone 一个国家码），
 * 跨时区的国家（如俄罗斯、美国）由多个 zone 共同覆盖，各自记自己的国家码。
 */
const rows = zones
  .map((z) => {
    const aliases = aliasesByCanonical.get(z.name) ?? [];
    return [
      z.name,
      z.continentCode ?? '',
      z.countryCode ?? '',
      z.abbreviation ?? '',
      z.dstAbbreviation ?? '',
      (z.mainCities ?? []).join('|'),
      aliases.join('|'),
    ];
  })
  .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

/* ── 自检 ─────────────────────────────────────────────── */

if (rows.length !== zones.length) {
  throw new Error(`行数与 zone 数不一致：${rows.length} vs ${zones.length}`);
}
for (const [zone, , country, , , , aliases] of rows) {
  if (!zone) throw new Error('有空 zone 名');
  for (const a of aliases.split('|').filter(Boolean)) {
    if (aliasToCanonical.get(a) !== zone) {
      throw new Error(`${zone} 的别名 ${a} 指向 ${aliasToCanonical.get(a)}，映射不自洽`);
    }
  }
  // 国家码必须是 2 位 ISO 3166-1 alpha-2 或空（南极科考站等无国家归属的）
  if (country && !/^[A-Z]{2}$/.test(country)) {
    throw new Error(`${zone} 的国家码 ${country} 不是 2 位 ISO 3166-1 alpha-2`);
  }
}

/* ── 写产物 ───────────────────────────────────────────── */

const banner = `/**
 * ⚠️ 自动生成，**勿手改**。改动请编辑 \`scripts/gen-zones.mjs\` 后重跑：
 *
 *     pnpm -F @world-clock/tz-core gen:zones
 *
 * 源：@vvo/tzdb@${tzdbVersion}（${zones.length} 个 canonical zone）
 *
 * 结构（元组比对象省体积）：
 *   [zone, 大陆码, 国家码, 缩写, 夏令时缩写, 主要城市(|分隔), 别名(|分隔)]
 *
 * **不含任何 UTC 偏移**（铁律 3）。偏移一律由 \`Intl\` 在运行时计算，
 * 见 src/internal.ts。tzdb 的 \`rawOffsetInMinutes\` 是标准偏移，
 * 与当前偏移在有夏令时的时区里差 1 小时，不能混用。
 */
`;

const aliasBanner = `/**
 * ⚠️ 自动生成，**勿手改**。改动请编辑 \`scripts/gen-zones.mjs\` 后重跑：
 *
 *     pnpm -F @world-clock/tz-core gen:zones
 *
 * 源：@vvo/tzdb@${tzdbVersion}
 *
 * 别名 → canonical 的完整映射（含 POSIX/旧式写法）。
 *
 * **只在构建期使用**（生成 \`_redirects\`），客户端不应 import 这个文件。
 * 映射来源是 tzdb 每个 zone 的 \`group\` 字段，不是手写的。
 */
`;

const body = `
export type ZoneTuple = readonly [
  zone: string,
  continentCode: string,
  countryCode: string,
  abbreviation: string,
  dstAbbreviation: string,
  mainCities: string,
  aliases: string,
];

export const ZONE_TZDB_VERSION = '${tzdbVersion}';

export const ZONE_ROWS: readonly ZoneTuple[] = [
${rows.map((r) => `[${r.map((v) => `'${v.replace(/'/g, "\\'")}'`).join(',')}],`).join('\n')}
];
`;

/**
 * 别名 → canonical 的完整映射（含 POSIX/旧式写法）。
 *
 * 供 \`_redirects\` 生成用：别名页一律 301 到 canonical 页，
 * 不建独立页（ADR 0012 决策 3.1）。
 *
 * **只在构建期使用**，客户端不应 import 这个文件。
 */
const aliasBody = `
export type ZoneAliasEntry = readonly [alias: string, canonical: string];

export const ZONE_ALIAS_MAP: readonly ZoneAliasEntry[] = [
${allAliases.map((a) => `['${a}', '${aliasToCanonical.get(a)}'],`).join('\n')}
];
`;

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, banner + body, 'utf8');
writeFileSync(aliasFile, aliasBanner + aliasBody, 'utf8');

const raw = banner.length + body.length;
const gz = gzipSync(Buffer.from(banner + body, 'utf8')).length;
const aliasRaw = aliasBanner.length + aliasBody.length;
const aliasGz = gzipSync(Buffer.from(aliasBanner + aliasBody, 'utf8')).length;
console.log(`✓ ${outFile.replace(pkgRoot + '/', '')}`);
console.log(`  ${rows.length} 个 canonical zone`);
console.log(`  ${(raw / 1024).toFixed(1)} KB 原始 · ${(gz / 1024).toFixed(1)} KB gzip`);
console.log(`✓ ${aliasFile.replace(pkgRoot + '/', '')}`);
console.log(`  ${allAliases.length} 个别名 · ${(aliasRaw / 1024).toFixed(1)} KB 原始 · ${(aliasGz / 1024).toFixed(1)} KB gzip`);
if (gz > 24 * 1024) {
  console.error(`✗ gzip ${(gz / 1024).toFixed(1)} KB 超过 24 KB 上限`);
  process.exit(1);
}
