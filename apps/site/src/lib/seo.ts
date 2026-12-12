/**
 * 结构化数据（JSON-LD）与分享卡的**唯一出口**。
 *
 * 为什么集中在 lib 而不是写进各页模板：`@id` 必须全站唯一且能互相引用
 * （WebPage.isPartOf → WebSite，WebPage.about → City），一旦各页各写一套，
 * 迟早出现两个 `#website` 或悬空引用。而 Google 对悬空引用的处理是**整段忽略**，
 * 不会告诉你哪里错了 —— 这种错只能靠「只有一个地方能生成它」来避免。
 *
 * 三条自我约束：
 * 1. **只写页面上真实存在的信息**。不给 City 编造人口、不给 WebApplication 编评分——
 *    结构化数据造假被抓的代价是全站降权，而「多一个字段」并不会让排名更好。
 * 2. **不写 `@context` 在节点里**，只有最外层图写一次。
 * 3. **文本必须与页面可见文本一致**（FAQ 尤其如此）：参数从字典取，与组件同源。
 */
import { countryDisplayName, listCities, sovereignCodeOf, zoneSlug } from '@world-clock/tz-core';
import { allCities } from '@world-clock/tz-core/all-cities';
import { SITE_URL } from '../config';
import { htmlLang, t, tf, type Lang } from '../i18n/ui';
import type { CityPageModel } from './city-page';
import type { CountryPageModel } from './country-page';
import type { ZonePageModel } from './zone-page';

export type LdNode = Record<string, unknown>;

const abs = (path: string): string => new URL(path, SITE_URL).href;
const ORIGIN = new URL(SITE_URL).origin;

/** 全站唯一的 WebSite 标识，所有页面都指向它。 */
const WEBSITE_ID = `${ORIGIN}/#website`;

/** 首页地址：默认语言无前缀（ADR 0002）。 */
const homePath = (lang: Lang): string => (lang === 'zh' ? '/' : '/en/');

function webSite(lang: Lang): LdNode {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    url: abs(homePath(lang)),
    name: t(lang, 'site.title'),
    description: t(lang, 'site.description'),
    inLanguage: htmlLang(lang),
  };
}

interface PageArgs {
  readonly lang: Lang;
  readonly url: string;
  readonly title: string;
  readonly description: string;
  /** 页面主体类型，默认 WebPage；首页用 WebApplication（它是个工具，不是一篇文章） */
  readonly type?: 'WebPage' | 'WebApplication' | 'CollectionPage';
  /** WebPage.about 指向的节点 @id */
  readonly aboutId?: string;
  /** 面包屑 @id */
  readonly breadcrumbId?: string;
  /** WebApplication 专用 */
  readonly app?: { category: string; requirements: string };
}

function webPage(args: PageArgs): LdNode {
  const { lang, url, title, description, type = 'WebPage' } = args;
  const node: LdNode = {
    '@type': type,
    '@id': `${abs(url)}#page`,
    url: abs(url),
    name: title,
    description,
    isPartOf: { '@id': WEBSITE_ID },
    inLanguage: htmlLang(lang),
  };
  if (args.aboutId) node.about = { '@id': args.aboutId };
  if (args.breadcrumbId) node.breadcrumb = { '@id': args.breadcrumbId };
  if (type === 'WebApplication' && args.app) {
    node.applicationCategory = args.app.category;
    node.operatingSystem = 'Any';
    node.browserRequirements = args.app.requirements;
    // 免费工具：价格是事实，不是营销。不写 aggregateRating —— 没有真实评分。
    node.offers = { '@type': 'Offer', price: '0', priceCurrency: 'USD' };
  }
  return node;
}

/**
 * 城市页的 City 节点。
 *
 * 用 `City`（Place 子类）而不是泛泛的 `Place`：它表达的正是「这是一个城市」，
 * 且 Google 的实体消歧对 City 有明确处理。`addressCountry` 必须是 ISO 代码，
 * 所以模型里保留 `countryCode`，展示用的 `country` 是本地化名字，两者不能混。
 *
 * `name` 取**当前语言**的名字：结构化数据的 name 要和页面上那行大字一致，
 * 否则等于用两套说法描述同一个实体（Google 会把这种不一致当成低质量信号）。
 * 另一种语言的名字退到 `alternateName`，不丢。
 */
