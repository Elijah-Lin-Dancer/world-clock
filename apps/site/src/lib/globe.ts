/**
 * 自绘 WebGL 地球。
 *
 * ## 为什么推翻 cobe（ADR 0006 记录了完整论证）
 *
 * cobe 的片元着色里，亮度等于「该点法线朝向相机的程度」，整份 shader 里
 * **没有任何表示光源方向的量**——不是没暴露成 option，是压根不存在。
 * 所以它渲染出来的永远是「正对镜头的半球全亮」，晨昏线固定在球缘，
 * 冬至和夏至长得一模一样。ACCEPTANCE M5-3 把「晨昏线真实」写成
 * 「唯一不能妥协的一条」，这条在 cobe 的架构里无解。
 *
 * ## 本实现的关键决策
 *
 * 1. **太阳方向是真算的**（`tz-core/solar.ts`），不是画上去的。所以赤道上
 *    永远昼夜各半、极圈内会出现极昼极夜、晨昏线倾角随季节摆动。
 * 2. **解析球体求交**：全屏一个三角形，片元里做 ray-sphere。没有顶点缓冲、
 *    没有 LOD、球缘由数学保证，任意尺寸都不糊。
 * 3. **地理坐标 = 世界坐标，相机绕着转**。于是 `uSun` 是世界空间常量，
 *    光照不需要跟着视角做变换——这是这类代码最容易写错的地方，直接消灭。
 * 4. **陆地是 1024×512 的 1-bit 掩码**（8.5 KB PNG，从 Natural Earth 50m
 *    栅格化）。比 cobe 内嵌的 256×128 细 16 倍；线性过滤把 1-bit 变成平滑海岸线。
 *
 * ## 坐标约定（改这里之前先读 solar.ts 的 `subsolarVector`）
 *
 *   P(lat, lng) = (cos lat · sin lng,  sin lat,  cos lat · cos lng)
 *   反解：lat = asin(y)，lng = atan2(x, z)
 *
 *   视图空间：相机在 (0, 0, camZ) 看向 −Z，+Y 向上。
 *   地理 → 视图：先 rotY(−spin) 把中心经度转到 +Z，再 rotX(pitch) 让北极朝向观察者。
 */

import { subsolarPoint, subsolarVector, type SubsolarPoint } from '@world-clock/tz-core';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

/** 视场角。42° 在「够立体」与「边缘畸变小」之间，是 60 与 30 的折中。 */
const FOV = 42 * DEG;
const FOCAL = 1 / Math.tan(FOV / 2);
/** 相机到球心距离（球半径为 1）。球在屏幕上的半径 = FOCAL / √(CAM_Z²−1) ≈ 0.904 半高 */
const CAM_Z = 3.05;
const SPHERE_RADIUS_NDC = FOCAL / Math.sqrt(CAM_Z * CAM_Z - 1);

/** 真实自转：每小时 15° */
const SPIN_DEG_PER_MS = 15 / 3_600_000;

/** 拖拽灵敏度：球越小，同样的像素位移要转更多角度 */
const DRAG_GAIN = 3.2;
/** 惯性衰减（每 16.7ms 乘以该系数） */
const INERTIA = 0.92;
const PITCH_LIMIT = 1.15;

const MAX_CITY_POINTS = 8;

export interface GlobeCity {
  /** 稳定 id，用于 CSS 变量名（只能含 [a-z0-9-]） */
  readonly id: string;
  readonly zone: string;
  readonly city: string;
  readonly lat: number;
  readonly lng: number;
  /** [r, g, b]，0–1 */
  readonly color: readonly [number, number, number];
}

export type SpinMode = 'follow' | 'spin';

