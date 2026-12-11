#!/usr/bin/env node
/**
 * 国家数据生成器：`@vvo/tzdb` × `city-timezones` × 人工资产 → `src/generated/countries.ts`。
 *
 * 为什么需要这条旁路（ADR 0013 决策 3.2）：
 * 现有数据是「时区 → 城市」（`cities.ts`，每 zone 一条）与「时区 → 元数据」
 * （`zones.ts`），**缺「国家 → 时区 → 城市」这条聚合路径**。
 * 国家页要讲的正是「一个国家横跨几个时区、现在分别几点」，拿不到聚合就拼不出来。
 *
 * 为什么不动主线：
 * 这条旁路**只新增**产物，不改动 `cities.ts` / `zones.ts` / slug 规则 /
 * 城市页路由 / 地球点集 / sitemap 的城市条目。台账 #23 当初判断
 * 「要牵动五处」，实测下来并不成立（ADR 0013 第二节）。
 *
 * 四条铁律：
 * 1. **不含任何 UTC 偏移**（铁律 3）。偏移一律运行时问 `Intl`。
 * 2. **入选可复算**：多时区且境内有 ≥12 座带中文名城市的国家，按
 *    `city-timezones` 总人口降序取前 18，规则写死在本文件里，任何人重跑都得同一份名单。
 * 3. **不猜数据**：没有时区的城市直接丢弃（实测 48 条）；
 *    归一后仍属别国的时区由人工表定夺（实测 8 条，见 `data/country-cities.ts`）。
 * 4. **城市必须有中文名**：没给中文名的城市不进「主要城市」清单
 *    （宁可少一座，也不在中文页上显示英文地名）。
 *
 * **时区的代表城市不取自 `city-timezones`，而取自现有的 309 城市表**
 * （`src/generated/cities.ts`）。实测那 309 条**已覆盖本批 75 个时区**，
 * 且城市名与中文名都经过人工核对（`data/zh-city-names.ts` 等）。
 * 从 `city-timezones` 重建等于把已核对过的东西重做一遍，还会引入
 * `Shenyeng`（沈阳）、`Xian`（西安）、`Washington, D.C.` 这类错拼。
 *
 * 用法：`pnpm -F @world-clock/tz-core gen:countries`
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const outFile = resolve(pkgRoot, 'src/generated/countries.ts');

const { rawTimeZones, tzdbVersion } = await import('@vvo/tzdb');
const ctMod = await import('city-timezones');
const cityMapping = ctMod.cityMapping ?? ctMod.default?.cityMapping ?? [];

const { CITY_ZH, CITY_NAME_FIX, ZONE_FIX } = await import(
  '../data/country-cities.ts'
);
/** 属地 → 主权国。属地不是国家，不能进国家页名单（格陵兰属丹麦）。 */
const { SOVEREIGN_OF } = await import('../data/region-owner.ts');
/**
 * slug 规则从 `src/country-slug.ts` 导入，**不在这里复制一份**。
 *
 * 规则只有一份，所以「生成脚本改了规则但产物没重跑」这种漂移不可能发生；
 * `src/countries.ts` 在运行时还会校验产物里的 slug 等于现算结果。
 */
const { resolveCountrySlug } = await import('../src/country-slug.ts');
/** 现有 309 城市表 —— 提供每个时区的代表城市（名字/中文名/坐标都核对过）。 */
const { CITY_ROWS } = await import('../src/generated/cities.ts');

/**
 * 做国家页的数量。规则见 ADR 0013 决策 3.1（v3：17 国）。
 *
 * v2 的 18 国里含 **GL（格陵兰）**——把丹麦的自治领地当国家列出来是政治错误，
 * 用户直接指出后剔除。**不补位**：补齐要拿下一个合格国家顶上，
 * 但那会顺手把「属地算国家」的机会留给下一次，17 国是干净的。
 */
const COUNTRY_COUNT = 17;