export function cityNode(model: CityPageModel, lang: Lang): LdNode {
  return {
    '@type': 'City',
    '@id': `${abs(`/city/${model.slug}/`)}#place`,
    name: model.city,
    alternateName: model.city === model.cityEn ? undefined : model.cityEn,
    // 属地不冒充国家：努克的 addressCountry 是 DK 而不是 GL，
    // containedInPlace 也只写主权国名字（页面上的「丹麦（格陵兰）」是展示层的叫法）。
    address: { '@type': 'PostalAddress', addressCountry: sovereignCodeOf(model.countryCode) },
    geo: { '@type': 'GeoCoordinates', latitude: model.lat, longitude: model.lng },
    containedInPlace: {
      '@type': 'Country',
      name: countryDisplayName(sovereignCodeOf(model.countryCode), lang),
    },
  };
}

/** 面包屑：从首页到当前页，位置从 1 开始。 */
export function breadcrumb(
  url: string,
  items: readonly { readonly name: string; readonly path: string }[],
): LdNode {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${abs(url)}#breadcrumb`,
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: abs(item.path),
    })),
  };
}

/**
 * FAQPage。
 *
 * 硬规矩：每一条问答都必须在页面上**看得见**。Google 明确说只给「页面上没有的内容」
 * 标 FAQ 属于垃圾结构化数据；所以这里的条目来自 `lib/faq.ts`，与 FAQ 组件同一份数据。
 */