export interface GlobeHandle {
  /** 首帧画完（纹理已就绪）。ClockApp 等它再摘掉占位球，避免白块跳变。 */
  readonly ready: Promise<void>;
  /** 更新城市；传 null 表示该槽位暂无城市 */
  setCities(cities: readonly (GlobeCity | null)[]): void;
  /** 视角对准这些城市的中点 */
  focus(cities: readonly GlobeCity[]): void;
  /**
   * 取某个城市的「锚点元素」。本模块每帧更新它的 `transform` 与
   * `--globe-vis-<id>`，把标签作为子元素塞进去即可自动跟随。
   *
   * 为什么是方法而不是具名导出：Rollup 会把动态 import 模块里
   * 「只通过属性访问」的导出摇掉（实测 `anchorFor` 运行时 undefined）。
   */
  anchor(id: string): HTMLElement | null;
  /** 'follow' = 视角锁定选中城市（默认）；'spin' = 真实自转（M5-4 取证用） */
  setSpinMode(mode: SpinMode): void;
  /** 当前直射点，供 UI 显示「太阳在 xx」 */
  sun(): SubsolarPoint;
  /**
   * 当前视角中心经度（度，东正）。
   * M5-4 要求「自转与真实时间同步」，判据是同一分钟内两次采样的角度差
   * 与经过时间成正比。锚点的像素位移只有 1px 量级，测不准；直接读角度才可复现。
   */
  spinDeg(): number;
  destroy(): void;
}

interface Options {
  /** 用户点了球上的城市标签 */
  onPick?: (slot: number) => void;
  reducedMotion?: boolean;
  /** 陆地掩码地址，默认 `${BASE_URL}earth-mask.png` */
  maskUrl?: string;
  /**
   * 覆盖太阳直射点（度）。只为两件事存在：
   * 1. ACCEPTANCE M5-3 的取证——必须在春分/夏至/秋分三个时刻各截一张图，
   *    而「等到夏至」不是一个可执行的测试方案；
   * 2. 以后的「看看那天太阳在哪」演示。
   *
   * 传 null/undefined 时按真实时钟走 `solar.ts`。
   */
  sunOverride?: { lat: number; lng: number } | null;
}

/** 经纬度 → 单位向量。与 solar.ts 的 `subsolarVector` 同源同约定。 */
function latLngToVector(lat: number, lng: number): readonly [number, number, number] {
  const la = lat * DEG;
  const lo = lng * DEG;
  return [Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)];
}

/* ── 着色器 ───────────────────────────────────────────── */

const VERT = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/**
 * 全屏一个三角形（-1,-1 / 3,-1 / -1,3），比两个三角形少一次顶点着色。
 * 片元里做的事：屏幕坐标 → 视线 → 转回地理空间 → 与单位球求交 → 光照。
 */
const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2  uRes;      // drawingBuffer 尺寸（物理像素）
uniform vec4  uCam;      // x=spin(rad) y=pitch(rad) z=camZ w=focal
uniform vec3  uSun;      // 太阳方向（地理空间单位向量）
uniform sampler2D uMap;  // 陆地掩码：1=陆地 0=海洋
uniform vec4  uCities[${MAX_CITY_POINTS}]; // xyz=单位向量 w=颜色索引(<0 空槽)
uniform int   uCityCount;
uniform vec3  uColA;     // 槽 0 颜色
uniform vec3  uColB;     // 槽 1 颜色

const float PI  = 3.141592653589793;
const float TAU = 6.283185307179586;

vec3 rotY(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
}

vec3 rotX(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
}

