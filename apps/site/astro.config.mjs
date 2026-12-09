// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import { SITE_URL } from './src/config';

// i18n 路由依据 ADR 0002：默认语言 zh 无前缀，其他语言带 /<lang> 前缀。
// 不设 base —— 部署在 Workers 根域，避开子路径部署的链接前缀坑。
// Tailwind v4 走 Vite 插件（零配置，ADR 0002 留白项「v3 还是 v4」→ v4）。
export default defineConfig({
  site: SITE_URL,
  // 目录式输出，地址统一带尾斜杠：canonical / sitemap / 内链三处必须完全一致，
  // 否则每次跳转都多一次 301（622 条 sitemap 全错就是这么来的，见 #038）
  trailingSlash: 'always',
  i18n: {
    locales: ['zh', 'en'],
    defaultLocale: 'zh',
    routing: { prefixDefaultLocale: false },
  },
  vite: {
    plugins: [tailwindcss()],
  },
  // 开发工具条会盖住页面底部的复制预览（移动端尤其明显），本项目不需要它
  devToolbar: { enabled: false },
});
