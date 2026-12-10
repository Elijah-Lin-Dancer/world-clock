import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * PWA 接线（ADR 0018）：manifest、图标、SW 注册、离线兜底页。
 * 这些文件互相引用，一处缺失整条链静默失效——用例钉住存在性。
 */
describe('PWA：manifest + Service Worker + 离线兜底', () => {
  const root = new URL('../../', import.meta.url).pathname;

  it('manifest 合法 JSON，图标文件真实存在', () => {
    const manifest = JSON.parse(readFileSync(`${root}public/manifest.webmanifest`, 'utf8'));
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    for (const icon of manifest.icons) {
      expect(existsSync(`${root}public${icon.src}`), `图标缺失：${icon.src}`).toBe(true);
    }
  });

  it('BaseLayout 引 manifest 与 apple-touch-icon，且 load 后注册 SW', () => {
    const layout = readFileSync(`${root}src/layouts/BaseLayout.astro`, 'utf8');
    expect(layout).toContain('rel="manifest"');
    expect(layout).toContain('apple-touch-icon');
    expect(layout).toContain("serviceWorker.register('/sw.js')");
    // 注册必须在 load 之后：注册本身不进关键路径
    expect(layout).toContain("addEventListener('load'");
  });

  it('SW 核心壳包含主要工具页与离线兜底，全部文件真实存在', () => {
    const sw = readFileSync(`${root}public/sw.js`, 'utf8');
    const shell = sw.match(/const CORE_SHELL = \[([\s\S]*?)\];/)![1]!;
    const paths = [...shell.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    expect(paths.length).toBeGreaterThanOrEqual(12);
    for (const p of paths) {
      // HTML 路径对应 dist 构建产物；这里核对 public 静态文件与源码页面目录
      const target =
        p.endsWith('.png') || p.endsWith('.webmanifest') || p.endsWith('.html')
          ? `${root}public${p}`
          : null;
      if (target) expect(existsSync(target), `核心壳文件缺失：${p}`).toBe(true);
    }
    // 核心壳页面必须都有构建期生成（抽 3 个：首页/换算器/会议）
    expect(sw).toContain("'/converter/'");
    expect(sw).toContain("'/meeting/'");
    // 静态资产 cache-first、导航 network-first 两种策略都在
    expect(sw).toContain('/_astro/');
    expect(sw).toContain("request.mode === 'navigate'");
  });
});