/**
 * 入选的第二个硬门槛（v2，ADR 0013 决策 3.1 修订）：
 * 境内还要有 ≥12 座「带人工中文名 + 归属可解析」的城市，才能凑满主要城市清单。
 *
 * 为什么加这一条：一些多时区国家（南极 AQ、美属小岛 UM、法属波利尼西亚 PF、
 * 基里巴斯 KI、密克罗尼西亚 FM）在 `city-timezones` 里人口够大但城市记录极少
 * （PF/KI/FM 各只有 1 座），没有 12 座带中文名的城市可做清单。用这条**数据门槛**
 * 而不是人工黑名单来排除，规则才可复算——任何人重跑都得到同一份 18 国名单。
 */
const MIN_MAJOR_CITIES = 12;

/** 每国「主要城市」清单最多列几座。 */
const MAJOR_CITY_LIMIT = 12;

/* ── 别名 → canonical（复用 tzdb 的 group 字段，不重新实现）─────────── */

const canonicalSet = new Set(rawTimeZones.map((z) => z.name));
const aliasToCanonical = new Map();
for (const z of rawTimeZones) {
  for (const g of z.group) {
    if (g === z.name) continue;
    aliasToCanonical.set(g, z.name);
  }
}

/* ── 归组：国家码 → canonical zone 列表 ─────────────────────────── */

/**
 * tzdb 的 `countryCode` 是「这个时区归属哪个国家」的权威答案。
 * 一个 canonical zone 只有一个国家码（实测 317 个全部有值，无空串）。
 */
const zonesByCountry = new Map();
for (const z of rawTimeZones) {
  const cc = z.countryCode;
  if (!cc) continue;
  const list = zonesByCountry.get(cc) ?? [];
  list.push(z);
  zonesByCountry.set(cc, list);
}

/* ── 归组：国家码 → 人口汇总（city-timezones 口径）───────────────── */

/**
 * 人口用 `city-timezones` 的 `pop` 字段汇总。
 *
 * 这个口径是**估算值**（约 2015 年前后），所以它只用来**排序**——
 * 决定「多时区国家里哪 18 个先做」。**页面上不写人口数字**
 * （ADR 0013 第四节风险条），避免拿旧估算当事实说。
 */
const popByCountry = new Map();
for (const c of cityMapping) {
  if (!c.iso2) continue;
  popByCountry.set(c.iso2, (popByCountry.get(c.iso2) ?? 0) + (c.pop ?? 0));
}

/**
 * 候选池：境内 ≥2 个 canonical 时区的多时区国家，按人口降序。
 *
 * 为什么是「多时区」：单时区国家的内容与时区页重叠过高（ADR 0013 第 2.5 节），
 * 做成国家页就是重复内容。
 *
 * 从候选池到最终名单还要过一道「≥12 座带中文名城市」的数据门槛，
 * 那一步依赖 `resolveZone`，放在函数定义之后（见下方 selected）。
 */
const multiZone = [...zonesByCountry.entries()]
  // 属地不出国家页：格陵兰（GL）属丹麦、法罗群岛（FO）同理。
  // 它们仍出现在城市页与时区页，国家名显示成「丹麦（格陵兰）」。
  .filter(([cc]) => !SOVEREIGN_OF[cc])
  .filter(([, zones]) => zones.length >= 2)
  .map(([cc, zones]) => ({ cc, zones, population: popByCountry.get(cc) ?? 0 }))
  .sort((a, b) => b.population - a.population || (a.cc < b.cc ? -1 : 1));

/* ── 现有 309 城市表：zone → 代表城市 ───────────────────────────── */

/**
 * `CITY_ROWS` 的结构：[zone, city, countryCode, lat, lng, pop, aliases, zh]。
 *
 * 代表城市取「该 zone 在城市表里的那一条」——城市表本来就是每 zone 一条，
 * 城市名由 `PREFERRED_CITY` 人工指定（或取人口最大的那个），
 * 中文名由 `data/zh-city-names.ts` 人工核对。
 */
const anchorByZone = new Map();
for (const row of CITY_ROWS) {
  const [zone, city, , lat, lng, pop, , zh] = row;
  anchorByZone.set(zone, { zone, name: city, zh, lat, lng, pop });
}

/* ── 归一：city-timezones 的记录 → 该国的 canonical zone ─────────── */

