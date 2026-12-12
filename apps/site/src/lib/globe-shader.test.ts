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
import { FRAG, FRAG_DERIV_HEAD, FRAG_WITH_BORDERS } from './globe';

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

  /*
   * 边界从「二值掩码」换成「距离场」后，「分辨率必须 4096」这条断言失效了：
   * 线宽不再由纹理决定，纹理只回答「离最近的线多远」。距离场是低频信息，
   * 2048 足够（1 texel = 0.176°，球上约 1 屏幕像素）。
   *
   * 但两侧的常量必须对齐：Python 的 W 和 TS 的 BORDER_TEX_W 一旦分叉，
   * shader 会把「离国界 5 texel」算成「5 像素」或「1 像素」，线宽全线跑偏。
   * 所以这组测试改成钉「纹理宽度 == 常量」，而不是钉一个绝对分辨率。
   */
  describe('边界距离场（纹理与常量必须对齐）', () => {
    const pngSize = (name: string): [number, number] => {
      const png = readFileSync(join(process.cwd(), `public/${name}`));
      // PNG IHDR: 宽高在字节 16..24，大端
      return [png.readUInt32BE(16), png.readUInt32BE(20)];
    };
    it('earth-borders.png 尺寸与 BORDER_TEX_W 一致（分叉则线宽全线失真）', () => {
      const [width, height] = pngSize('earth-borders.png');
      const m = FRAG_WITH_BORDERS.match(/#define SDF_RANGE ([\d.]+)/);
      expect(m, 'shader 里找不到 SDF_RANGE').not.toBeNull();
      const src = readFileSync(join(process.cwd(), 'src/lib/globe.ts'), 'utf8');
      const declared = Number(src.match(/const BORDER_TEX_W = (\d+)/)?.[1] ?? 0);
      expect(declared, 'BORDER_TEX_W 未声明').toBeGreaterThan(0);
      expect(width, `纹理宽 ${width} 与 BORDER_TEX_W ${declared} 不一致`).toBe(declared);
      // 等距圆柱：高必须是宽的一半，否则 UV 的 T 方向会错位
      expect(height).toBe(width / 2);
      // 生成脚本的 W 也必须同源
      const py = readFileSync(join(process.cwd(), 'scripts/gen-earth-borders.py'), 'utf8');
      expect(Number(py.match(/^W, H = (\d+), (\d+)/m)?.[1] ?? 0),
        'gen-earth-borders.py 的 W 与 shader 不一致').toBe(declared);
      expect(Number(py.match(/^SDF_RANGE = ([\d.]+)/m)?.[1] ?? 0),
        'gen-earth-borders.py 的 SDF_RANGE 与 shader 不一致').toBe(Number(m![1]));
    });

    it('shader 按屏幕像素换算线宽，而不是直接用纹理值当覆盖率', () => {
      // 旧的错法：float bCountry = bd.r * uBorderMix.x;（纹理值直接当 alpha）
      // 那样线宽随缩放变，缩小不足 1px 就断成点。
      expect(FRAG_WITH_BORDERS).toContain('uniform float uBorderScale');
      expect(FRAG_WITH_BORDERS).toMatch(/float tpp = uBorderScale \/ max\(ndv/);
      expect(FRAG_WITH_BORDERS).toMatch(/SDF_RANGE \/ texPerPx/);
      expect(FRAG_WITH_BORDERS, 'rt 直接当 alpha 了').not.toMatch(/bd\.r \* uBorderMix\.x/);
    });

    it('球缘补偿存在（不补偿的话边缘的线会粗一倍还带台阶）', () => {
      expect(FRAG_WITH_BORDERS).toMatch(/ndv = max\(dot\(N, -rd\), 0\.0\)/);
      expect(FRAG_WITH_BORDERS).toMatch(/max\(ndv, 0\.15\)/);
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

  /*
   * 经纬网（地球仪的经线纬线）。
   *
   * 这里踩过一个很隐蔽的坑：WebGL1 里 `dFdx/dFdy` 属于
   * `OES_standard_derivatives` 扩展，光在 JS 侧 `gl.getExtension()` 不够，
   * 着色器里还必须显式 `#extension GL_OES_standard_derivatives : enable`，
   * 否则 GLSL 编译器根本不认识 `dFdx` 这个函数名 —— 整颗球会静默变成
   * 一片纯色（shader 编译失败被 catch 吞掉，页面降级成静态提示）。
   *
   * 而且 `#extension` 指令必须出现在任何非预处理语句之前，所以前缀要拼在
   * 整个源码的最前面，不能塞在 `precision` 声明后面。
   */
  describe('经纬网（地球仪网格）', () => {
    it('导数扩展前缀存在且放在源码最前', () => {
      expect(FRAG_DERIV_HEAD).toContain('#extension GL_OES_standard_derivatives : enable');
      expect(FRAG_DERIV_HEAD).toContain('#define GLOBE_DERIV 1');
      // 顺序：#extension 必须在 #define 与 #ifdef 之前
      expect(FRAG_DERIV_HEAD.indexOf('#extension'))
        .toBeLessThan(FRAG_DERIV_HEAD.indexOf('#define'));
    });

    it('网格代码被 GLOBE_DERIV 包住（拿不到扩展时可编译）', () => {
      expect(FRAG).toContain('#ifdef GLOBE_DERIV');
      expect(FRAG).toContain('#endif');
      expect(FRAG).toContain('uniform float uGridStep');
    });

    it('用三维法线求导，而不是 fwidth(lat)/fwidth(lng)', () => {
      // lng = atan2(N.x, N.z) 在 ±180° 处跳变，fwidth 在那一列会变成 360°，
      // 于是一条假亮线竖在日期变更线上。N 处处连续，对 N 求导没有这个问题。
      expect(FRAG).toContain('dFdx(N.y)');
      expect(FRAG).toContain('dFdy(N.y)');
      // 只看代码：注释里讨论 fwidth 是必要的，不能被这条断言误伤
      const code = FRAG.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
      expect(code, '不能用 fwidth(lat) —— 经度接缝会出假线').not.toMatch(/fwidth\s*\(\s*lat\s*\)/);
      expect(code, '不能用 fwidth(lng) —— 经度接缝会出假线').not.toMatch(/fwidth\s*\(\s*lng\s*\)/);
    });

    it('网格是「陆上暗刻线、海上亮线」（否则一边被绿陆淹没）', () => {
      expect(FRAG).toMatch(/col = mix\(col, col \* 0\.68, grid \* land/);
      expect(FRAG).toMatch(/col \+= gridInk \* grid \* \(1\.0 - land\)/);
    });

    it('线宽按屏幕像素恒定（上限 1.1 像素，不随缩放变粗）', () => {
      expect(FRAG).toMatch(/1\.0 - smoothstep\(0\.25, 1\.10, pxLat\)/);
      expect(FRAG).toMatch(/1\.0 - smoothstep\(0\.25, 1\.10, pxLng\)/);
    });

    it('网格间距按屏幕像素分级，不是固定度数', () => {
      const src = readFileSync(join(process.cwd(), 'src/lib/globe.ts'), 'utf8');
      // 目标间距 100px → raw = 100 / pxPerDeg → 吸附到 60/30/15/10/5 度
      expect(src).toMatch(/const raw = 100 \/ Math\.max\(pxPerDeg/);
      expect(src).toContain('for (const step of [60, 30, 15, 10, 5])');
      // 拿不到导数扩展就没有「每像素跨多少度」，必须整体不画
      expect(src).toMatch(/if \(!hasDerivatives\) return 0;/);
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

  /*
   * 「精致地球仪」的三条硬约束。
   *
   * 这三条都是被截图打回来的：改之前球看起来像「镶了一圈霓虹管的地图贴纸」，
   * 夜面是一层橙色椒盐。三条各自对应一个具体现象，钉在这里是为了以后
   * 「调亮一点」「加饱和一点」的时候不会把它们悄悄调回去。
   */
  describe('精致地球仪（近景观感）', () => {
    it('海岸线不是霓虹管：洲界墨色压到陆地之下，不与薄荷点同源', () => {
      // 洲界（G 通道）画的是大陆海岸轮廓
      expect(FRAG_WITH_BORDERS).toMatch(/vec3\(0\.20, 0\.46, 0\.44\) \* aContinent/);
      // 旧值是高饱和亮青（0.35, 0.92, 0.82），与薄荷点 #2ee6c5 同源
      expect(FRAG_WITH_BORDERS).not.toMatch(/vec3\(0\.35, 0\.92, 0\.82\)/);
      // 薄荷点必须仍是画面唯一的高饱和薄荷
      expect(FRAG_WITH_BORDERS).toMatch(/vec3\(0\.92, 0\.90, 0\.78\) \* aCountry/);
    });

    it('球缘是「一层气」而不是「一条边」：辉光指数放缓、强度压低', () => {
      // 指数 6 → 5.0：亮度不再在最后 1.5% 里从 0 冲到 1，
      // 也不能缓到 3.5（实测球缘内侧 5% 范围内绿通道从 8 升到 40，圈出一整条青弧）
      expect(FRAG).toMatch(/pow\(1\.0 - clamp\(dot\(N, -rd\), 0\.0, 1\.0\), 5\.0\)/);
      expect(FRAG).not.toMatch(/pow\(1\.0 - clamp\(dot\(N, -rd\), 0\.0, 1\.0\), 6\.0\)/);
      expect(FRAG).not.toMatch(/pow\(1\.0 - clamp\(dot\(N, -rd\), 0\.0, 1\.0\), 3\.5\)/);
      // 强度 0.80 → 0.30，夜面基底 0.04 → 0.02（背光侧轮廓本该是暗的）
      expect(FRAG).toMatch(/vec3\(0\.10, 0\.36, 0\.46\) \* rim \* \(0\.02 \+ 0\.30 \* day\)/);
      // 球外辉光同步放宽（宽度 0.105 → 0.16），否则球缘两侧亮度会跳变
      expect(FRAG).toMatch(/\(d - 1\.08\) \/ 0\.16/);
      expect(FRAG).toMatch(/\(rr - 1\.08\) \/ 0\.16/);
    });

    it('夜面城市灯成「城市群」而不是橙色噪点阵', () => {
      // 聚落密度场：粗网格 + 阈值，只有高密度区才有灯
      expect(FRAG).toMatch(/vec2 cityGrid = vec2\(lng, lat\) \* 5\.5;/);
      expect(FRAG).toMatch(/float inhabited = smoothstep\(0\.42, 0\.62, cluster\);/);
      expect(FRAG).toMatch(/float lamp = step\(lampThresh, h2\) \* land \* inhabited;/);
      // 强度 0.9 → 0.62
      expect(FRAG).toMatch(/vec3\(1\.0, 0\.72, 0\.34\) \* lampGlow \* 0\.62/);
      // 均匀撒灯的旧写法不能再出现
      expect(FRAG).not.toMatch(/float lamp = step\(0\.84, h2\) \* land;/);
    });
  });
});
