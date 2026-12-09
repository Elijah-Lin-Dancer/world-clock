/**
 * 指南内容层的**唯一装配入口**（ADR 0011）。
 *
 * 所有页面（索引页、详情页、sitemap）都从这里取数据，
 * 不许各自 `getCollection()` 再各自过滤一遍 ——
 * 过滤规则一旦写两遍，中英就会在某处悄悄对不上。
 *
 * 三条规则在这里收口（实现在 `./guides-rules.ts`，那里不依赖 Astro 运行时，
 * 所以测试能直接测同一份逻辑）：
 *
 * 1. **一个文件一种语言**：`zh/*.mdx` → `/guides/<slug>/`，`en/*.mdx` → `/en/guides/<slug>/`。
 * 2. **slug 两语必须一致**：靠 slug 配对，hreflang 与「切换语言停在等价页」因此天然成立。
 * 3. **title 与 description 全站唯一**（M7 判据 1）：
 *    重复会怎样？搜索引擎把两条当同一条，权重被摊薄；用户看到三条一模一样的搜索结果，
 *    不知道该点哪个。检查放在 `guides.test.ts`，写错立刻红。
 */
import { getCollection, render, type CollectionEntry } from 'astro:content';
import {
  filterByLang,
  guidesIndexDescription,
  guidesIndexTitle,
  guideTitle,
  sortAll,
  toEntries,
  type GuideEntry,
} from './guides-rules';

export { guidesIndexDescription, guidesIndexTitle, guideTitle };
export type { GuideEntry };

/** 内容集合里的一篇（类型来自 `content.config.ts` 的 schema）。 */
export type GuideDoc = CollectionEntry<'guides'>;

/**
 * 渲染一篇指南的正文。
 *
 * Astro 7 里 `render` 是**独立函数**（Astro 4/5 时代是 `entry.render()`），
 * 它返回 `{ Content, headings }`，`Content` 是可以直接渲染的 Astro 组件。
 */
export async function renderGuide(doc: GuideDoc): Promise<Awaited<ReturnType<typeof render>>> {
  return render(doc);
}

/**
 * 全部指南（两种语言都取出来），按 slug 排序。
 *
 * 返回**具体条目类型**而不是 `GuideLike`：页面要调 `render()`，
 * 而 `render()` 要求完整的集合条目（带 `collection` 等字段），
 * 窄化成 `GuideLike` 会把它挡在门外 —— 类型在这里断掉，错误就飘到页面上去报。
 */
export async function allGuides(): Promise<readonly GuideDoc[]> {
  return sortAll(await getCollection('guides'));
}

/**
 * 取某一语言的指南，按 frontmatter 的 `published` 倒序（新的在前）。
 *
 * 为什么不信文件系统顺序：内容集合的返回顺序取决于 glob 的遍历顺序，
 * 换台机器（Windows / macOS / Linux）可能就变了 —— 索引页的顺序跟着变，
 * 搜索引擎看到的「更新频率」也跟着变。
 */
export async function guidesOf(lang: 'zh' | 'en'): Promise<readonly GuideDoc[]> {
  return filterByLang(await allGuides(), lang);
}

/** 某一语言的指南条目（页面与索引消费的就是这个形状）。 */
export async function guideEntries(lang: 'zh' | 'en'): Promise<readonly GuideEntry[]> {
  return toEntries(await guidesOf(lang));
}

/** 按 slug 取某一篇。取不到返回 null（页面据此 404）。 */
export async function guideBySlug(lang: 'zh' | 'en', slug: string): Promise<GuideDoc | null> {
  const docs = await guidesOf(lang);
  return docs.find((doc) => doc.data.slug === slug) ?? null;
}

/** 某一语言的全部 slug（`getStaticPaths` 用）。 */
export async function guideSlugs(lang: 'zh' | 'en'): Promise<readonly string[]> {
  const docs = await guidesOf(lang);
  return docs.map((doc) => doc.data.slug);
}
