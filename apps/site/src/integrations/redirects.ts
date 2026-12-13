/**
 * 别名时区页的 301 重定向（ADR 0012 决策 3.1）。
 *
 * ## 为什么需要它
 *
 * IANA 有 101 个标识是**另一个时区的别名**（`Asia/Calcutta` ≡ `Asia/Kolkata`、
 * `Europe/Kiev` ≡ `Europe/Kyiv`……）。它们的偏移与夏令时规则在数学上完全相同，
 * 给它们各建一个页面只会产出 99% 相同的内容——教科书式的重复内容。
 *
 * 但别名的搜索价值是真的（「Calcutta time」「Kiev time」有人搜），
 * 所以用 **301 永久重定向**把流量引到 canonical 页，而不是丢掉。
 *
 * ## 为什么用 `_redirects` 文件而不是写 Worker 代码
 *
 * Cloudflare Workers Static Assets **原生支持** `public/_redirects`
 * （官方文档：每行 `[source] [destination] [code]`，默认 302、必须显式写 301；
 * 上限 2000 条静态规则 + 100 条动态规则）。
 *
 * 而本项目的部署纪律是「push main 即部署，不本地 `wrangler deploy`」——
 * 加 Worker 就等于引入一条新的部署路径与新的失败模式。
 *
 * ## 为什么在 integration 里生成，而不是提交一个 `_redirects` 文件
 *
 * 1. **不提交生成物**：`_redirects` 的内容完全由 tzdb 决定。提交它就意味着
 *    每次 tzdb 升级都要改一个 400 行的文件，而它没有任何人工内容——
 *    纯噪声的 diff。
 * 2. **不放在 `public/`**：`public/` 会被原样复制进 `dist/`，源目录因此会脏
 *    （每次构建都改一个入库文件）。这里直接在 `astro:build:done` 写进 `dist/`。
 * 3. **slug 规则单一真源**：本文件不自己实现 slug 推导，而是 import
 *    tz-core 的 `zoneAliasTable()`——那里用的就是时区页 `getStaticPaths`
 *    用的同一份映射。规则要是写两遍，迟早漂移（上一轮 `firstInstantOf`
 *    的教训：同一策略写两份，两个调用方各错一半）。
 *
 * ## 规则数
 *
 * 236 个别名 × 2 语 = 472 条，远在 2000 条上限内。脚本里会断言。
 */
import { writeFileSync } from 'node:fs';
import type { AstroIntegration } from 'astro';
import { zoneAliasTable } from '@world-clock/tz-core';

/** Cloudflare 官方上限：每个 `_redirects` 文件 2000 条静态规则。 */
const MAX_STATIC_RULES = 2000;

/**
 * Cloudflare 的动态规则上限：从第一条带占位符/通配符的规则起，后面的都算动态。
 * 通配规则必须排在全部静态规则之后，否则静态规则会被一并计入这 100 条。
 */
const MAX_DYNAMIC_RULES = 100;

/**
 * 城市 slug 的人工重定向（ADR 0017）。
 *
 * 城市粒度升级修正「zone 名字面城市优先」后，6 个曾经的代表城（人口 < 50 万、
 * 不进扩展表）退出了城市表——它们的页面随之消失，但 URL 可能已被搜索引擎收录。
 * 一条 301 把旧地址引到同 zone 新代表城页，比 404 诚实。
 *
 * 维护纪律：只在生成器修正代表城、且旧城不满足扩展表门槛时新增；重跑 check:dist
 * 会验证目标页存在。slug 规则本身单一真源在 tz-core `slug.ts`，此处只记历史 URL。
 */
const CITY_SLUG_REDIRECTS: readonly (readonly [from: string, to: string])[] = [
  ['reynosa', 'matamoros'], // America/Matamoros 代表城修正
  ['malakal', 'juba'], // Africa/Juba
  ['brikama', 'banjul'], // Africa/Banjul
  ['manzini', 'mbabane'], // Africa/Mbabane
  ['sevastapol', 'simferopol'], // Europe/Simferopol
];

/**
 * 国家页的人工重定向。
 *
 * 格陵兰（GL）原本因为「有 3 个时区」被算进国家名单——那是把丹麦的自治领地
 * 当成国家，用户直接指出是政治错误（2026-12-11）。剔除后 `/country/greenland/`
 * 会 404，而它多半已经被搜索引擎收录，所以 301 引到同一块土地上真正有内容的
 * 页面：努克（格陵兰首府、也是 America/Nuuk 的代表城）。
 *
 * 不引到 `/countries/`：那是索引页，用户搜「格陵兰 时间」要的是时间。
 */
