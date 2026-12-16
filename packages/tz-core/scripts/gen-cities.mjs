#!/usr/bin/env node
/**
 * 城市数据生成器：`@vvo/tzdb` × `city-timezones` × 人工资产 → `src/generated/cities.ts`。
 *
 * 为什么要生成而不是直接 import：
 * `@vvo/tzdb` 解包 335 KB、`city-timezones` 1.9 MB，**都不能进首屏**。
 * 首屏只需要「zone 名 + 城市名 + 国家码 + 坐标 + 人口 + 别名」，其余字段全部丢弃。
 *
 * 为什么产物要入库：
 * 构建要可复现。少一次 `pnpm install` 就少一个构建失败点，
 * 而且产物 diff 能让人一眼看到「这次加了哪个城市」，比翻依赖版本可靠。
 *
 * 用法：`pnpm -F @world-clock/tz-core gen:cities`
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const outFile = resolve(pkgRoot, 'src/generated/cities.ts');

const { rawTimeZones, tzdbVersion } = await import('@vvo/tzdb');
const ctMod = await import('city-timezones');
const cityMapping = ctMod.cityMapping ?? ctMod.default?.cityMapping ?? [];

const { ZH_CITY_NAMES } = await import('../data/zh-city-names.ts');
const { EN_CITY_NAMES } = await import('../data/en-city-names.ts');
const { PREFERRED_CITY, EXTRA_COORDS, EXTRA_ALIASES, SEARCH_ALIASES, NO_AUTO_ALIASES, FEATURED_ZONES, EXCLUDED_ZONES, CITY_POP_FLOOR, EXTENDED_CITY_ZH } =
  await import('../data/city-extras.ts');
const { CITY_ZH, CITY_NAME_FIX } = await import('../data/country-cities.ts');

/* ── 索引 city-timezones ──────────────────────────────── */

/** zone → 该 zone 下所有城市，按人口降序 */
const byZone = new Map();
for (const c of cityMapping) {
  if (!c.timezone) continue;
  const arr = byZone.get(c.timezone) ?? [];
  arr.push(c);
  byZone.set(c.timezone, arr);
}
for (const arr of byZone.values()) arr.sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0));

/** city-timezones 全量城市平铺（含非 canonical zone，后面按 producedZones 过滤） */
const allPoolCities = [...byZone.values()].flat();

/** 名字归一化，用于 PREFERRED_CITY 查表（'New Delhi' vs 'New Delhi'、'Yaounde' vs 'Yaoundé'） */
const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();

/* ── 组装 ─────────────────────────────────────────────── */

const excluded = new Set(EXCLUDED_ZONES);
const noAuto = new Set(NO_AUTO_ALIASES);
const rows = [];
const warnings = [];

for (const tz of rawTimeZones) {
  if (excluded.has(tz.name)) continue;

  const pool = byZone.get(tz.name) ?? [];
  const preferredName = PREFERRED_CITY[tz.name];
  const extra = EXTRA_COORDS[tz.name];

  let city = null;
  if (preferredName) {
    const want = norm(preferredName);
    city = pool.find((c) => norm(c.city) === want) ?? null;
    if (!city) warnings.push(`${tz.name}: 偏好城市 "${preferredName}" 在 city-timezones 里查不到`);
  }
  if (!city && pool.length > 0) {
    // zone 名字面城市优先（ADR 0017 扫描发现的一类数据 bug）：
    // Europe/Rome / Europe/Madrid / America/La_Paz 等 zone 名本身就是城市名，
    // 而 city-timezones 里 Milan/Barcelona/Santa Cruz 人口更大——按人口取代表城
    // 会产出「/city/barcelona/ 显示马德里」这种文不对题的页面。
    const tail = norm(tz.name.split('/').pop().replace(/_/g, ' '));
    city = pool.find((c) => norm(c.city) === tail) ?? pool[0];
  }

  // 坐标优先级：人工补充 > city-timezones > 无
  let lat = null;
  let lng = null;
  let pop = 0;

  if (extra) {
    lat = extra.lat;
    lng = extra.lng;
    pop = extra.pop;
  } else if (city) {
    lat = Math.round(city.lat * 1e4) / 1e4;
    lng = Math.round(city.lng * 1e4) / 1e4;
    pop = Math.round(city.pop ?? 0);
  }

  if (lat === null) {
    warnings.push(`${tz.name}: 无坐标，已跳过（补 EXTRA_COORDS 或加进 EXCLUDED_ZONES）`);
    continue;
  }

  // 城市名：人工补充表优先（那里有更准确的地名），否则用 city-timezones
  const cityName =
    EN_CITY_NAMES[tz.name] ??
    extra?.city ??
    city?.city ??
    tz.mainCities[0] ??
    tz.name.split('/').pop().replace(/_/g, ' ');

  // 别名：同城群自动别名 + 人工中文别名（EXTRA_ALIASES）+ 拼音/缩写（SEARCH_ALIASES）。
  // 手写别名**全量保留**（此前 slice(0,8) 把上海群 40 条中文别名静默截到 8 条，
  // 「无锡」「宁波」等搜不到——真 bug），自动别名补足到上限。
  const autoAliases = noAuto.has(tz.name)
    ? []
    : pool
        .slice(0, 5)
        .map((c) => c.city)
        .filter((n) => norm(n) !== norm(cityName));
  const manualAliases = [...(EXTRA_ALIASES[tz.name] ?? []), ...(SEARCH_ALIASES[tz.name] ?? [])];
  const aliases = [...new Set([...manualAliases, ...autoAliases])].slice(0, 64);

  rows.push({
    zone: tz.name,
    city: cityName,
    cc: tz.countryCode,
    lat,
    lng,
    pop,
    aliases,
    zh: ZH_CITY_NAMES[tz.name] ?? null,
  });
}

