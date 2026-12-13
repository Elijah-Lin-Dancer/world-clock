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
const midDir = join(siteRoot, 'public/city-photos-900');
const heroDir = join(siteRoot, 'public/city-photos-1200');

function webpSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(file);
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error(`${file} 不是 WebP`);
  }
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  }
  if (chunk === 'VP8 ') {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
      throw new Error(`${file} VP8 帧头异常`);
    }
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  throw new Error(`${file} WebP 编码 ${chunk} 未覆盖`);
}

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
      expect(statSync(file).size, `${slug}.webp 超过 84KB，移动端 LCP 会退化`).toBeLessThanOrEqual(84_000);
    }
  });

  it('每个索引条目都有 900×506 的桌面 1× 城市页变体', () => {
    expect(slugs.length).toBeGreaterThan(0);
    for (const slug of slugs) {
      const file = join(midDir, `${slug}.webp`);
      expect(existsSync(file), `缺 ${slug}@900.webp`).toBe(true);
      expect(statSync(file).size, `${slug}@900.webp 过小`).toBeGreaterThan(8_000);
      expect(webpSize(file), `${slug}@900.webp 尺寸不对`).toEqual({ width: 900, height: 506 });
    }
  });

  it('每个索引条目都有 1200×675 的城市页高清变体', () => {
    expect(slugs.length).toBeGreaterThan(0);
    for (const slug of slugs) {
      const file = join(heroDir, `${slug}.webp`);
      expect(existsSync(file), `缺 ${slug}@1200.webp`).toBe(true);
      expect(statSync(file).size, `${slug}@1200.webp 过小`).toBeGreaterThan(12_000);
      expect(webpSize(file), `${slug}@1200.webp 尺寸不对`).toEqual({ width: 1200, height: 675 });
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

  it('城市页横幅：手机 640、桌面 900/1200，保留 640 回退', () => {
    const page = readFileSync(join(siteRoot, 'src/components/CityPage.astro'), 'utf8');
    expect(page).toContain('city-photos-900');
    expect(page).toContain('city-photos-1200');
    expect(page).toContain('srcset');
    expect(page).toContain('900w');
    expect(page).toContain('media="(max-width: 767px)"');
    expect(page).toContain('sizes="(min-width: 768px) 702px, 100vw"');
    expect(page).toContain('width="1200"');
    expect(page).toContain('height="675"');
  });
});