export function faqPage(url: string, items: readonly { readonly q: string; readonly a: string }[]): LdNode {
  return {
    '@type': 'FAQPage',
    '@id': `${abs(url)}#faq`,
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
}

/** 图：把节点装进 `@graph`，外层只写一次 `@context`。 */
export function graph(nodes: readonly LdNode[]): string {
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': nodes });
}

/**
 * 首页 / 工具页：WebSite + WebApplication + FAQPage。
 *
 * FAQ 节点只给**页面上真的渲染了 FaqSection** 的工具页（如 `/clock`）。
 * 首页是地球入口，没有可见 FAQ，所以用 `appGraph`，不挂 FAQPage ——
 * 结构化数据不能标注用户看不见的问答。
 */
export function toolGraph(args: { lang: Lang; url: string; title: string; description: string }): string {
  return graph([
    webSite(args.lang),
    webPage({
      ...args,
      type: 'WebApplication',
      app: {
        category: 'UtilitiesApplication',
        requirements: t(args.lang, 'footer.built'),
      },
    }),
    faqPage(args.url, faqItems(args.lang)),
  ]);
}

/** 只有文字、没有额外交互的页：WebSite + WebPage。 */
export function plainGraph(args: { lang: Lang; url: string; title: string; description: string }): string {
  return graph([webSite(args.lang), webPage({ ...args, type: 'WebPage' })]);
}

/**
 * 工具页但页面上**没有 FAQ** 的版本：WebSite + WebApplication。
 *
 * 与 `toolGraph` 的区别：后者会附带 FAQPage 节点，而 FAQPage 硬规矩是
 * 「每条问答都必须在页面上可见」。换算器 / 会议规划器这类新工具页没有 FAQ
 * 组件，就不能挂 FAQPage——否则等于给搜索引擎标注页面上看不见的内容。
 */
export function appGraph(args: { lang: Lang; url: string; title: string; description: string }): string {
  return graph([
    webSite(args.lang),
    webPage({
      ...args,
      type: 'WebApplication',
      app: { category: 'UtilitiesApplication', requirements: t(args.lang, 'footer.built') },
    }),
  ]);
}

/** 城市页：WebSite + WebPage(about→City) + City + Breadcrumb。 */
export function cityGraph(args: {
  lang: Lang;
  url: string;
  title: string;
  description: string;
  model: CityPageModel;
}): string {
  const placeId = `${abs(args.url)}#place`;
  const crumbId = `${abs(args.url)}#breadcrumb`;
  return graph([
    webSite(args.lang),
    webPage({ ...args, type: 'WebPage', aboutId: placeId, breadcrumbId: crumbId }),
    { ...cityNode(args.model, args.lang), '@id': placeId },
    breadcrumb(args.url, [
      { name: t(args.lang, 'site.title'), path: homePath(args.lang) },
      { name: t(args.lang, 'citypage.crumbCities'), path: args.lang === 'zh' ? '/cities/' : '/en/cities/' },
      { name: args.model.city, path: args.url },
    ]),
  ]);
}

/**
 * 时区页：WebSite + WebPage(about→DefinedTerm) + DefinedTerm + Breadcrumb。
 *
 * 为什么用 `DefinedTerm` 而不是 `TimeZone`：**schema.org 没有 `TimeZone` 类型**
 * （实测确认——网上叫 TimeZone 的都是各家 API 的类型，不是 schema.org 词汇表里的）。
 * 时区的语义是「一个有正式定义与标识的术语」，`DefinedTerm` 正好对得上：
 * - `name` = IANA 标识（时区的正式名称）
 * - `termCode` = IANA 标识（同一个东西，两处都写以便不同消费方都能取到）
 * - `alternateName` = 其他指向它的标识（别名），这些别名 301 到本页
 * - `inDefinedTermSet` = 全部时区（`/zones/`），即「时区这个词表」
 *
 * 与城市页用 `City` 的区别：时区不是地点，没有 `geo`、没有 `addressCountry`，
 * 硬塞 `Place` 会让搜索引擎以为它在讲一个城市——那是错的事实。
 */
export function zoneGraph(args: {
  lang: Lang;
  url: string;
  title: string;
  description: string;
  model: ZonePageModel;
}): string {
  const termId = `${abs(args.url)}#term`;
  const crumbId = `${abs(args.url)}#breadcrumb`;
  const setId = `${abs(args.lang === 'zh' ? '/zones/' : '/en/zones/')}#termset`;
  return graph([
    webSite(args.lang),
    webPage({ ...args, type: 'WebPage', aboutId: termId, breadcrumbId: crumbId }),
    {
      '@type': 'DefinedTerm',
      '@id': termId,
      name: args.model.zone,
      termCode: args.model.zone,
      alternateName: args.model.aliases.length > 0 ? args.model.aliases : undefined,
      description: args.description,
      url: abs(args.url),
      inDefinedTermSet: { '@id': setId },
    },
    {
      '@type': 'DefinedTermSet',
      '@id': setId,
      name: t(args.lang, 'zonepage.indexTitle'),
      url: abs(args.lang === 'zh' ? '/zones/' : '/en/zones/'),
      inLanguage: htmlLang(args.lang),
    },
    breadcrumb(args.url, [
      { name: t(args.lang, 'site.title'), path: homePath(args.lang) },
      { name: t(args.lang, 'zonepage.crumb'), path: args.lang === 'zh' ? '/zones/' : '/en/zones/' },
      { name: args.model.zone, path: args.url },
    ]),
  ]);
}

/**
 * 国家页：WebSite + WebPage(about→Country) + Country + DefinedTermSet + Breadcrumb。
 *
 * 为什么用 `Country`（Place 子类）而时区页用 `DefinedTerm`：
 * 国家**是**地点，塞 `Place` 是对的事实；时区不是地点，硬塞 `Place` 是错的事实。
 * 同一个站点里两种主语用两种类型，是 ADR 0013 决策 3.5 的要求。
 *
 * 该国覆盖的时区用 `DefinedTerm` 表达，并归入一个 `DefinedTermSet`——
 * 与时区页的时区词表是**两个不同的词表**（一个是「时区这个词表」，
 * 一个是「这个国家覆盖的时区集合」），`@id` 各不相同。
 *
 * `geo` 只写**代表城市**的坐标，不写国家的中心点：
 * 国家没有单一中心点，编一个出来就是编数据（铁律 1）。
 * `addressCountry` 用 ISO 代码，展示用的名字退到 `name`（本地化），
 * 两者不能混——`addressCountry` 必须是 `CN` 这样的代码。
 */
export function countryGraph(args: {
  lang: Lang;
  url: string;
  title: string;
  description: string;
  model: CountryPageModel;
}): string {
  const placeId = `${abs(args.url)}#place`;
  const crumbId = `${abs(args.url)}#breadcrumb`;
  const setId = `${abs(args.url)}#termset`;
  const anchor = args.model.zones.find((z) => z.zone === args.model.primaryZone);
  return graph([
    webSite(args.lang),
    webPage({ ...args, type: 'WebPage', aboutId: placeId, breadcrumbId: crumbId }),
    {
      '@type': 'Country',
      '@id': placeId,
      name: args.model.country,
      alternateName: args.model.country === args.model.countryEn ? undefined : args.model.countryEn,
      address: { '@type': 'PostalAddress', addressCountry: args.model.countryCode },
      geo: anchor
        ? {
            '@type': 'GeoCoordinates',
            latitude: anchor.lat,
            longitude: anchor.lng,
          }
        : undefined,
    },
    {
      '@type': 'DefinedTermSet',
      '@id': setId,
      name: args.model.country,
      url: abs(args.url),
      inLanguage: htmlLang(args.lang),
      hasDefinedTerm: args.model.zones.map((z) => ({
        '@type': 'DefinedTerm',
        '@id': `${abs(args.url)}#zone-${zoneSlug(z.zone)}`,
        name: z.zone,
        termCode: z.zone,
        url: abs(`${args.lang === 'zh' ? '' : '/en'}/zone/${zoneSlug(z.zone)}/`),
      })),
    },
    breadcrumb(args.url, [
      { name: t(args.lang, 'site.title'), path: homePath(args.lang) },
      { name: t(args.lang, 'countrypage.crumb'), path: args.lang === 'zh' ? '/countries/' : '/en/countries/' },
      { name: args.model.country, path: args.url },
    ]),
  ]);
}

/** 索引页 / 其他内容页：WebSite + CollectionPage（+ 可选 Breadcrumb）。 */export function collectionGraph(args: {
  lang: Lang;
  url: string;
  title: string;
  description: string;
  crumbs?: readonly { readonly name: string; readonly path: string }[];
}): string {
  const crumbId = args.crumbs?.length ? `${abs(args.url)}#breadcrumb` : undefined;
  const nodes: LdNode[] = [
    webSite(args.lang),
    webPage({ ...args, type: 'CollectionPage', breadcrumbId: crumbId }),
  ];
  if (crumbId && args.crumbs) nodes.push(breadcrumb(args.url, args.crumbs));
  return graph(nodes);
}

/**
 * 指南页：WebSite + Article + Breadcrumb（+ 可选 FAQPage）。
 *
 * 为什么用 `Article` 而不是 `WebPage`：它是内容页，Google 对文章类页面认这个类型。
 *
 * 三条自我约束（ADR 0009）：
 * 1. **只写页面上真实存在的信息**。`author` 指向站点本身（`Organization`），
 *    不编造作者姓名——虚构作者会被判为低质量。
 * 2. **`datePublished` 用 frontmatter 里的手写日期**，不写构建时间。
 *    构建时间每次都变，会让页面在搜索引擎眼里「每天更新一次」。
 * 3. **FAQ 若出现，必须在页面上看得见**。这里的条目来自 frontmatter 的 `faq`，
 *    与页面上渲染的 `<FaqSection>` 同一份数据，不是两处各写一遍。
 */
export function articleGraph(args: {
  lang: Lang;
  url: string;
  title: string;
  description: string;
  /** 'YYYY-MM-DD'，来自 frontmatter */
  published: string;
  /** 页面顶部的分类标签 */
  category: string;
  faq: readonly { readonly q: string; readonly a: string }[];
}): string {
  const crumbId = `${abs(args.url)}#breadcrumb`;
  const nodes: LdNode[] = [
    webSite(args.lang),
    {
      '@type': 'Article',
      '@id': `${abs(args.url)}#article`,
      url: abs(args.url),
      headline: args.title,
      description: args.description,
      inLanguage: htmlLang(args.lang),
      datePublished: args.published,
      articleSection: args.category,
      isPartOf: { '@id': WEBSITE_ID },
      breadcrumb: { '@id': crumbId },
      author: { '@id': `${ORIGIN}/#organization` },
      publisher: { '@id': `${ORIGIN}/#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${ORIGIN}/#organization`,
      name: t(args.lang, 'site.title'),
      url: abs(homePath(args.lang)),
    },
    breadcrumb(args.url, [
      { name: t(args.lang, 'site.title'), path: homePath(args.lang) },
      { name: t(args.lang, 'guide.crumb'), path: args.lang === 'zh' ? '/guides/' : '/en/guides/' },
      { name: args.title, path: args.url },
    ]),
  ];
  if (args.faq.length > 0) nodes.push(faqPage(args.url, args.faq));
  return graph(nodes);
}

/** 双语同时声明的 og:locale。 */
export function ogLocale(lang: Lang): { self: string; other: string } {
  return lang === 'zh' ? { self: 'zh_CN', other: 'en_US' } : { self: 'en_US', other: 'zh_CN' };
}

/** FAQ 条目：文案来自字典，城市数从城市表取 —— 不写字面量 309。 */
export function faqItems(lang: Lang): readonly { q: string; a: string }[] {
  const n = allCities().length; // ADR 0017：全量城市数（923），不再写 309
  const pairs = [
    ['faq.q1', 'faq.a1'],
    ['faq.q2', 'faq.a2'],
    ['faq.q3', 'faq.a3'],
    ['faq.q4', 'faq.a4'],
    ['faq.q5', 'faq.a5'],
  ] as const;
  return pairs.map(([q, a]) => ({
    q: tf(lang, q, { n }),
    a: tf(lang, a, { n }),
  }));
}