void main() {
  // 以画布半高为单位的屏幕坐标，原点在中心，y 向上
  vec2 p = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;

  // 视线：视图空间 → 地理空间（旋转是正交的，所以向量直接转，球不动）
  vec3 rd = normalize(vec3(p, -uCam.w));
  rd = rotY(rotX(rd, -uCam.y), uCam.x);
  vec3 ro = rotY(rotX(vec3(0.0, 0.0, uCam.z), -uCam.y), uCam.x);

  // 单位球求交
  float b = dot(ro, rd);
  float c = dot(ro, ro) - 1.0;
  float disc = b * b - c;

  // 球的屏幕半径（以半高为 1）与 1.5 物理像素对应的角度
  float Rs = uCam.w / sqrt(uCam.z * uCam.z - 1.0);
  float aa = 3.0 / uRes.y;

  /*
   * 大气辉光只在**向阳侧**可见：真实的地球边缘光是阳光在大气里散射出来的，
   * 背光侧那条轮廓是暗的。不做这个方向性判断，球会被一圈均匀青光描边，
   * 夜面尤其假——这是最容易露馅的一处。
   *
   * 太阳在视图空间的 xy 方向 = 球缘上「最亮的那一点」的方向。
   * 地理→视图 = rotX(rotY(v, −spin), pitch)，注意顺序不能反。
   */
  vec3 sunView = rotX(rotY(normalize(uSun), -uCam.x), uCam.y);
  vec2 sunDir = sunView.xy / max(length(sunView.xy), 1e-4);
  float side = smoothstep(-0.55, 0.70, dot(p / max(length(p), 1e-4), sunDir));

  if (disc <= 0.0) {
    /*
     * 球外：一圈大气辉光。
     * 峰值不在球缘（d=1）而在 1.06 处：辉光贴着轮廓线时会被读成「描边」，
     * 稍微推出去一点才像是在大气里散射。强度也压得很低——一强就成发光气泡。
     */
    float d = length(p) / Rs;
    // 0.18 的基底：向阳侧才该亮，但完全不留给夜面的话球会直接融进背景，
    // 用户看不出这是一颗球。这个值练过：0 太隐形，0.3 又变成发光气泡。
    float halo = exp(-pow((d - 1.06) / 0.105, 2.0)) * (0.18 + 0.82 * side);
    gl_FragColor = vec4(vec3(0.12, 0.40, 0.50) * halo, halo * 0.30);
    return;
  }

  vec3 N = normalize(ro + rd * (-b - sqrt(disc)));
  vec3 sun = normalize(uSun);

  float lat = asin(clamp(N.y, -1.0, 1.0));
  float lng = atan(N.x, N.z);
  float land = texture2D(uMap, vec2(0.5 + lng / TAU, 0.5 - lat / PI)).r;

  // 太阳天顶角余弦：+1 直射，0 晨昏线上，−1 午夜。
  // 分两层：day 负责颜色切换（±5°，保证边界看得清），
  //        dusk 负责宽而弱的暮光（±11°，让它不像一刀切）
  float lam = dot(N, sun);
  float day = smoothstep(-0.09, 0.09, lam);

  // 四象限底色。夜面不能压到纯黑：页面背景 #0d131f 本身就很深，
  // 球比背景还暗就会「凹」下去，看起来像一块洞而不是一颗行星
  vec3 daySea    = vec3(0.034, 0.102, 0.152);
  vec3 dayLand   = vec3(0.230, 0.560, 0.505);
  vec3 nightSea  = vec3(0.026, 0.046, 0.070);
  vec3 nightLand = vec3(0.074, 0.100, 0.122);

  vec3 col = mix(mix(nightSea, daySea, day), mix(nightLand, dayLand, day), land);

  /*
   * 海岸线：1-bit 掩码经线性过滤后，边缘是 0→1 的一小段渐变（约 1.4 屏幕像素）。
   * 取 |land−0.5| 的窄带就是一条天然的等值线，不需要额外的边缘检测通道。
   * 这一笔让「大陆」从色块变成有轮廓的地图，是廉价但最有效的一处细节。
   */
  float shore = 1.0 - smoothstep(0.02, 0.34, abs(land - 0.5) * 2.0);
  col += vec3(0.22, 0.62, 0.68) * shore * (0.10 + 0.34 * day);

  // 陆地微纹理：纯色块看起来像贴纸。用 1° 量级的哈希噪点给一点「地表」的感觉。
  // 幅度必须很小（±5%），否则会变成磨砂玻璃
  vec2 cell = floor(vec2(lng, lat) * 57.2958);
  float grain = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
  col *= 1.0 + (grain - 0.5) * 0.10 * land;

  // 极地冰盖：掩码把南极洲当陆地（绿色），但那里应该是白的。
  // |sin(lat)| > 0.86 即 |lat| > 59°，只作用在陆地上，海洋不结冰
  float ice = smoothstep(0.86, 0.94, abs(N.y)) * land;
  col = mix(col, vec3(0.46, 0.60, 0.68) * (0.22 + 0.78 * day), ice * 0.85);

  // 昼面的方向性明暗：直射点最亮，往晨昏线方向明显变暗（真实地球的 limb darkening）。
  // 只作用在昼面：夜面本来就只有 nightLand 那点亮度，再乘 0.3 会彻底黑掉，
  // 大陆轮廓直接消失——「能看出哪里是陆地」比「夜面够黑」重要。
  col *= mix(1.0, mix(0.30, 1.0, pow(max(lam, 0.0), 0.62)), day);

  /*
   * 海面镜面反射：太阳在海洋上会打出一块高光，这是「球」而不是「贴图」
   * 最直接的证据。只作用在海上（land = 0），陆地的粗糙表面不该有这么锐的高光。
   * 视线半角 H = normalize(sun + V)，指数 64 决定高光斑的大小。
   */
  vec3 V = -rd;
  vec3 Hv = normalize(sun + V);
  float spec = pow(max(dot(N, Hv), 0.0), 120.0) * (1.0 - land) * 0.75;
  col += vec3(0.42, 0.78, 0.86) * spec;

  // 晨昏线：一条沿大圆的发光带，宽度约 ±2.4°。这是 M5-3 的可视化本体
  float term = exp(-pow(lam / 0.042, 2.0));
  col += vec3(0.16, 0.47, 0.60) * term * 0.20;

  // 宽而弱的暮光：只加一点点，让明暗交界不是一刀切
  float dusk = exp(-pow(lam / 0.19, 2.0));
  col += vec3(0.055, 0.105, 0.135) * dusk;

  // 球缘大气：法线越背离视线越亮。指数 6 让亮圈收得很紧，只在最外 ~1.5% 可见。
  // 夜面几乎不给（0.04）：否则整颗球会被一圈青光描边，比背景还亮，很假
  float rim = pow(1.0 - clamp(dot(N, -rd), 0.0, 1.0), 6.0);
  col += vec3(0.10, 0.36, 0.46) * rim * (0.04 + 0.80 * day);

  // 太阳直射点：小核 + 一圈环。1−cosθ ≈ θ²/2，用它省掉 acos。
  // 尺寸刻意做小（核 1.5°、环 4°）：它是个「刻度」，不是装饰
  float sd = 1.0 - dot(N, sun);
  float core = smoothstep(0.00035, 0.00008, sd);
  float ring = smoothstep(0.0026, 0.00195, sd) * smoothstep(0.00090, 0.00145, sd);
  col += vec3(1.0, 0.86, 0.58) * (core * 1.0 + ring * 0.5);

  // 城市点：实心 + 柔光。数量由 uCityCount 控制，空槽不进入循环
  for (int i = 0; i < ${MAX_CITY_POINTS}; i++) {
    if (i >= uCityCount) break;
    vec4 cc = uCities[i];
    float dc = 1.0 - dot(N, cc.xyz);
    vec3 tint = cc.w > 0.5 ? uColB : uColA;
    col += tint * smoothstep(0.0018, 0.0006, dc);
    col += tint * smoothstep(0.0120, 0.0, dc) * 0.20;
  }

  // 球缘 1.5px 软化：ray-sphere 的边界是硬切（disc 的符号突变），
  // 不做这一步在低 DPR 屏幕上会看到一圈台阶。
  //
  // 这里必须和球外分支**代数连续**：rr→1 时球内输出要等于球外输出，
  // 否则球缘会出现一圈比夜面还亮的青色描边（踩过：用固定 halo 色混合，
  // 夜面边缘直接被提亮成 #1a2634，整颗球看起来像被打了光）。
  float rr = length(p) / Rs;
  float cover = 1.0 - smoothstep(1.0 - aa / Rs, 1.0, rr);
  float haloEdge = exp(-pow((rr - 1.06) / 0.105, 2.0)) * (0.18 + 0.82 * side);
  vec3 outCol = mix(vec3(0.12, 0.40, 0.50) * haloEdge, col, cover);
  float outAlpha = mix(haloEdge * 0.30, 1.0, cover);
  gl_FragColor = vec4(outCol, outAlpha);
}`;

/* ── GL 辅助 ──────────────────────────────────────────── */

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('createShader failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) ?? '(no log)';
    gl.deleteShader(sh);
    throw new Error(`shader compile failed: ${log}`);
  }
  return sh;
}

function linkProgram(
  gl: WebGLRenderingContext,
  vertSrc: string,
  fragSrc: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('createProgram failed');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) ?? '(no log)';
    gl.deleteProgram(prog);
    throw new Error(`program link failed: ${log}`);
  }
  return prog;
}

/** 把陆地掩码 PNG 变成纹理。失败时抛错，由调用方降级。 */
async function loadMaskTexture(gl: WebGLRenderingContext, url: string): Promise<WebGLTexture> {
  const img = new Image();
  img.decoding = 'async';
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`mask load failed: ${url}`));
  });
  img.src = url;
  await loaded;

  const tex = gl.createTexture();
  if (!tex) throw new Error('createTexture failed');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  // S 方向环绕（经度跨日界线），T 方向夹紧（纬度不循环）
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}

/* ── 投影（JS 侧，必须与 shader 完全一致） ─────────────── */

interface Projection {
  /** 相对 canvas 的 0–1 坐标 */
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
}

function project(
  lat: number,
  lng: number,
  spin: number,
  pitch: number,
): Projection {
  const la = lat * DEG;
  const lo = lng * DEG;

  // 地理 → 3D
  const px = Math.cos(la) * Math.sin(lo);
  const py = Math.sin(la);
  const pz = Math.cos(la) * Math.cos(lo);

  // rotY(−spin)
  const cs = Math.cos(-spin);
  const ss = Math.sin(-spin);
  const x1 = cs * px + ss * pz;
  const y1 = py;
  const z1 = -ss * px + cs * pz;

  // rotX(pitch)
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const x2 = x1;
  const y2 = cp * y1 - sp * z1;
  const z2 = sp * y1 + cp * z1;

  const depth = CAM_Z - z2;
  if (depth < 0.05) return { x: 0, y: 0, visible: false };

  const f = FOCAL / depth;
  const ndcX = x2 * f;
  const ndcY = y2 * f;

  // 法线（旋转不改变长度，仍是单位向量）与「点到相机」的夹角
  const vx = x2;
  const vy = y2;
  const vz = z2 - CAM_Z;
  const vlen = Math.hypot(vx, vy, vz) || 1;
  const facing = -((x2 * vx + y2 * vy + z2 * vz) / vlen);

  return {
    x: ndcX * 0.5 + 0.5,
    y: 0.5 - ndcY * 0.5,
    // 留 0.06 的余量：标签有宽度，法线刚过地平线时整块露出来会像贴边浮着
    visible: facing > 0.06,
  };
}

/** 经度的环形平均，处理跨日界线（北京 116° 与洛杉矶 −118° 的短弧在太平洋上） */
function circularMeanLng(lngs: readonly number[]): number {
  let x = 0;
  let y = 0;
  for (const lng of lngs) {
    x += Math.cos(lng * DEG);
    y += Math.sin(lng * DEG);
  }
  return (Math.atan2(y, x) * 180) / Math.PI;
}

/** 最短角差，结果落在 (−180, 180] */
function shortestAngle(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/* ── 主体 ─────────────────────────────────────────────── */

export function mountGlobe(canvas: HTMLCanvasElement, options: Options = {}): GlobeHandle {
  const host = canvas.parentElement;
  if (!host) throw new Error('globe: canvas 必须有父容器');

  const gl = (canvas.getContext('webgl', {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: 'low-power',
  }) ?? canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;

  if (!gl) throw new Error('globe: WebGL 不可用');

  // uniform 数量在极老设备上可能不够（本 shader 用到 8+1+1+1+1+1 = 13 个 vec4 槽位）
  const maxVec = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number;
  if (maxVec < 16) throw new Error(`globe: uniform 预算不足 (${maxVec})`);

  const program = linkProgram(gl, VERT, FRAG);

  const loc = {
    res: gl.getUniformLocation(program, 'uRes'),
    cam: gl.getUniformLocation(program, 'uCam'),
    sun: gl.getUniformLocation(program, 'uSun'),
    map: gl.getUniformLocation(program, 'uMap'),
    cities: gl.getUniformLocation(program, 'uCities'),
    cityCount: gl.getUniformLocation(program, 'uCityCount'),
    colA: gl.getUniformLocation(program, 'uColA'),
    colB: gl.getUniformLocation(program, 'uColB'),
  };
  const aPos = gl.getAttribLocation(program, 'aPos');

  // 覆盖全屏的单个大三角形
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  gl.useProgram(program);
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const animate = !options.reducedMotion;

  let cities: readonly (GlobeCity | null)[] = [];
  let spin = 58 * DEG; // 北京 116.4 与伦敦 −0.1 的环形中点
  let pitch = 0.20;
  let spinVel = 0;
  let pitchVel = 0;
  let targetSpin: number | null = null;
  let mode: SpinMode = 'follow';

  let cw = 0;
  let ch = 0;
  let destroyed = false;
  let running = false;
  let raf = 0;
  let lastFrame = 0;
  let sunVec: readonly [number, number, number] = [0, 0, 1];
  let sunPoint: SubsolarPoint = { lat: 0, lng: 0 };
  let nextSunAt = 0;

  // 拖拽状态。必须在 `frame` 之前声明：`frame` 每帧都会读它，
  // 放到后面虽然运行时不炸（闭包），但 TS 的 use-before-declare 检查会拦。
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  const anchors = new Map<string, HTMLDivElement>();
  const lastTransform = new Map<string, string>();

  /* 尺寸 */

  const measure = (): void => {
    const rect = host.getBoundingClientRect();
    cw = Math.max(1, Math.round(rect.width));
    ch = Math.max(1, Math.round(rect.height));
  };

  const syncCanvasSize = (): void => {
    const w = Math.round(cw * dpr);
    const h = Math.round(ch * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  /* 锚点 */

  const ensureAnchor = (id: string): HTMLDivElement => {
    let el = anchors.get(id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'globe-anchor';
      el.dataset.globeAnchor = id;
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText =
        'position:absolute;left:0;top:0;width:1px;height:1px;pointer-events:none;will-change:transform';
      host.appendChild(el);
      anchors.set(id, el);
    }
    return el;
  };

  const dropAnchor = (id: string): void => {
    const el = anchors.get(id);
    if (!el) return;
    el.remove();
    anchors.delete(id);
    lastTransform.delete(id);
  };

  /* 渲染 */

  const updateSun = (now: number): void => {
    if (options.sunOverride) {
      sunPoint = { lat: options.sunOverride.lat, lng: options.sunOverride.lng };
      sunVec = latLngToVector(sunPoint.lat, sunPoint.lng);
      return;
    }
    if (now < nextSunAt) return;
    nextSunAt = now + 10_000;
    const at = Date.now();
    sunVec = subsolarVector(at);
    sunPoint = subsolarPoint(at);
  };

  const cityBuffer = new Float32Array(MAX_CITY_POINTS * 4);

  const uploadCities = (): void => {
    const present = cities.filter((c): c is GlobeCity => c !== null);
    const n = Math.min(present.length, MAX_CITY_POINTS);
    for (let i = 0; i < n; i += 1) {
      const c = present[i]!;
      const la = c.lat * DEG;
      const lo = c.lng * DEG;
      cityBuffer[i * 4 + 0] = Math.cos(la) * Math.sin(lo);
      cityBuffer[i * 4 + 1] = Math.sin(la);
      cityBuffer[i * 4 + 2] = Math.cos(la) * Math.cos(lo);
      cityBuffer[i * 4 + 3] = i % 2; // 颜色索引：槽 0 薄荷 / 槽 1 琥珀
    }
    gl.uniform4fv(loc.cities, cityBuffer);
    gl.uniform1i(loc.cityCount, n);
    gl.uniform3f(loc.colA, 0.18, 0.9, 0.77);
    gl.uniform3f(loc.colB, 1.0, 0.72, 0.3);
  };

  const syncAnchors = (): void => {
    for (const city of cities) {
      if (!city) continue;
      const el = anchors.get(city.id);
      if (!el) continue;
      const p = project(city.lat, city.lng, spin, pitch);
      const tx = `${(p.x * cw).toFixed(2)}px, ${(p.y * ch).toFixed(2)}px`;
      const prev = lastTransform.get(city.id);
      if (prev !== tx) {
        el.style.transform = `translate3d(${tx}, 0)`;
        lastTransform.set(city.id, tx);
      }
      el.style.setProperty(`--globe-vis-${city.id}`, p.visible ? '1' : '0');
    }
  };

  const draw = (): void => {
    if (cw < 2 || ch < 2) return;
    gl.uniform2f(loc.res, canvas.width, canvas.height);
    gl.uniform4f(loc.cam, spin, pitch, CAM_Z, FOCAL);
    gl.uniform3f(loc.sun, sunVec[0], sunVec[1], sunVec[2]);
    gl.uniform1i(loc.map, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const frame = (now: number): void => {
    if (destroyed || !running) return;

    const dt = lastFrame === 0 ? 16.7 : Math.min(now - lastFrame, 100);
    lastFrame = now;

    updateSun(now);

    if (!dragging) {
      if (mode === 'spin' && animate) {
        spin -= dt * SPIN_DEG_PER_MS * DEG;
      }
      spin += spinVel;
      pitch += pitchVel;
      spinVel *= INERTIA;
      pitchVel *= INERTIA;
      if (Math.abs(spinVel) < 1e-5) spinVel = 0;
      if (Math.abs(pitchVel) < 1e-5) pitchVel = 0;
    }

    // 自转模式下不做「对准城市」的缓动，否则两个角速度互相打架
    if (mode === 'follow' && targetSpin !== null && !dragging) {
      const diff = shortestAngle(spin / DEG, targetSpin);
      // 缓动：差值足够小就吸附，避免无限趋近
      if (Math.abs(diff) < 0.08) {
        spin = targetSpin * DEG;
        targetSpin = null;
      } else {
        spin += diff * Math.min(0.12, dt / 140) * DEG;
      }
    }

    pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));

    gl.useProgram(program);
    draw();
    syncAnchors();

    raf = requestAnimationFrame(frame);
  };

  const start = (): void => {
    if (running || destroyed) return;
    running = true;
    lastFrame = 0;
    raf = requestAnimationFrame(frame);
  };
  const stop = (): void => {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  /* 交互 */

  const onPointerDown = (event: PointerEvent): void => {
    dragging = true;
    spinVel = 0;
    pitchVel = 0;
    targetSpin = null;
    lastX = event.clientX;
    lastY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
    // 用户一旦拖动，就退出「跟随」，否则松手后会被拉回原位
    mode = 'spin';
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!dragging) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;

    const k = DRAG_GAIN / Math.max(cw, 280);
    // 向右拖 = 让大陆向右走 = 中心经度向西 = spin 减小
    spin -= dx * k;
    pitch += dy * k * 0.72;
    spinVel = -dx * k;
    pitchVel = dy * k * 0.72;

    // 立刻重绘一帧，拖动时不等 rAF（低帧率设备上手感差别很大）
    if (!running) {
      draw();
      syncAnchors();
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    canvas.style.cursor = 'grab';
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  };

  canvas.style.cursor = 'grab';
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  const onHostClick = (event: Event): void => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-globe-slot]');
    if (!target) return;
    const slot = Number(target.dataset.globeSlot);
    if (Number.isInteger(slot)) options.onPick?.(slot);
  };
  host.addEventListener('click', onHostClick);

  /* 可见性：滚出视口 / 切到后台就停渲染 */

  const io = new IntersectionObserver(
    (entries) => {
      const visible = entries.some((e) => e.isIntersecting);
      if (visible && !document.hidden) start();
      else stop();
    },
    { rootMargin: '120px' },
  );
  io.observe(host);

  const onVisibility = (): void => {
    if (document.hidden) stop();
    else start();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const ro = new ResizeObserver(() => {
    const prevW = cw;
    const prevH = ch;
    measure();
    if (cw !== prevW || ch !== prevH) {
      syncCanvasSize();
      draw();
      syncAnchors();
    }
  });
  ro.observe(host);

  measure();
  syncCanvasSize();

  /* 启动 */

  const maskUrl = options.maskUrl ?? `${import.meta.env.BASE_URL}earth-mask.png`;

  const ready = (async (): Promise<void> => {
    const tex = await loadMaskTexture(gl, maskUrl);
    if (destroyed) {
      gl.deleteTexture(tex);
      return;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    updateSun(performance.now());
    // 首帧同步画一次，保证 ready resolve 时像素已经在 canvas 上
    draw();
    syncAnchors();
    start();
  })();

  // 纹理没到时也不要静默失败：把错误抛给调用方，由它降级成静态球
  ready.catch(() => {});

  return {
    ready,
    setCities(next) {
      cities = next;
      const kept = new Set(next.filter((c): c is GlobeCity => c !== null).map((c) => c.id));
      for (const id of [...anchors.keys()]) {
        if (!kept.has(id)) dropAnchor(id);
      }
      for (const c of next) {
        if (c) ensureAnchor(c.id);
      }
      uploadCities();
      if (running) {
        draw();
        syncAnchors();
      }
      // 换城市是明确的意图，镜头必须跟过去（缓动，不瞬移）。
      // 这里不顺带把 mode 设回 'follow'：用户刚拖过球就换城市的话，
      // 视角该听用户的还是听新城市的？答案是后者——他要看的是新城市。
      const present = next.filter((c): c is GlobeCity => c !== null);
      if (present.length > 0) {
        targetSpin = circularMeanLng(present.map((c) => c.lng));
      }
    },
    focus(list) {
      if (list.length === 0) return;
      mode = 'follow';
      targetSpin = circularMeanLng(list.map((c) => c.lng));
    },
    anchor(id) {
      return anchors.get(id) ?? null;
    },
    setSpinMode(next) {
      mode = next;
      if (next === 'follow') {
        const present = cities.filter((c): c is GlobeCity => c !== null);
        if (present.length > 0) targetSpin = circularMeanLng(present.map((c) => c.lng));
      } else {
        targetSpin = null;
      }
    },
    sun() {
      return sunPoint;
    },
    spinDeg() {
      return spin / DEG;
    },
    destroy() {
      destroyed = true;
      stop();
      io.disconnect();
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      host.removeEventListener('click', onHostClick);
      document.removeEventListener('visibilitychange', onVisibility);
      for (const id of [...anchors.keys()]) dropAnchor(id);
      gl.deleteBuffer(quad);
      gl.deleteProgram(program);
    },
  };
}
