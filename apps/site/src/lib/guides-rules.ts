/**
 * 指南内容层的**纯逻辑**部分（不依赖 `astro:content`）。
 *
 * 为什么拆开：`astro:content` 是**构建期虚拟模块**，在 vitest 里没有对应实现，
 * 直接 import 会抛「Cannot find package 'astro:content'」。
 * 而指南最该被钉死的约束（slug 两语对应、title 唯一、英文无 CJK）全是
 * **纯函数**能判的——过滤、排序、配对、唯一性检查都不需要 Astro 运行时。
 *
 * 于是：
 * - `guides.ts` 负责「从 Astro 拿集合」+ 调用这里的纯函数
 * - `guides-rules.ts`（本文件）负责规则本身，**测试直接测它**
 *
 * 两边共用同一份规则实现，所以「测试测的」与「构建跑的」不会分叉。
 */
import { t, tf, type Lang } from '../i18n/ui';

export interface GuideEntry {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly category: string;
  readonly published: string;
  readonly relatedCities: readonly string[];
  readonly faq: readonly { readonly q: string; readonly a: string }[];
}

/** 一篇指南的最小数据形状。内容集合的条目与测试读出来的条目都满足它。 */
export interface GuideLike {
  readonly id: string;
  readonly data: {
    readonly slug: string;
    readonly title: string;
    readonly description: string;
    readonly lang: 'zh' | 'en';
    readonly category: string;
    readonly published: string;
    readonly relatedCities: readonly string[];
    readonly faq: readonly { readonly q: string; readonly a: string }[];
  };
}

/**
 * 全部指南，按 slug 排序。
 *
 * 为什么排序：内容集合的返回顺序取决于 glob 的遍历顺序，
 * 换台机器（Windows / macOS / Linux）可能就变了。
 *
 * 用泛型保留**具体条目类型**：`GuideDoc`（内容集合条目）也是 `GuideLike`，
 * 但页面渲染需要它额外带的 `collection` / `render` 字段 ——
 * 一旦在这里窄化成 `GuideLike`，`render()` 就接不住了。
 */
export function sortAll<T extends GuideLike>(docs: readonly T[]): readonly T[] {
  return [...docs].sort((a, b) => a.data.slug.localeCompare(b.data.slug));
}

/**
 * 取某一语言的指南，按 frontmatter 的 `published` 倒序（新的在前）。
 *
 * 同一天发布的按 slug 排，保证顺序**完全确定**——
 * 索引页的顺序会进搜索引擎的「更新频率」判断，不确定就是噪声。
 */
export function filterByLang<T extends GuideLike>(docs: readonly T[], lang: Lang): readonly T[] {
  return docs
    .filter((doc) => doc.data.lang === lang)
    .sort(
      (a, b) =>
        b.data.published.localeCompare(a.data.published) ||
        a.data.slug.localeCompare(b.data.slug),
    );
}

/** 某一语言的指南条目（页面与索引消费的就是这个形状）。 */
export function toEntries(docs: readonly GuideLike[]): readonly GuideEntry[] {
  return docs.map((doc) => ({
    slug: doc.data.slug,
    title: doc.data.title,
    description: doc.data.description,
    category: doc.data.category,
    published: doc.data.published,
    relatedCities: doc.data.relatedCities,
    faq: doc.data.faq,
  }));
}

/** 索引页标题。 */
export function guidesIndexTitle(lang: Lang): string {
  return `${t(lang, 'guide.indexTitle')} — ${t(lang, 'site.title')}`;
}

/**
 * 索引页描述。
 *
 * 篇数由调用方**实数传入**，不写死：写死的话，加一篇指南后文案会说「3 篇」
 * 而页面上有 4 篇 —— 这种不一致搜索引擎抓得到，用户也看得见。
 */
export function guidesIndexDescription(lang: Lang, count: number): string {
  return tf(lang, 'guide.indexDesc', { n: count });
}

/** 指南页的 `<title>`：h1 本身就是搜索词，只补站点名。 */
export function guideTitle(entry: Pick<GuideEntry, 'title'>, lang: Lang): string {
  return `${entry.title} — ${t(lang, 'site.title')}`;
}