const COUNTRY_SLUG_REDIRECTS: readonly (readonly [from: string, to: string])[] = [
  ['greenland', '/city/nuuk/'],
];

/** 每条重定向声明有 1000 字符上限。 */
const MAX_LINE_LENGTH = 1000;

export default function redirects(): AstroIntegration {
  return {
    name: 'world-clock:zone-redirects',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const pairs = zoneAliasTable();

        const rules: string[] = [];
        for (const [aliasSlug, canonicalSlug] of pairs) {
          // 两语各一条：英文默认站 `/zone/…`、中文站 `/zh/zone/…`
          rules.push(`/zone/${aliasSlug}/ /zone/${canonicalSlug}/ 301`);
          rules.push(`/zh/zone/${aliasSlug}/ /zh/zone/${canonicalSlug}/ 301`);
        }
        for (const [from, to] of CITY_SLUG_REDIRECTS) {
          rules.push(`/city/${from}/ /city/${to}/ 301`);
          rules.push(`/zh/city/${from}/ /zh/city/${to}/ 301`);
        }
        for (const [from, to] of COUNTRY_SLUG_REDIRECTS) {
          // to 写的是站内绝对路径（城市页），中英各一条
          rules.push(`/country/${from}/ ${to} 301`);
          rules.push(`/zh/country/${from}/ /zh${to} 301`);
        }

        /*
         * 旧英文前缀统一回到新的英文默认路径；中文改由 /zh 承载。
         *
         * 必须放在所有静态规则之后：Cloudflare 会把**第一条带占位符/通配符的规则
         * 及其后的每一条**都算作动态规则，而上限只有 100 条。`/en/*` 放前面会让
         * 后面 400 多条静态别名规则一起变成动态规则，部署报 100324。
         */
        rules.push('/en/ / 301');
        rules.push('/en/* /:splat 301');

        if (rules.length > MAX_STATIC_RULES) {
          logger.error(
            `重定向规则 ${rules.length} 条，超过 Cloudflare 的 ${MAX_STATIC_RULES} 条上限`,
          );
          throw new Error('重定向规则超出上限');
        }

        const firstDynamic = rules.findIndex((r) => /[:*]/.test(r));
        const dynamicCount = firstDynamic < 0 ? 0 : rules.length - firstDynamic;
        if (dynamicCount > MAX_DYNAMIC_RULES) {
          logger.error(
            `动态重定向规则 ${dynamicCount} 条，超过 Cloudflare 的 ${MAX_DYNAMIC_RULES} 条上限；` +
              '静态规则必须排在第一条通配规则之前',
          );
          throw new Error('动态重定向规则超出上限');
        }

        const tooLong = rules.filter((r) => r.length > MAX_LINE_LENGTH);
        if (tooLong.length > 0) {
          logger.error(`重定向规则里有 ${tooLong.length} 条超过 ${MAX_LINE_LENGTH} 字符`);
          throw new Error('重定向规则过长');
        }

        const header = [
          '# 自动生成，勿手改。改动请编辑 apps/site/src/integrations/redirects.ts。',
          '#',
          '# 别名时区标识 → canonical 时区页，301 永久重定向（ADR 0012 决策 3.1）。',
          '# 映射来源：tzdb 每个 zone 的 `group` 字段，不是手写的。',
          '#',
          '# 为什么要重定向而不是各建一页：别名与 canonical 的偏移与夏令时规则',
          '# 在数学上完全相同，各建一页就是产出 99% 相同的内容——纯重复内容。',
          '',
        ].join('\n');

        const body = `${header}${rules.join('\n')}\n`;

        // `dir` 是本次构建的输出目录（静态站即 `apps/site/dist`）。
        // `_redirects` 必须在**资产目录**里才会被 Workers 解析。
        const outFile = new URL('_redirects', dir);
        // Node 的 fs API 只认路径，不认 file: URL
        const filePath = decodeURIComponent(outFile.pathname);
        writeFileSync(filePath, body, 'utf8');

        logger.info(
          `已生成 _redirects：${pairs.length} 个时区别名 + ${CITY_SLUG_REDIRECTS.length} 条城市修正 + ${COUNTRY_SLUG_REDIRECTS.length} 条国家页修正 → ${rules.length} 条 301 规则`,
        );
      },
    },
  };
}
