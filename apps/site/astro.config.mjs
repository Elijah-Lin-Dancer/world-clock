// @ts-check
import { defineConfig } from 'astro/config';
import { SITE_URL } from './src/config';

// i18n 路由依据 ADR 0002：默认语言 zh 无前缀，其他语言带 /<lang> 前缀。
// 不设 base —— 部署在 Workers 根域，避开子路径部署的链接前缀坑。
export default defineConfig({
  site: SITE_URL,
  i18n: {
    locales: ['zh', 'en'],
    defaultLocale: 'zh',
    routing: { prefixDefaultLocale: false },
  },
});