/** 名字归一化，用于跨源匹配（`São Paulo` 与 `Sao Paulo` 要能对上）。 */
const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();

/**
 * 把一条 `city-timezones` 记录解析成「属于哪个 canonical zone」。
 *
 * 顺序很重要：
 * 1. **人工修正优先**——库里那几条错配（`Windsor` → 美国时区、智利的
 *    `Punta Arenas` → `America/Santiago` 等）归一化救不了，只能人工定夺。
 * 2. 其次查 canonical 集合。
 * 3. 再查别名表（`group` 字段，ADR 0012 已建立，236 个别名实测全可解析）。
 * 4. 都不行 → 丢弃（48 条无时区的记录走这条路）。
 */
function resolveZone(countryCode, record) {
  const fixed = ZONE_FIX[`${countryCode}|${record.city}`];
  if (fixed) return fixed;
  if (canonicalSet.has(record.timezone)) return record.timezone;
  return aliasToCanonical.get(record.timezone) ?? null;
}

/**
 * 一个国家能凑出几座「合格主要城市」：有人工中文名、时区可解析且仍属该国、
 * 去重后计数。与下面组装 majorCities 用的是同一套规则，这里只是先数一遍做门槛。
 */
function eligibleCityCount(cc, zoneNames) {
  const seen = new Set();
  for (const c of cityMapping) {
    if (c.iso2 !== cc || !c.timezone) continue;
    if (!CITY_ZH[`${cc}|${c.city}`]) continue;
    const z = resolveZone(cc, c);
    // zoneNames 就是该国的 canonical zone 集合，includes 已确保「z 仍属该国」
    if (!z || !zoneNames.includes(z)) continue;
    const key = `${z}|${norm(c.city)}`;
    if (seen.has(key)) continue;
    seen.add(key);
  }
  return seen.size;
}

/**
 * 最终名单：候选池里过「≥12 座合格城市」门槛的，按人口降序取前 COUNTRY_COUNT。
 *
 * 这条数据门槛取代人工黑名单：PF/KI/FM/AQ/UM 等城市记录太少的国家自动出局，
 * 任何人用同一份数据重跑都得到同一份名单（ADR 0013 决策 3.1 v2）。
 */
const qualified = multiZone.filter((m) =>
  eligibleCityCount(m.cc, m.zones.map((z) => z.name)) >= MIN_MAJOR_CITIES,
);
const selected = qualified.slice(0, COUNTRY_COUNT);

/* ── 组装 ──────────────────────────────────────────────────────── */

const rows = [];
const warnings = [];

