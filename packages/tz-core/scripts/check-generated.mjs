#!/usr/bin/env node
/**
 * 校验三份生成产物来自**同一个 tzdb 版本**。
 *
 * 为什么需要这道闸：城市表（`gen-cities`）、时区表（`gen-zones`）与国家表
 * （`gen-countries`）是三个脚本生成的，各自读 `@vvo/tzdb`。如果只重跑了其中一个，
 * 另一份还停在旧版本，就会出现「城市表说 Asia/Shanghai 用旧规则、时区表说用新规则」
 * 这种分裂——而这种 bug 极难从页面上看出来。
 *
 * 所以：`pnpm gen` 一次跑三个脚本，`check:gen` 校验三者版本号一致。
 * CI 与构建前都跑一遍。
 *
 * 用法：`pnpm -F @world-clock/tz-core check:gen`
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const genDir = resolve(pkgRoot, 'src/generated');

/** 从产物文件里抠出版本号：`export const XXX_TZDB_VERSION = '2026f';` */
function versionOf(file, constName) {
  const src = readFileSync(resolve(genDir, file), 'utf8');
  const m = src.match(new RegExp(`export const ${constName} = '([^']+)'`));
  if (!m) throw new Error(`${file} 里找不到 ${constName}`);
  return m[1];
}

const cityVersion = versionOf('cities.ts', 'CITY_TZDB_VERSION');
const zoneVersion = versionOf('zones.ts', 'ZONE_TZDB_VERSION');
const countryVersion = versionOf('countries.ts', 'COUNTRY_TZDB_VERSION');

if (cityVersion !== zoneVersion || cityVersion !== countryVersion) {
  console.error(`✗ 产物版本不一致：`);
  console.error(`  cities.ts    → @vvo/tzdb@${cityVersion}`);
  console.error(`  zones.ts     → @vvo/tzdb@${zoneVersion}`);
  console.error(`  countries.ts → @vvo/tzdb@${countryVersion}`);
  console.error(`  跑 \`pnpm -F @world-clock/tz-core gen\` 让三者同步。`);
  process.exit(1);
}

// 别名表也要同版本：它引用的是 zones.ts 的元数据，版本不一致时映射会错位
const aliasSrc = readFileSync(resolve(genDir, 'zone-aliases.ts'), 'utf8');
if (!aliasSrc.includes(`@vvo/tzdb@${zoneVersion}`)) {
  console.error('✗ zone-aliases.ts 与 zones.ts 的 tzdb 版本不一致，重跑 gen。');
  process.exit(1);
}

console.log(`✓ 产物版本一致：@vvo/tzdb@${cityVersion}（cities + zones + aliases + countries）`);