/* ── 扩展城市（ADR 0017 城市粒度升级） ────────────────── */

/** 中文名查找：`CC|原名` → 中文名，键按 norm 归一以容忍重音差异 */
const zhByCcName = new Map(
  Object.entries({ ...CITY_ZH, ...EXTENDED_CITY_ZH }).map(([k, v]) => {
    const [cc, ...rest] = k.split('|');
    return [`${cc}|${norm(rest.join('|'))}`, v];
  }),
);
const displayFix = new Map(
  Object.entries(CITY_NAME_FIX).map(([k, v]) => {
    const [cc, ...rest] = k.split('|');
    return [`${cc}|${norm(rest.join('|'))}`, v];
  }),
);

const featuredKey = new Set(rows.map((r) => `${r.zone}|${norm(r.city)}`));
const producedZones = new Set(rows.map((r) => r.zone));
const seenExt = new Set();
const extRows = [];

for (const c of allPoolCities) {
  if (!producedZones.has(c.timezone)) continue;
  if ((c.pop ?? 0) < CITY_POP_FLOOR) continue;
  const key = `${c.timezone}|${norm(c.city)}`;
  if (featuredKey.has(key) || seenExt.has(key)) continue;
  seenExt.add(key);

  // 显示名：通行写法修正（`Sao Paulo` → `São Paulo`），查找键仍是原名。
  // 字段名是 `iso2`（city-timezones 没有 countryCode 字段）。
  const cc = c.iso2 ?? '';
  const cityDisplay = displayFix.get(`${cc}|${norm(c.city)}`) ?? c.city;
  const zh = zhByCcName.get(`${cc}|${norm(c.city)}`) ?? '';

  extRows.push({
    zone: c.timezone,
    city: cityDisplay,
    cc,
    lat: Math.round(c.lat * 1e4) / 1e4,
    lng: Math.round(c.lng * 1e4) / 1e4,
    pop: Math.round(c.pop ?? 0),
    zh,
  });
}

extRows.sort((a, b) => b.pop - a.pop || (a.zone < b.zone ? -1 : a.zone > b.zone ? 1 : 0) || (a.city < b.city ? -1 : 1));

/* ── 校验 ─────────────────────────────────────────────── */

const produced = new Set(rows.map((r) => r.zone));
for (const z of FEATURED_ZONES) {
  if (!produced.has(z)) {
    console.error(`✗ FEATURED_ZONES 里的 ${z} 不在产物中`);
    process.exit(1);
  }
}

const orphans = Object.keys(ZH_CITY_NAMES).filter((z) => !produced.has(z));
if (orphans.length > 0) {
  console.error('✗ 中文名表里有 zone 不在产物中（拼写错误，或该 zone 被排除）：');
  for (const z of orphans) console.error(`   - ${z}`);
  process.exit(1);
}

if (rows.length < 250) {
  console.error(`✗ 产物只有 ${rows.length} 条，低于预期（应 ≥250），生成逻辑可能出错`);
  process.exit(1);
}

/* ── 输出 ─────────────────────────────────────────────── */

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

const lines = rows.map((r) => {
  const alt = r.aliases.join('|');
  return `['${esc(r.zone)}','${esc(r.city)}','${r.cc}',${r.lat},${r.lng},${r.pop},'${esc(alt)}','${esc(r.zh ?? '')}'],`;
});

const header = `/**
 * ⚠️ 自动生成，**勿手改**。改动请编辑 \`data/\` 下的源文件后重跑：
 *
 *     pnpm -F @world-clock/tz-core gen:cities
 *
 * 源：@vvo/tzdb@${tzdbVersion}（${rawTimeZones.length} zone，排除 ${EXCLUDED_ZONES.length}）
 *     city-timezones@${ctMod.default?.version ?? '1.3.4'}（${cityMapping.length} 城）
 *     人工资产：data/zh-city-names.ts / data/en-city-names.ts / data/city-extras.ts
 *
 * 结构（元组比对象省约 35% 体积，gzip 后差异很小但首屏字节就是字节）：
 *   [zone, 城市英文名, 国家码, 纬度, 经度, 人口, 别名（| 分隔）, 中文名（'' = 无）]
 *
 * 坐标为空字符串以外的所有数值均为静态地理数据，**不含任何 UTC 偏移**（铁律 3）。
 * 偏移一律由 \`Intl\` 在运行时计算，见 src/internal.ts。
 */

export type CityTuple = readonly [
  zone: string,
  city: string,
  countryCode: string,
  lat: number,
  lng: number,
  population: number,
  aliases: string,
  zh: string,
];

export const CITY_TZDB_VERSION = '${tzdbVersion}';

export const CITY_ROWS: readonly CityTuple[] = [
`;

