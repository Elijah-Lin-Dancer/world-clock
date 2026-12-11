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
      /* 阈值现在是具名常量 + 纯函数（`cityLayerMix`），shader 光斑与 canvas 点层
       * 共用同一档。早先各写一份表达式，改一处忘一处，就会出现
       * 「光斑已出现、城市点还没出现」的错位。 */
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

    it('城市纹理的填充/边缘足够亮（46/210 在默认视角几乎不可辨）', () => {
      const py = readFileSync(join(process.cwd(), 'scripts/gen-earth-cities.py'), 'utf8');
      const fill = Number(py.match(/^FILL = (\d+)/m)?.[1] ?? 0);
      const edge = Number(py.match(/^EDGE = (\d+)/m)?.[1] ?? 0);
      expect(fill, 'FILL 太暗').toBeGreaterThanOrEqual(70);
      expect(edge, 'EDGE 太暗').toBeGreaterThanOrEqual(240);
    });

    /* 只画建成区轮廓这条路走不通：4096 宽的纹理在赤道上 1 度只有 11px，
     * 一座 1000km² 的城市多边形只有 3×3 像素，整块被轮廓线吃掉——
     * 球面上等于什么都没有（这就是「城市层」连做三版都说没实现的原因）。
     * 所以纹理里必须有按面积画的高斯光斑，且半径不能缩回亚像素。 */
    it('城市纹理必须带光斑（只画轮廓在全球尺度等于没画）', () => {
      const py = readFileSync(join(process.cwd(), 'scripts/gen-earth-cities.py'), 'utf8');
      expect(py, '找不到 stamp_glow：光斑被删了').toContain('stamp_glow');
      const glow = Number(py.match(/^GLOW = (\d+)/m)?.[1] ?? 0);
      expect(glow, 'GLOW 太暗').toBeGreaterThanOrEqual(180);
      const rMax = Number(py.match(/^R_MIN, R_MAX = [\d.]+, ([\d.]+)/m)?.[1] ?? 0);
      expect(rMax, '光斑半径太小，屏幕上不足一像素').toBeGreaterThanOrEqual(8);
    });

    it('城市层的混色系数足够（深绿陆地上低于 0.45 看不见）', () => {
      const m = FRAG_WITH_BORDERS.match(/cityAmt \* cityLight \* ([\d.]+) \* land/);
      expect(m, '找不到城市层混色系数').not.toBeNull();
      expect(Number(m![1]), '城市层混得太淡').toBeGreaterThanOrEqual(0.45);
    });
  });
});
