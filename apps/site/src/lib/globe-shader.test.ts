/**
 * GLSL 源码防回归：TS 合法但 GLSL 非法的写法在编译期才能发现，
 * 而编译失败只发生在用户浏览器里（ready.catch 吞掉后页面降级成静态提示），
 * vitest 没有真 GPU 编译这一步 —— 所以用正则把已知坑钉在这里。
 *
 * 历史事故：mix(a, b, c,) 的尾逗号让 shader 编译失败，球体整颗消失，
 * 页面静默降级 —— 本地 build 与 astro check 都拦不住这种错。
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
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

  describe('边界纹理分辨率（主页专属，放大极限要锐利）', () => {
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
  });

  /*
   * 城市层从「贴图」改成「矢量」后，`earth-cities.png` 这条链路整条退役。
   * 它不是无害的遗留：4096×2048 的 RGBA 贴图占 32 MB 显存，每帧还要被
   * shader 采样一次，而 uCityMix 恒为 0 —— 纯成本、零收益，手机与微信
   * WebView 上最容易在这里白屏。这组测试钉住「不许回来」。
   */
  describe('城市层接线（矢量 canvas，贴图链路已退役）', () => {
    const src = readFileSync(join(process.cwd(), 'src/lib/globe.ts'), 'utf8');

    it('Options 是 cityLayer 布尔开关，不再是 citiesUrl 纹理地址', () => {
      expect(src).toContain('cityLayer?: boolean');
      expect(src).toMatch(/const withCityLayer\s*=\s*Boolean\(options\.cityLayer\)/);
      expect(src, 'citiesUrl 不应再出现（除注释里的历史说明）').not.toMatch(/options\.citiesUrl/);
    });

    it('贴图链路彻底清干净：不下载、不绑纹理单元、不采样', () => {
      expect(src).not.toContain('uCities');
      expect(src).not.toContain('uCityMix');
      expect(src).not.toContain('earth-cities.png');
      expect(src).not.toContain('gl.TEXTURE2');
    });

    it('贴图文件与生成脚本一并删除', () => {
      expect(existsSync(join(process.cwd(), 'public/earth-cities.png')), 'earth-cities.png 应已删除').toBe(false);
      expect(existsSync(join(process.cwd(), 'scripts/gen-earth-cities.py')), '生成脚本应已删除').toBe(false);
    });

    it('城市层的两张画布改由 cityLayer 开门（否则主页城市层会静默消失）', () => {
      expect(src).toMatch(/if \(withCityLayer\) \{/);
      expect(src).toContain(`areaCanvas.className = 'globe-area-layer'`);
      expect(src).toContain(`dotsCanvas.className = 'globe-city-layer'`);
    });

    it('主页传 cityLayer: true', () => {
      const home = readFileSync(join(process.cwd(), 'src/components/GlobeHome.astro'), 'utf8');
      expect(home).toContain('cityLayer: true');
      expect(home).not.toContain('citiesUrl');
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
    it('边界变体里不再有城市层 uniform（贴图退役后变体只剩边界两件）', () => {
      expect(FRAG_WITH_BORDERS).not.toContain('uCities');
      expect(FRAG_WITH_BORDERS).not.toContain('uCityMix');
      expect(FRAG_WITH_BORDERS).not.toContain('cityAmt');
    });
    it('基础变体保留占位注释且完全不提 uBorders（二级页零开销）', () => {
      expect(FRAG).toContain('__BORDER_UNIFORMS__');
      expect(FRAG).not.toContain('uniform sampler2D uBorders');
      expect(FRAG).not.toContain('texture2D(uBorders');
      expect(FRAG).not.toContain('uCities');
      expect(FRAG).not.toContain('uCityMix');
    });

    /* 城市层的可见性策略变过两次，两次都是用户视角的修正：
     * - 2026-12-11 之前：默认满显（怕「看不见」）；
     * - 2026-12-11 起：**默认关闭，放大才出**——用户明确说「地图大时只需要
     *   国家/洲际界限，缩放时再展现城市」。
     * 这条测试钉住新的语义：默认 zoom 下必须是 0，近景必须满。 */
    it('城市层默认关闭、近景满显（大视野只留国界/洲界）', () => {
      const src = readFileSync(join(process.cwd(), 'src/lib/globe.ts'), 'utf8');
      const num = (re: RegExp): number => {
        const m = src.match(re);
        expect(m, `找不到常量：${re}`).not.toBeNull();
        return Number(m![1]);
      };
      const camZ = num(/const CAM_Z = ([\d.]+);/);
      const min = num(/const CAM_Z_MIN = ([\d.]+);/);
      const max = num(/const CAM_Z_MAX = ([\d.]+);/);
      /* 阈值是具名常量 + 纯函数（`cityLayerMix`），区域层与点层共用同一档。
       * 早先各写一份表达式，改一处忘一处，就会出现「区域面已出现、城市点
       * 还没出现」的错位。 */
      const start = num(/export const CITY_LAYER_FROM = ([\d.]+);/);
      const full = num(/export const CITY_LAYER_FULL = ([\d.]+);/);
      expect(full, '满显阈值必须大于起始阈值').toBeGreaterThan(start);
      const span = full - start;

      const mixAt = (z: number): number => Math.max(0, Math.min(1, (z - start) / span));
      const defaultZoom = (max - camZ) / (max - min);
      expect(mixAt(defaultZoom), `默认视角 cityMix 是 ${mixAt(defaultZoom).toFixed(2)}，应关闭`).toBe(0);
      expect(mixAt(1), '放到最大时城市层必须完全显出来').toBe(1);
      // 阈值不能贴着默认视角：滚一格就冒出来等于没分层
      expect(start, '阈值离默认视角太近，稍微一动就整球城市光斑').toBeGreaterThan(defaultZoom + 0.02);
    });
  });
});