const footer = `];

/** 首页推荐与地球最小点集，顺序即优先级（见 data/city-extras.ts 的 FEATURED_ZONES）。 */
export const FEATURED_ZONE_ORDER: readonly string[] = [
${FEATURED_ZONES.map((z) => `  '${z}',`).join('\n')}
];
`;
const code = header + lines.join('\n') + '\n' + footer;

/* ── 体积预算（先定义，core 与 full 共用） ─────────────── */

const FULL_GZIP_BUDGET_KB = 20;
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

/* ── core 产物 cities.ts ─────────────────────────────── */

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, code, 'utf8');

const rawBytes = Buffer.byteLength(code, 'utf8');
const gzBytes = gzipSync(code, { level: 9 }).length;

console.log(`✓ ${rows.length} 城（zone 代表城）→ ${outFile}`);
console.log(`  原始 ${kb(rawBytes)} / gzip ${kb(gzBytes)}（ADR 0003 目标 ≤ 20 KB gzip）`);

if (gzBytes > 20 * 1024) {
  console.error('✗ core 表超过 20 KB gzip 上限，需要裁剪别名或坐标精度');
  process.exit(1);
}

/* ── 扩展表产物 cities-full.ts ────────────────────────── */

const fullOutFile = resolve(pkgRoot, 'src/generated/cities-full.ts');

const fullHeader = `/**
 * ⚠️ 自动生成，**勿手改**。改动请编辑 \`data/\` 下的源文件后重跑：
 *
 *     pnpm -F @world-clock/tz-core gen:cities
 *
 * 扩展城市表（ADR 0017 城市粒度升级）：pop ≥ ${CITY_POP_FLOOR.toLocaleString('en')} 的城市，
 * **不含** 309 个 zone 代表城（那些在 cities.ts 里，两层在此互补、永不重叠）。
 *
 * 消费纪律：本文件**不许进首屏闭包** —— 构建期消费（城市页 / sitemap）没问题；
 * 客户端只允许在 picker 打开后 \`await import('@world-clock/tz-core/all-cities')\` 懒加载。
 * gzip 上限 ${FULL_GZIP_BUDGET_KB} KB。
 *
 * 结构：[zone, 城市显示名, 国家码, 纬度, 经度, 人口, 中文名（'' = 无，回退显示名）]
 * 与 cities.ts 不同：**无别名列**（扩展城靠英文名/中文名搜索，别名表会翻倍体积）。
 */

export type CityFullTuple = readonly [
  zone: string,
  city: string,
  countryCode: string,
  lat: number,
  lng: number,
  population: number,
  zh: string,
];

export const CITY_FULL_ROWS: readonly CityFullTuple[] = [
`;

const fullLines = extRows.map((r) => {
  return `['${esc(r.zone)}','${esc(r.city)}','${r.cc}',${r.lat},${r.lng},${r.pop},'${esc(r.zh)}'],`;
});

const fullCode =
  fullHeader +
  fullLines.join('\n') +
  `\n];\n\nexport const CITY_POP_FLOOR_USED = ${CITY_POP_FLOOR};\n`;

const fullGz = gzipSync(fullCode, { level: 9 }).length;

mkdirSync(dirname(fullOutFile), { recursive: true });
writeFileSync(fullOutFile, fullCode, 'utf8');

console.log(`✓ 扩展 ${extRows.length} 城（pop ≥ ${CITY_POP_FLOOR.toLocaleString('en')}）→ ${fullOutFile}`);
console.log(`  扩展表原始 ${kb(Buffer.byteLength(fullCode, 'utf8'))} / gzip ${kb(fullGz)}（上限 ${FULL_GZIP_BUDGET_KB} KB）`);

if (fullGz > FULL_GZIP_BUDGET_KB * 1024) {
  console.error(`✗ 扩展表超过 ${FULL_GZIP_BUDGET_KB} KB gzip 上限，提高 CITY_POP_FLOOR 或裁剪`);
  process.exit(1);
}

if (extRows.length < 400) {
  console.error(`✗ 扩展城只有 ${extRows.length} 座，低于预期（应 ≥400，pop≥50万 约 614），生成逻辑可能出错`);
  process.exit(1);
}

if (warnings.length > 0) {
  console.warn(`\n! ${warnings.length} 条提示：`);
  for (const w of warnings) console.warn(`   - ${w}`);
}

const missingZh = rows.filter((r) => !r.zh).length;
const extZh = extRows.filter((r) => r.zh !== '').length;
console.log(`  中文名覆盖：core ${rows.length - missingZh}/${rows.length}，扩展 ${extZh}/${extRows.length}，其余回退显示名`);
