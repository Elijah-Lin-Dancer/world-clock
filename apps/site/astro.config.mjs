// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';
import redirects from './src/integrations/redirects';
import trailingSlashLinks from './src/integrations/trailing-slash-links';
import { SITE_URL } from './src/config';

// i18n 路由依据 ADR 0002 与默认语言切换决策：默认语言 en 无前缀，中文带 /zh 前缀。
// 不设 base —— 部署在 Workers 根域，避开子路径部署的链接前缀坑。
// Tailwind v4 走 Vite 插件（零配置，ADR 0002 留白项「v3 还是 v4」→ v4）。
export default defineConfig({
  site: SITE_URL,
  // 目录式输出，地址统一带尾斜杠：canonical / sitemap / 内链三处必须完全一致，
  // 否则每次跳转都多一次 301（622 条 sitemap 全错就是这么来的，见 #038）
  trailingSlash: 'always',
  i18n: {
    locales: ['en', 'zh'],
    defaultLocale: 'en',
    routing: { prefixDefaultLocale: false },
  },
  vite: {
    plugins: [tailwindcss()],
  },
  // MDX：内容集合的指南正文用它（ADR 0011 决策 2.2）。
  // 需要 MDX 而不是纯 Markdown 的唯一理由：正文里要内嵌「当场算重叠窗口」的组件，
  // 纯 Markdown 只能写字，写不出「今天的重叠是 17:00–18:00」。
  // 不引 React/Vue —— 整个项目零框架，为三篇文章加一个 UI 运行时不值当。
  //
  // redirects：别名时区页的 301（ADR 0012 决策 3.1）。构建期写进 dist/_redirects，
  // 由 Cloudflare Workers Static Assets 原生解析，不需要任何 Worker 代码。
  integrations: [mdx(), redirects(), trailingSlashLinks()],
  // 开发工具条会盖住页面底部的复制预览（移动端尤其明显），本项目不需要它
  devToolbar: { enabled: false },
});
