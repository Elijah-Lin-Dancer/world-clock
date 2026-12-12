/**
 * `/clock/<slug>` 静态落地页的城市集合。
 *
 * 为什么不给 921 城全生成：每页都要把 ClockApp 的整棵 DOM 与城市数据写进 HTML，
 * 921×2 会把构建时间和产物体积推高一个量级，而长尾城市已经有 `/city/<slug>`
 * 承接「某地几点」的搜索意图。这里只取人口前 50，作为「打开就能看到两地时间」
 * 的静态入口；其余城市继续走 `/clock?city=<slug>`（有 JS 时同样可用）。
 */
import { allCities } from '@world-clock/tz-core/all-cities';

export const TOP_CLOCK_CITIES = 50;

export function topClockCities(lang: 'zh' | 'en') {
  return [...allCities({ locale: lang })]
    .sort((a, b) => b.population - a.population || a.slug.localeCompare(b.slug))
    .slice(0, TOP_CLOCK_CITIES);
}

const LANDING_SLUGS = new Set(topClockCities('zh').map((city) => city.slug));

/** 城市页 CTA 用：有静态落地页就直链，没有则保留 query 入口。 */
export function hasClockLanding(slug: string): boolean {
  return LANDING_SLUGS.has(slug);
}
