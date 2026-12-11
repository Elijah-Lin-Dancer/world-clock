/**
 * GLSL 源码防回归：TS 合法但 GLSL 非法的写法在编译期才能发现，
 * 而编译失败只发生在用户浏览器里（ready.catch 吞掉后页面降级成静态提示），
 * vitest 没有真 GPU 编译这一步 —— 所以用正则把已知坑钉在这里。
 *
 * 历史事故：mix(a, b, c,) 的尾逗号让 shader 编译失败，球体整颗消失，
 * 页面静默降级 —— 本地 build 与 astro check 都拦不住这种错。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRAG, FRAG_WITH_BORDERS } from './globe';

describe('globe shader 源码', () => {
  it('不含尾逗号（GLSL 非法，TS 合法——曾让球体静默消失）', () => {
    expect(FRAG).not.toMatch(/,\s*\)/);
  });

  it('关键 uniform 仍存在（重命名会静默断掉渲染）', () => {
    for (const uniform of ['uRes', 'uCam', 'uSun', 'uMap']) {
      expect(FRAG).toContain(uniform);
    }
  });

  it('陆地噪点网格足够密（1° 会在放大极限变成马赛克大方块）', () => {
    // 网格系数必须 ≥ 200（0.25° 或更密）。原来是 57.2958（1°），滚轮放大后
    // 露出几十像素的格子——本测试防止有人为了「看得见地表」又把它调回去。
    const m = FRAG.match(/floor\(vec2\(lng, lat\)\s*\*\s*([\d.]+)\)/);
    expect(m, '应能找到陆地噪点网格系数').not.toBeNull();
    expect(Number(m![1])).toBeGreaterThanOrEqual(200);
  });

  describe('边界/城市纹理分辨率（主页专属，放大极限要锐利）', () => {
    const pngSize = (name: string): [number, number] => {
      const png = readFileSync(join(process.cwd(), `public/${name}`));
      // PNG IHDR: 宽高在字节 16..24，大端
      return [png.readUInt32BE(16), png.readUInt32BE(20)];
    };
    it('earth-borders.png 至少 4096×2048（2048 在 camZ=1.55 会被插值糊成宽带）', () => {
      const [width, height] = pngSize('earth-borders.png');
      expect(width).toBeGreaterThanOrEqual(4096);
      expect(height).toBeGreaterThanOrEqual(2048);
    });
    it('earth-cities.png 至少 4096×2048（城市层与边界层共用 UV 精度）', () => {
      const [width, height] = pngSize('earth-cities.png');
      expect(width).toBeGreaterThanOrEqual(4096);
      expect(height).toBeGreaterThanOrEqual(2048);
    });
  });

  describe('城市层接线（主页专属，缺一处就静默不显示）', () => {
    const src = readFileSync(join(process.cwd(), 'src/lib/globe.ts'), 'utf8');
    it('Options 有 citiesUrl，且 GL 端据它决定是否启用城市层', () => {
      expect(src).toContain('citiesUrl?: string');
      expect(src).toMatch(/const withCities\s*=\s*Boolean\(options\.citiesUrl\)/);
    });
    it('城市纹理绑到纹理单元 2（不覆盖 mask=0 / borders=1）', () => {
      expect(src).toMatch(/gl\.activeTexture\(gl\.TEXTURE2\)/);
      expect(src).toMatch(/uniform1i\(loc\.cities,\s*2\)/);
      expect(src).toMatch(/uniform1f\(loc\.cityMix/);
    });
    it('主页传入 citiesUrl（否则 shader 变体虽在但无纹理）', () => {
      const home = readFileSync(join(process.cwd(), 'src/components/GlobeHome.astro'), 'utf8');
      expect(home).toContain('citiesUrl:');
      expect(home).toContain('earth-cities.png');
    });
  });

  describe('边界变体（主页专属）', () => {
    it('注入后不含尾逗号', () => {
      expect(FRAG_WITH_BORDERS).not.toMatch(/,\s*\)/);
    });
    it('两个占位符都被真实代码替换，没有残留 GLSL 注释', () => {
      expect(FRAG_WITH_BORDERS).not.toContain('__BORDER_');
      expect(FRAG_WITH_BORDERS).toContain('uniform sampler2D uBorders');
      expect(FRAG_WITH_BORDERS).toContain('uniform vec3 uBorderMix');
      expect(FRAG_WITH_BORDERS).toContain('texture2D(uBorders');
    });
    it('城市层 uniform/采样都在变体内（uCities/uCityMix，近景显现）', () => {
      expect(FRAG_WITH_BORDERS).toContain('uniform sampler2D uCities');
      expect(FRAG_WITH_BORDERS).toContain('uniform float uCityMix');
      expect(FRAG_WITH_BORDERS).toContain('texture2D(uCities');
      expect(FRAG_WITH_BORDERS).toMatch(/cityAmt\s*=\s*texture2D\(uCities[^\n]*\*\s*uCityMix/);
    });
    it('基础变体保留占位注释且完全不提 uBorders/uCities（二级页零开销）', () => {
      expect(FRAG).toContain('__BORDER_UNIFORMS__');
      expect(FRAG).not.toContain('uniform sampler2D uBorders');
      expect(FRAG).not.toContain('texture2D(uBorders');
      expect(FRAG).not.toContain('uCities');
      expect(FRAG).not.toContain('uCityMix');
    });
  });
});
