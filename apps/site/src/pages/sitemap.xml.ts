/**
 * sitemap.xml —— 静态端点，构建时生成。
 *
 * 为什么手写而不是用 `@astrojs/sitemap`：站点只有两种页面（首页、城市页），
 * 而每个城市页必须带**成对的 hreflang**（`/city/x` ↔ `/zh/city/x`），
 * 这正好是「比竞品多出来的那 610 个 URL 能被正确索引」的关键。手写 30 行，
 * 换来完全可控的输出，比装一个插件再跟它的默认行为搏斗便宜。
 */
import type { APIRoute } from 'astro';
import { allCitySlugs, allCountrySlugs, allZoneSlugs } from '@world-clock/tz-core';
// ADR 0017：城市条目要走全量入口（模块加载即注册扩展城），否则 sitemap 只有 309 城
import '@world-clock/tz-core/all-cities';
import { guideSlugs } from '../lib/guides';
import { topClockCities } from '../lib/clock-landing';
import { MEETING_PAIRS, pairHref } from '../lib/meeting-pairs';
import { CITY_GUIDES } from '../lib/city-guides';
import { SITE_URL } from '../config';

const abs = (path: string): string => new URL(path, SITE_URL).href;

export const GET: APIRoute = async () => {
  const rows: string[] = [];

  /** 英文是默认语言，放在根路径；中文统一在 /zh。 */
  const pair = (enPath: string, zhPath: string, priority: string, changefreq: string): void => {
    for (const path of [enPath, zhPath]) {
      rows.push(
        [
          '  <url>',
          `    <loc>${abs(path)}</loc>`,
          `    <xhtml:link rel="alternate" hreflang="zh-CN" href="${abs(zhPath)}"/>`,
          `    <xhtml:link rel="alternate" hreflang="en" href="${abs(enPath)}"/>`,
          `    <xhtml:link rel="alternate" hreflang="x-default" href="${abs(enPath)}"/>`,
          `    <changefreq>${changefreq}</changefreq>`,
          `    <priority>${priority}</priority>`,
          '  </url>',
        ].join('\n'),
      );
    }
  };

  // 路径一律带尾斜杠：Astro 输出的是 `/cities/index.html`，canonical 也是 `/cities/`。
  // 少一个斜杠，Cloudflare 会 301 一次 —— 622 条全 301 等于把抓取预算白送掉，
  // 而 Search Console 会把它报成「已提交的网址有重定向」。这一处最容易被忽略。
  pair('/', '/zh/', '1.0', 'hourly');
  // 关于页（ADR 0015）：支撑页，优先级低于索引页与内容页；内容稳定，不装作天天更新。
  pair('/about/', '/zh/about/', '0.5', 'monthly');
  // 工具页：换算器、会议规划器、时钟、此刻的地球。优先级高于支撑页，低于首页。
  pair('/converter/', '/zh/converter/', '0.7', 'monthly');
  pair('/meeting/', '/zh/meeting/', '0.7', 'monthly');
  // 城市对落地页：比工具主页低一点，但比城市页高——它们各自承接「A 与 B 开会」的长尾。
  for (const meetingPair of MEETING_PAIRS) {
    pair(pairHref(meetingPair, 'en'), pairHref(meetingPair, 'zh'), '0.65', 'monthly');
  }
  // 100 组城市对的总索引页：承接「时区会议走廊」的聚合搜索意图。
  pair('/meeting/pairs/', '/zh/meeting/pairs/', '0.65', 'monthly');
  pair('/clock/', '/zh/clock/', '0.7', 'monthly');
  // 前 50 城的静态时钟落地页：与 /clock/ 同一工具，但 URL 自带城市身份。
  for (const { slug } of topClockCities('en')) {
    pair(`/clock/${slug}/`, `/zh/clock/${slug}/`, '0.65', 'daily');
  }
  pair('/earth/', '/zh/earth/', '0.7', 'monthly');
  pair('/cities/', '/zh/cities/', '0.8', 'weekly');
  pair('/guides/', '/zh/guides/', '0.8', 'weekly');
  // 时区冷知识：内容页，优先级同指南但更新少。
  pair('/facts/', '/zh/facts/', '0.6', 'monthly');
  pair('/zones/', '/zh/zones/', '0.8', 'weekly');
  pair('/countries/', '/zh/countries/', '0.8', 'weekly');
  for (const { slug } of allCitySlugs()) {
    pair(`/city/${slug}/`, `/zh/city/${slug}/`, '0.6', 'daily');
  }

  /**
   * 时区页（ADR 0012）。
   *
   * `changefreq` 给 `weekly` 而不是 `daily`：时区页的**结构**是稳的
   * （偏移规则、夏令时切换日期、覆盖的城市），变的只有「现在几点」——
   * 那是页面上的一行数字，不是页面本身的变化。
   * 城市页也是 `daily`，但那是因为它的日出日落与昼夜状态确实逐日变化。
   *
   * 优先级比城市页略低（0.6 → 0.55）：城市页的搜索意图更主流
   * （「东京几点」比「Asia/Tokyo 时区」量大）。
   */
  for (const { slug } of allZoneSlugs()) {
    pair(`/zone/${slug}/`, `/zh/zone/${slug}/`, '0.55', 'weekly');
  }

  /**
   * 国家页（ADR 0013）。
   *
   * 优先级给 `0.6`（与城市页同档，高于时区页的 0.55）：
   * 「美国时间」这类查询的量级不比「东京几点」小，而国家页的内容
   * （跨区时间差）比时区页更接近用户真正要找的东西。
   *
   * `changefreq` 给 `weekly`：国家页的结构（境内时区、代表城市、夏令时概况）
   * 是稳的，变的只有「现在几点」——那是页面上的一行数字。
   */
  for (const { slug } of allCountrySlugs()) {
    pair(`/country/${slug}/`, `/zh/country/${slug}/`, '0.6', 'weekly');
  }

  /**
   * 指南页。
   *
   * `changefreq` 给的是 `daily` 而不是 `weekly`：正文里的场景表**每天都在变**
   * （「今天」的重叠窗口随日期推移，夏令时切换前后还会平移）。
   * 但**不写 `lastmod`**——构建时间每次都变，写上去等于告诉搜索引擎
   * 「这页昨天刚改过」，那是假的（ADR 0011 后果 2）。
   */
  const guideSlugsEn = await guideSlugs('en');
  for (const slug of guideSlugsEn) {
    pair(`/guides/${slug}/`, `/zh/guides/${slug}/`, '0.7', 'daily');
  }

  // 城市指南 Top 30（Phase 3 D）：每页有独立编辑内容与计算数据，给 0.7。
  pair('/city-guide/', '/zh/city-guide/', '0.7', 'monthly');
  for (const guide of CITY_GUIDES) {
    pair(`/city-guide/${guide.slug}/`, `/zh/city-guide/${guide.slug}/`, '0.7', 'monthly');
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...rows,
    '</urlset>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
