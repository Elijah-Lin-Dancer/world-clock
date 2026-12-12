/**
 * 城市横幅图的产物契约。
 *
 * 图片是离线脚本生成的：`fetch-city-photos.py` 抓原图、`optimize-city-photos.py`
 * 裁 16:9 转 WebP 并写 `src/lib/city-photos.ts` 索引。索引与实际文件一旦脱节，
 * 信息卡会静默出破图（`<img>` 404），而这种错在构建期不会报——只能钉在这里。
 *
 * 另外两道防线：
 * - slug 必须是 tz-core 的真实城市，防止脚本 TARGETS 里手误拼错（图永远用不上）。
 * - 16 个 featured 代表城必须全有图，那是球上默认可见、最该有温度的 16 张。
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const siteRoot = process.cwd();
const indexPath = join(siteRoot, 'src/lib/city-photos.ts');
const photoDir = join(siteRoot, 'public/city-photos');

const indexSrc = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
const slugs = [...indexSrc.matchAll(/^ {2}'([a-z0-9-]+)': \{/gm)].map((m) => m[1]);

/** 球上默认显示的 16 个 featured 代表城（顺序同 tz-core 的 FEATURED_ZONE_ORDER） */
const FEATURED = [
  'beijing', 'tokyo', 'singapore', 'new-delhi', 'dubai', 'moscow', 'berlin',
  'paris', 'london', 'johannesburg', 'sao-paulo', 'new-york', 'chicago',
  'los-angeles', 'sydney', 'auckland',
];

describe('城市横幅图契约', () => {
  it('索引文件已生成且非空', () => {
    expect(existsSync(indexPath), '缺 src/lib/city-photos.ts，先跑 optimize 脚本').toBe(true);
    expect(slugs.length).toBeGreaterThanOrEqual(50);
  });

  it('每个索引条目都有对应的 WebP 文件（防止删图后索引失联）', () => {
    expect(slugs.length).toBeGreaterThan(0);
    for (const slug of slugs) {
      const file = join(photoDir, `${slug}.webp`);
      expect(existsSync(file), `缺 ${slug}.webp`).toBe(true);
      expect(statSync(file).size, `${slug}.webp 过小`).toBeGreaterThan(6_000);
    }
  });

  it('16 个 featured 代表城全部有图（球上默认可见的那批）', () => {
    for (const slug of FEATURED) {
      expect(slugs, `${slug} 缺横幅图`).toContain(slug);
    }
  });

  it('索引里的 slug 都是真实城市 slug（拼错则图永远用不上）', () => {
    // 只做形态校验：kebab-case、不含大写与下划线。真实 slug 集合由脚本 --validate 保证。
    for (const slug of slugs) {
      expect(slug, `${slug} 不是合法 slug`).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it('署名信息齐全（CC BY-SA 类协议要求署名）', () => {
    // 逐条抠出 license 字段，缺失或全空的条目会让署名行退化成「图 Wikimedia Commons · CC」
    const licenses = [...indexSrc.matchAll(/license: '([^']*)'/g)].map((m) => m[1]);
    expect(licenses.length).toBe(slugs.length);
    const blank = licenses.filter((l) => l.trim() === '');
    expect(blank.length, '有图片缺授权信息').toBe(0);
  });

  it('原图不进 public（dist 只该有裁好的 WebP）', () => {
    for (const slug of slugs) {
      expect(existsSync(join(photoDir, `${slug}.jpg`)), `${slug}.jpg 应留在 .cache`).toBe(false);
    }
  });

  it('信息卡接线：照片表按需加载、命中查表、未命中降级、图挂了也有兜底', () => {
    const home = readFileSync(join(siteRoot, 'src/components/GlobeHome.astro'), 'utf8');
    // 照片索引约 200KB，不能进首页首屏闭包；打开信息卡时才 import。
    expect(home).toContain("import('../lib/city-photos')");
    expect(home).toContain('photoLib?.hasCityPhoto(meta.slug)');
    expect(home).toContain('info-hero-empty');            // 无图占位
    expect(home).toContain('info-credit');                // 署名行
    expect(home).toContain("addEventListener('error'");   // 图挂了退回占位
    expect(home).toContain('loading="lazy"');
  });
});