for (const country of selected) {
  const { cc, zones } = country;
  const zoneNames = zones.map((z) => z.name).sort();

  /** 该国各时区的代表城市（来自 309 城市表）。 */
  const anchors = [];
  for (const zone of zoneNames) {
    const anchor = anchorByZone.get(zone);
    if (!anchor) {
      // 309 城市表没覆盖这个时区（实测本批 75 个时区全部被覆盖，
      // 所以这条是兜底告警而不是常规路径）。时区仍然要出现在页面上，
      // 只是没有代表城市可显示。
      warnings.push(`${cc} / ${zone}: 现有城市表没有这个时区的代表城市`);
      anchors.push(null);
      continue;
    }
    anchors.push(anchor);
  }

  /** 该国的「主要城市」：人口前列且有人工中文名的城市。 */
  const majorCities = [];
  const seen = new Set();
  const pool = cityMapping
    .filter((c) => c.iso2 === cc && c.timezone)
    .sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0));

  for (const c of pool) {
    if (majorCities.length >= MAJOR_CITY_LIMIT) break;
    const zh = CITY_ZH[`${cc}|${c.city}`];
    if (!zh) continue;
    const zone = resolveZone(cc, c);
    if (!zone) continue;
    // 归一后必须仍属该国，否则是数据源错配（人工表已处理剩下的）
    const owner = rawTimeZones.find((z) => z.name === zone)?.countryCode;
    if (owner !== cc) continue;
    if (!zoneNames.includes(zone)) continue;
    // 同一座城在库里有多条记录（实测 ID 的 `Bandar Lampung` 有两条），
    // 只保留人口最大的那条。
    const key = `${zone}|${norm(c.city)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    majorCities.push({
      name: CITY_NAME_FIX[`${cc}|${c.city}`] ?? c.city,
      zh,
      zone,
      lat: Math.round(c.lat * 1e4) / 1e4,
      lng: Math.round(c.lng * 1e4) / 1e4,
      pop: Math.round(c.pop ?? 0),
    });
  }

  // 代表时区：人口最大城市所在的时区（页面大时钟用它）
  const biggest = majorCities.reduce((best, c) => (c.pop > (best?.pop ?? -1) ? c : best), null);
  if (!biggest) {
    throw new Error(`${cc}: 没有任何带中文名的城市，无法确定代表时区`);
  }

  rows.push({
    cc,
    name: zones[0].countryName,
    slug: resolveCountrySlug(cc, zones[0].countryName),
    zones: zoneNames,
    primaryZone: biggest.zone,
    anchors: anchors.map((a) => (a ? [a.name, a.zh, a.lat, a.lng, a.pop] : null)),
    cities: majorCities,
    population: country.population,
  });
}

/* ── slug ──────────────────────────────────────────────────────── */

/**
 * 国家英文名 → URL slug。
 *
 * 规则实现在 `src/country-slug.ts`（见上面的 import 说明），此处不重复定义。
 */

/* ── 自检 ──────────────────────────────────────────────────────── */

if (rows.length !== COUNTRY_COUNT) {
  throw new Error(`国家数 ${rows.length}，应为 ${COUNTRY_COUNT}`);
}

const slugSeen = new Map();
for (const r of rows) {
  if (!r.slug) throw new Error(`${r.cc}: slug 为空`);
  const prev = slugSeen.get(r.slug);
  if (prev) throw new Error(`国家 slug 冲突：${prev} 与 ${r.cc} 都推出 ${r.slug}`);
  slugSeen.set(r.slug, r.cc);
}

// 名单必须与 ADR 0013 决策 3.1 一致。名单变了要改 ADR，不是改这个数组。
const EXPECTED = [
  'CN', 'US', 'BR', 'RU', 'MX', 'ID', 'CA', 'AU', 'UA', 'ES', 'CD', 'CL',
  'EC', 'PT', 'NZ', 'MN', 'PG',
];
const actual = rows.map((r) => r.cc);
if (actual.join(',') !== EXPECTED.join(',')) {
  throw new Error(
    `国家名单与 ADR 0013 不一致。\n  期望：${EXPECTED.join(',')}\n  实际：${actual.join(',')}\n` +
      '  若人口数据变化导致名单变了，先更新 ADR 再改这里。',
  );
}

// 每个城市都必须有 zone、中文名，且 zone 必须属于该国
for (const r of rows) {
  const own = new Set(r.zones);
  for (const c of r.cities) {
    if (!c.zone) throw new Error(`${r.cc}/${c.name}: zone 为空`);
    if (!own.has(c.zone)) throw new Error(`${r.cc}/${c.name}: zone ${c.zone} 不属于该国`);
    if (!c.zh) throw new Error(`${r.cc}/${c.name}: 没有中文名`);
  }
  // 代表时区必须属于该国
  if (!own.has(r.primaryZone)) throw new Error(`${r.cc}: 代表时区 ${r.primaryZone} 不属于该国`);
  // 每个时区都要有代表城市（本批 75 个时区实测全覆盖，缺一个就是回归）
  for (const [index, zone] of r.zones.entries()) {
    const anchor = r.anchors[index];
    if (!anchor) throw new Error(`${r.cc}: 时区 ${zone} 没有代表城市`);
    if (!anchor[1]) throw new Error(`${r.cc}: 时区 ${zone} 的代表城市 ${anchor[0]} 没有中文名`);
  }
}

// 有坐标的城市必须落在合法范围内
for (const r of rows) {
  const all = [...r.cities.map((c) => [c.name, c.lat, c.lng]), ...r.anchors.map((a) => [a[0], a[2], a[3]])];
  for (const [name, lat, lng] of all) {
    if (lat === 0 && lng === 0) continue;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Error(`${r.cc}/${name}: 坐标越界 ${lat},${lng}`);
    }
  }
}

/* ── 输出 ──────────────────────────────────────────────────────── */

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

const lines = rows.map((r) => {
  const anchors = r.anchors
    .map((a) => (a ? `['${esc(a[0])}','${esc(a[1])}',${a[2]},${a[3]},${a[4]}]` : 'null'))
    .join(',');
  const cities = r.cities
    .map((c) => `['${esc(c.name)}','${esc(c.zh)}','${esc(c.zone)}',${c.lat},${c.lng},${c.pop}]`)
    .join(',');
  return `  ['${esc(r.cc)}','${esc(r.name)}','${esc(r.slug)}','${esc(r.primaryZone)}','${esc(r.zones.join('|'))}',[${anchors}],[${cities}]],`;
});

const code = `/**
 * ⚠️ 自动生成，**勿手改**。改动请编辑 \`scripts/gen-countries.mjs\` 后重跑：
 *
 *     pnpm -F @world-clock/tz-core gen:countries
 *
 * 源：@vvo/tzdb@${tzdbVersion}（${rawTimeZones.length} zone） × city-timezones@${ctMod.default?.version ?? '1.3.4'}（${cityMapping.length} 城）
 * 规则：多时区且境内有 ≥12 座带中文名城市的国家，按 city-timezones 总人口降序取前 ${COUNTRY_COUNT}（ADR 0013 决策 3.1 v3，排除属地）
 * 人工资产：data/country-cities.ts（时区错配修正 / 中文名 / 显示名修正）
 * 代表城市：取自现有 309 城市表（\`src/generated/cities.ts\`），不另行重建
 *
 * 结构（元组比对象省体积）：
 *   [国家码, 英文名, slug, 代表时区, 时区列表(|分隔), 各时区代表城市, 主要城市]
 *   代表城市元组：[显示名, 中文名, 纬度, 经度, 人口]，与「时区列表」**按位对齐**
 *   主要城市元组：[显示名, 中文名, IANA 标识, 纬度, 经度, 人口]
 *
 * 坐标与人口取自 city-timezones（约 2015 年前后的估算），页面**不展示人口数字**，
 * 只用来排序与做「哪个时区是代表时区」的判断。
 *
 * **不含任何 UTC 偏移**（铁律 3）。偏移一律由 \`Intl\` 在运行时计算。
 */

export type CountryAnchorTuple = readonly [
  name: string,
  zh: string,
  lat: number,
  lng: number,
  population: number,
];

export type CountryCityTuple = readonly [
  name: string,
  zh: string,
  zone: string,
  lat: number,
  lng: number,
  population: number,
];

export type CountryTuple = readonly [
  countryCode: string,
  name: string,
  slug: string,
  primaryZone: string,
  zones: string,
  anchors: readonly CountryAnchorTuple[],
  cities: readonly CountryCityTuple[],
];

export const COUNTRY_TZDB_VERSION = '${tzdbVersion}';

export const COUNTRY_ROWS: readonly CountryTuple[] = [
${lines.join('\n')}
];
`;

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, code, 'utf8');

const gz = gzipSync(Buffer.from(code, 'utf8'), { level: 9 }).length;
const totalZones = rows.reduce((s, r) => s + r.zones.length, 0);
const totalCities = rows.reduce((s, r) => s + r.cities.length, 0);

console.log(`✓ ${rows.length} 个国家 → ${outFile.replace(pkgRoot + '/', '')}`);
console.log(`  ${totalZones} 个时区 · ${totalCities} 座主要城市`);
console.log(`  gzip ${(gz / 1024).toFixed(1)} KB`);

if (gz > 24 * 1024) {
  console.error('✗ 超过 24 KB gzip 上限');
  process.exit(1);
}

if (warnings.length > 0) {
  console.warn(`\n! ${warnings.length} 条提示：`);
  for (const w of warnings) console.warn(`   - ${w}`);
}
