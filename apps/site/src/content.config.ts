import { defineCollection } from 'astro:content';
// z 从 astro/zod 导入：从 astro:content 导入已弃用（Astro 7 起）。
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

/**
 * 内容集合（ADR 0011 决策 2.1）。
 *
 * **一个文件一种语言。** 中文与英文是各写各的两篇文章，不是翻译关系。
 * 这样英文文件里不可能出现中文（M6-a 在文件层面就成立，不靠事后扫描兜底），
 * 改一语也不会意外弄坏另一语。
 *
 * 目录结构：
 *   src/content/guides/zh/*.mdx   →  /guides/<slug>/
 *   src/content/guides/en/*.mdx   →  /en/guides/<slug>/
 *
 * **slug 两语必须一致**：`zh/foo.mdx` ↔ `en/foo.mdx`。
 * hreflang 与「切换语言停在等价页」因此天然成立，不靠代码去猜配对关系。
 * 硬约束写进了 `guides.test.ts`，改错立刻会红。
 */
export const collections = {
  guides: defineCollection({
    loader: glob({
      pattern: '**/*.mdx',
      base: './src/content/guides',
      /**
       * 集合内的 **id** 必须两语不撞车。
       *
       * glob loader 默认拿文件名当 id，于是 `zh/x.mdx` 与 `en/x.mdx` 会撞成同一个 id，
       * 第二个文件被静默丢弃（构建日志里只留一行 WARN）。
       *
       * 所以 id 用「相对路径」：`<lang>/<slug>`。这样两语的 id 天然不同，
       * 而**对外的 URL slug** 仍然是 frontmatter 里那个两语一致的 `slug`
       * （路由与 hreflang 都读它，不读 id）。
       */
      generateId: ({ entry }) => entry.replace(/\.mdx$/, ''),
    }),
    schema: z.object({
      /**
       * 标题即问题（ADR 0011 决策 2.4）：h1 用的就是搜索词。
       * 不加「—— 世界时钟」之类的后缀，title 由页面模板统一拼接。
       */
      title: z.string(),
      /** 一句话摘要，进 meta description 与索引页卡片 */
      description: z.string(),
      /** 语言。与所在目录必须一致，写错会让路由前缀与内容语言打架 */
      lang: z.enum(['zh', 'en']),
      /** URL 片段，两语一致 */
      slug: z.string(),
      /**
       * 发布日期，ISO 格式（`2026-12-09`）。
       *
       * 手写而不是取构建时间：结构化数据的 `datePublished` 用它，
       * 而构建时间每次都变，会让页面在搜索引擎眼里「每天更新一次」。
       */
      published: z.string(),
      /**
       * 页面顶部的分类标签（如「跨时区会议」「夏令时」），只做展示与索引页分组。
       * 不参与路由，不参与 SEO 关键词——那些由标题承担。
       */
      category: z.string(),
      /**
       * 站内相关链接（城市页 slug）。用于页尾的「相关城市」。
       * 空数组表示这篇不挂城市链接。
       */
      relatedCities: z.array(z.string()).default([]),
      /**
       * 页尾 FAQ。**必须在页面上看得见**——`FAQPage` 结构化数据与这里同源，
       * 页面没写的内容不许进结构化数据（Google 明确说那是垃圾数据）。
       */
      faq: z
        .array(
          z.object({
            q: z.string(),
            a: z.string(),
          }),
        )
        .default([]),
    }),
  }),
};
