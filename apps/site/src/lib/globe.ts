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
import { layoutLabels, type LabelItem, type LabelPlace } from './globe-labels';
import type { CityAreaSet } from './city-areas';
import { focusSpinLng } from './geo';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

/** 视场角。42° 在「够立体」与「边缘畸变小」之间，是 60 与 30 的折中。 */
const FOV = 42 * DEG;
const FOCAL = 1 / Math.tan(FOV / 2);
/** 相机到球心距离（球半径为 1）。球在屏幕上的半径 = FOCAL / √(CAM_Z²−1) ≈ 0.904 半高 */
const CAM_Z = 3.05;
const SPHERE_RADIUS_NDC = FOCAL / Math.sqrt(CAM_Z * CAM_Z - 1);

/** 缩放范围（批次3）：camZ 越小球越大。1.55 ≈ 球占满视口看局部，6.2 ≈ 球缩成小半屏看全球 */
const CAM_Z_MIN = 1.55;
const CAM_Z_MAX = 6.2;
/** 滚轮/按钮缩放的每档倍率与平滑系数 */
const ZOOM_STEP = 1.22;
const ZOOM_EASE = 0.22;

/**
 * 边界距离场的纹理宽度（texel）。**必须与 `scripts/gen-earth-borders.py`
 * 里的 W 一致**——shader 用它把「离线的距离」换算成屏幕像素。
 */
const BORDER_TEX_W = 2048;

/** 真实自转：每小时 15° */
const SPIN_DEG_PER_MS = 15 / 3_600_000;

/** 拖拽灵敏度：球越小，同样的像素位移要转更多角度 */
const DRAG_GAIN = 3.2;
/** 惯性衰减（每 16.7ms 乘以该系数） */
const INERTIA = 0.92;
const PITCH_LIMIT = 1.15;

/**
 * 地球上最多放多少个城市标记。ACCEPTANCE M5-1 要求 ≥12 个；16 个是推荐城市的量，
 * 另加用户所选（若所选不在推荐里，总数仍是 16）。
 *
 * 标记不在 shader 里画：它们是 DOM 元素（见 CSS 的 `.globe-label::before`），
 * 位置由本模块每帧用与 shader 完全相同的投影公式算出来。
 * 曾经把点放进 shader（uniform 数组 + 逐片元循环），16 个点让首帧光栅多出
 * 几十毫秒——而屏幕上恒定大小的 DOM 点既不受透视压缩影响，也更省电。
 */
const MAX_CITY_POINTS = 16;

/* 定位点配色（用户要求：橙色 → 紫色）。
 * 球面已有两套颜色语义——薄荷=已选的主要城市，暖黄=还没点亮的城市，
 * 紫色与这两套都拉开距离，用户仍能一眼分出哪个是自己。 */
const HERE_COLOR = '#b388ff';
const HERE_TEXT = '#e9d5ff';

/**
 * 城市层（城市点 + 城市名 + 光斑）的显现区间，按 zoom = (CAM_Z_MAX−camZ)/(MAX−MIN)。
 *
 * 默认视角 zoom≈0.677 —— 必须落在区间外（大球只留洲界/国界，这是用户
 * 第 4 条反馈的原始要求）；滚一格（×1.22）后 zoom≈0.795，混到 0.47，
 * 屏幕上已经是一片看得见的城市点；0.90 满显。
 *
 * 这两个数被 `globe-shader.test.ts` 直接读去做数值验算：曾经把起点定在
 * 0.72 而滚轮的单格只到 0.70 附近，用户滚了也说「没实现」。
 */
export const CITY_LAYER_FROM = 0.7;
export const CITY_LAYER_FULL = 0.9;

/** zoom（0 远、1 近）→ 城市层显现比例 0–1。shader 光斑与 canvas 点共用同一档 */
export function cityLayerMix(zoom: number): number {
  return Math.max(0, Math.min(1, (zoom - CITY_LAYER_FROM) / (CITY_LAYER_FULL - CITY_LAYER_FROM)));
}

export interface GlobeCity {
  /** 稳定 id，用于锚点与 data 属性（只能含 [a-z0-9-]） */
  readonly id: string;
  readonly zone: string;
  readonly city: string;
  readonly lat: number;
  readonly lng: number;
  /**
   * 点的层级，决定颜色与大小：
   * 0 = 普通城市点（中性白）
   * 1 = 已选城市 A（薄荷）  2 = 已选城市 B（琥珀）
   */
  readonly tier: 0 | 1 | 2;
  /** 标签占位的优先级，越大越先占。已选城市应远高于普通城市 */
  readonly priority: number;
  /**
   * true = 标签必须常显（四个位置都冲突时挤着也显示，M5-5「信息不丢」）
   * false = 放得下才常显，放不下退回「悬停/聚焦展开」
   */
  readonly mandatory: boolean;
}

export type SpinMode = 'follow' | 'spin';

/**
 * 城市层（用户第 7 条反馈）的一个点。
 *
 * 与 `GlobeCity` 是两回事：`GlobeCity` 是**会展开时间卡与钉子**的 16 个主角，
 * 这里是「地图上的城市这一层」——几百个只有点（近景再带名字）的次级城市。
 * 用 canvas 画而不是 DOM：几百个绝对定位元素每帧改 transform，在 4× CPU 节流的
 * 机器上会把主线程吃满；canvas 一次 clear + N 个 arc 便宜一个数量级。
 */
export interface GlobeCityDot {
  /** 城市页 slug，也是「点亮」时加进对比槽的键 */
  readonly slug: string;
  readonly lat: number;
  readonly lng: number;
  /** 城市名（按当前语言）。近景才画，远景只画点 */
  readonly name: string;
  /** 0–3：越大越是「主要城市」，决定点半径与名字的优先权 */
  readonly rank: number;
}

export interface GlobeHandle {
  /** 首帧画完（纹理已就绪）。ClockApp 等它再摘掉占位球，避免白块跳变。 */
  readonly ready: Promise<void>;
  /**
   * 更新城市列表（扁平数组，不再有「槽位」概念——槽位是页面层的事）。
   * id 相同的锚点会被复用，标签 DOM 不重建，焦点与悬停状态不丢。
   */
  setCities(next: readonly GlobeCity[]): void;
  /**
   * 城市层（第 7 条反馈）：几百个次级城市点，**只在放大时**出现。
   *
   * 为什么单独一层而不是并进 `setCities`：`setCities` 每个城市要建锚点、量标签、
   * 跑避让布局，上限 16；城市层是「面上的分布」，要的是几百个廉价点。
   * 两者混在一起，结果就是「要么只有 16 个点、要么布局器被 400 个标签拖死」。
   */
  setCityDots(next: readonly GlobeCityDot[]): void;
  /**
   * 城市区域（第 8 条反馈：要「城市的区域划分」，不是团团黄雾）。
   *
   * 传 null 表示还没加载/加载失败，此时只画点，不画区域。
   */
  setCityAreas(next: CityAreaSet | null): void;
  /**
   * 已选城市的 slug 集合：这些城市的黄点不再画（改由 DOM 标签画薄荷点）。
   * 这就是用户说的「点亮」——同一个位置从黄点变成薄荷点。
   */
  setPicked(slugs: readonly string[]): void;
  /**
   * 屏幕坐标 → 命中哪个城市层点（clientX/Y，视口坐标系）。
   *
   * 城市层是 canvas，没有 DOM 元素可点，所以命中检测必须由渲染器给出：
   * 用户第 9 条反馈「武汉、广州这些点看得见却点不了，只能去侧边栏搜」。
   */
  dotAt(clientX: number, clientY: number): string | null;
  /**
   * 「你在这里」（第 5 条反馈）：访问者的真实位置，**常显**、与城市点区分开。
   *
   * 传 null 清除。位置不吸附到最近的城市——用户要的是「我在球上的哪个点」，
   * 吸到城市名上反而告诉他一个错的位置（市界内 20km 外的人会被标到市中心）。
   */
  setHere(point: { lat: number; lng: number; label: string } | null): void;
  /** 视角对准这些城市的中点 */
  focus(cities: readonly GlobeCity[]): void;
  /** 视角对准某条经线（定位到访客位置后转过去用） */
  focusLng(lng: number): void;
  /**
   * 取某个城市的「锚点元素」。本模块每帧更新它的 `transform` 与
   * `data-visible`，并做标签避让后写入 `data-place` / `data-shown`。
   * 页面层把下面这个结构塞进去即可：
   *
   *   <button class="globe-label" data-globe-city="<id>">
   *     <span class="box" data-globe-box>…城市名 + 时间…</span>
   *   </button>
   *
   * 按钮是点上的命中区（约 18×18），`.box` 是悬停/常显时展开的标签；
   * 布局器量的是 `[data-globe-box]` 的尺寸。
   *
   * 为什么是方法而不是具名导出：Rollup 会把动态 import 模块里
   * 「只通过属性访问」的导出摇掉（实测 `anchorFor` 运行时 undefined）。
   */
  anchor(id: string): HTMLElement | null;
  /** 标签内容变了（城市名、字号、语言切换）→ 清掉尺寸缓存，下一帧重量 */
  invalidateLabelSizes(): void;
  /**
   * 离某个视口坐标最近的可见城市（13px 以内），没有则返回 null。
   *
   * 页面层处理点击时要用它，而不是 `event.target`：命中区是点上的 18×18，
   * 相邻城市的点却可能只差几个像素，盖在上面的按钮不一定是用户想点的那个。
   */
  cityAt(clientX: number, clientY: number): string | null;
  /** 'follow' = 视角锁定选中城市（默认）；'spin' = 真实自转（M5-4 取证用） */
  setSpinMode(mode: SpinMode): void;
  /**
   * 任意经纬度的当前**画布像素**投影（相对 stage 左上角）。飞行弧线用：
   * 每帧把大圆插值点投到 SVG 层，与 shader 同一套公式。
   * alt > 0 把点抬离地表（弧线的拱高）。
   *
   * 返回的是像素而不是 0–1：横向按高度换算（球面是圆的），
   * 调用方自己乘宽高会把弧线在宽屏上拉成椭圆。
   */
  projectPoint(lat: number, lng: number, alt?: number): { x: number; y: number; visible: boolean };
  /** 时间漫游（批次3）：分钟偏移 ±720，null 恢复真实时钟 */
  setSunOffset(minutes: number | null): void;
  /**
   * 边界三通道「最大权重」（批次1，主页专属）：[国界, 洲界, 时区界]，0–1。
   * 实际显示值由渲染器按 camZ 分级（远景洲界、中景+国界、近景+时区界）。
   */
  setBorderWeights(weights: readonly [number, number, number]): void;
  /**
   * 缩放（批次3）。factor<1 放大、>1 缩小；page 的 +/− 按钮与双击复用它。
   * 结果 clamp  CAM_Z_MIN..CAM_Z_MAX，平滑缓动到目标。
   */
  zoomBy(factor: number): void;
  /** 当前缩放级别 0（最远）..1（最近），供 UI 显示档位 */
  zoomLevel(): number;
  /** 当前地球投影半径（stage 像素），供月球等覆盖层对齐 */
  earthRadiusPx(): number;
  /** 回正到默认缩放（ marched CAM_Z） */
  zoomReset(): void;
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

interface AvoidRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface Options {
  reducedMotion?: boolean;
  /** 进场推近动画（默认开）。reducedMotion 时一律关闭 */
  intro?: boolean;
  /** 陆地掩码地址，默认 `${BASE_URL}earth-mask.png` */
  maskUrl?: string;
  /**
   * 边界纹理地址（R=国界 G=洲界 B=时区界）。仅主页传；二级页不传 → 用基础 shader，
   * 渲染路径与成本完全不变。传入后 shader 多一次纹理采样 + 一次 mix。
   */
  bordersUrl?: string;
  /**
   * 城市层开关（矢量区域面 + 次级城市点，两张叠在主 canvas 之上的 2D canvas）。
   * 仅主页传；二级页不传 → 不建画布、不拉 `city-areas.bin`，零开销。
   *
   * 早先这里是 `citiesUrl`，指一张 4096×2048 的城市光斑贴图。第 8 条反馈把
   * 城市层改成矢量后，那张图的视觉贡献归零，却仍在下载、占 32 MB 显存、
   * 每帧被 shader 采样一次——所以改成布尔开关，贴图整条链路退役。
   */
  cityLayer?: boolean;
  /**
   * 经纬网（地球仪的经线与纬线）。
   *
   * 这是「地球仪」与「卫星照片」最直接的几何差别——卫星照片上没有这层刻度，
   * 加上它，「这是一颗球 / 这是一件仪器」的读法立刻成立。间距按缩放自动分级
   * （60°→30°→15°→10°），保证网格在任何缩放级别都是疏朗的细线。
   *
   * 默认关闭：二级页的小球体上，网格只是噪声。
   */
  graticule?: boolean;
  /**
   * 覆盖太阳直射点（度）。只为两件事存在：
   * 1. ACCEPTANCE M5-3 的取证——必须在春分/夏至/秋分三个时刻各截一张图，
   *    而「等到夏至」不是一个可执行的测试方案；
   * 2. 以后的「看看那天太阳在哪」演示。
   *
   * 传 null/undefined 时按真实时钟走 `solar.ts`。
   */
  sunOverride?: { lat: number; lng: number } | null;
  /** GPU 重置后重建资源。默认不处理；页面传入后通常会 reload 一次。 */
  onContextRestored?: () => void;
  /**
   * 标签必须避开的屏幕矩形（相对 stage 左上角）。首页用来避开标题/副标题，
   * 二级页不传 → 行为与之前完全一致。
   */
  avoid?: () => readonly AvoidRect[];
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
/**
 * 片元着色器。导出仅为测试（GLSL 语法防回归：尾逗号等 TS 合法但 GLSL 非法的写法），
 * 运行时无额外成本——懒加载模块内不构建 WebGL 上下文。
 */
const FRAG_BASE = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2  uRes;      // drawingBuffer 尺寸（物理像素）
uniform vec4  uCam;      // x=spin(rad) y=pitch(rad) z=camZ w=focal
uniform vec3  uSun;      // 太阳方向（地理空间单位向量）
uniform sampler2D uMap;  // 陆地掩码：1=陆地 0=海洋
uniform float uGridStep; // 经纬网间距（度）；0 = 不画
/*__BORDER_UNIFORMS__*/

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
     *
     * 华丽化（批次2）：辉光双色——向阳侧青蓝（大气散射的主色），
     * 背阳侧偏深蓝紫（地球阴影投在大气上的那圈）。still 保持代数连续：
     * 颜色只依赖 side，球缘内侧的 haloEdge 分支用同一个表达式。
     *
     * 宽度 0.105 → 0.16：辉光在数学上是个高斯，宽度越窄峰值越陡，
     * 屏幕上就是一根亮管。放宽之后它才读作「一层气」，而不是「一条边」。
     * 强度同步降一档（0.38 → 0.26），避免整颗球看起来泡在光里。
     */
    float d = length(p) / Rs;
    // 0.18 的基底：向阳侧才该亮，但完全不留给夜面的话球会直接融进背景，
    // 用户看不出这是一颗球。这个值练过：0 太隐形，0.3 又变成发光气泡。
    float halo = exp(-pow((d - 1.08) / 0.16, 2.0)) * (0.18 + 0.82 * side);
    vec3 haloCol = mix(vec3(0.10, 0.14, 0.36), vec3(0.16, 0.55, 0.62), side);
    gl_FragColor = vec4(haloCol * halo, halo * 0.26);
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

  /*
   * 四象限底色：昼海更蓝、昼陆更鲜；夜海带蓝紫、夜陆微暖，
   * 让夜面的灯光有「有人居住」的底子。夜面不能压到纯黑：页面背景 #0d131f
   * 本身就很深，球比背景还暗就会「凹」下去，看起来像一块洞而不是一颗行星。
   *
   * 色彩预算 —— **明度阶梯**比色相数量更重要：
   * 陆地原来用饱和薄荷（0.205, 0.615, 0.520），与「已选城市」的薄荷点
   * （#2ee6c5）同源，两者在同一颗球上抢同一个读法：用户分不清
   * 「这一块亮绿是陆地还是我的城市」。把陆地压成沉稳的青绿
   * （饱和度降约 1/3，明度降约 1/4），薄荷点就成了画面上**唯一**
   * 的高饱和薄荷，语义立刻干净。
   */
  vec3 daySea    = vec3(0.038, 0.128, 0.196);
  vec3 dayLand   = vec3(0.180, 0.470, 0.412);
  vec3 nightSea  = vec3(0.030, 0.052, 0.096);
  vec3 nightLand = vec3(0.093, 0.109, 0.132);

  vec3 col = mix(mix(nightSea, daySea, day), mix(nightLand, dayLand, day), land);

  /*
   * 海岸线：1-bit 掩码经线性过滤后，边缘是 0→1 的一小段渐变，取 |land−0.5|
   * 的窄带就是一条天然的等值线，不需要额外的边缘检测通道。
   *
   * 带宽必须按**屏幕像素**给。以前写死 0.02–0.34（纹理空间），在掩码开 mipmap
   * 之后失效了：缩小视角时一个屏幕像素平均了 2 个 texel，等值带被摊到 3–4 px，
   * 陆地边缘看起来在发光，像贴了荧光贴纸。landStep = 一个屏幕像素对应的 land
   * 变化量，用它归一化，带宽就恒定在 1 px 左右。
   */
  float landStep = max(2.0 * 4096.0 / (TAU * Rs * uRes.y), 0.004);
  float shore = 1.0 - smoothstep(landStep * 0.05, landStep * 0.55, abs(land - 0.5) * 2.0);
  col += vec3(0.22, 0.62, 0.68) * shore * (0.05 + 0.17 * day);

  // 陆地微纹理：纯色块看起来像贴纸。用哈希噪点给一点「地表」的感觉。
  // 网格加密到 0.25°：原来 1° 的格子在滚轮放大到 camZ=1.55 后会变成几十像素的
  // 大方块（马赛克），加密后放大仍是细腻颗粒。幅度压到 ±3%，避免磨砂玻璃感。
  vec2 cell = floor(vec2(lng, lat) * 229.183);
  float grain = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
  col *= 1.0 + (grain - 0.5) * 0.06 * land;

  /*
   * 经纬网：地球仪与卫星照片最直接的几何差别。卫星照片没有这层网格，
   * 它一出现，「这是一颗球 / 这是一件仪器」的读法立刻成立。
   *
   * 线宽必须按**屏幕像素**给，否则缩放时要么糊成宽带、要么碎成点。
   *
   * 「每像素跨多少度」不能直接用 fwidth(lat) / fwidth(lng)：
   * lng = atan2(N.x, N.z) 在 ±180° 处跳变，那一列像素的 fwidth 会变成
   * 360°，于是一条假亮线竖在日期变更线上。
   *
   * 改成对三维法线 N 求导：N 处处连续，导数没有跳变。
   *   dφ/dx = dN.y / cosφ            （φ = asin(N.y)）
   *   dλ/dx = (N.z·dN.x − N.x·dN.z) / (N.x²+N.z²)   （λ = atan2(N.x, N.z)）
   * 取 x、y 两个方向的合模，得到「每像素跨多少度」，再和「离最近网格线
   * 多少度」相除，就是离网格线多少个屏幕像素。
   */
  #ifdef GLOBE_DERIV
  {
    float gStep = uGridStep;
    if (gStep > 0.0) {
      float latDeg = lat * 57.2957795;
      float lngDeg = lng * 57.2957795;
      // 到最近一条纬线 / 经线的度数差
      float dLat = abs(fract(latDeg / gStep + 0.5) - 0.5) * gStep;
      float dLng = abs(fract(lngDeg / gStep + 0.5) - 0.5) * gStep;

      float cosLat = max(cos(lat), 1e-3);
      float invXZ = 1.0 / max(N.x * N.x + N.z * N.z, 1e-8);
      // 纬度的每像素变化率（度/像素）
      float gLat = length(vec2(dFdx(N.y), dFdy(N.y))) / cosLat * 57.2957795;
      // 经度的每像素变化率（度/像素）
      float gLng = length(vec2(
        N.z * dFdx(N.x) - N.x * dFdx(N.z),
        N.z * dFdy(N.x) - N.x * dFdy(N.z)
      )) * invXZ * 57.2957795;

      // 离网格线多少个屏幕像素
      float pxLat = dLat / max(gLat, 1e-4);
      float pxLng = dLng / max(gLng, 1e-4);
      // 线半宽约 1 个像素：0.25 像素内满亮，1.1 像素外全灭。
      // 上限卡在 1.1 是为了防止「线宽随缩放变粗」——近景时线该是 1px 而不是 3px。
      float latBand = 1.0 - smoothstep(0.25, 1.10, pxLat);
      float lngBand = 1.0 - smoothstep(0.25, 1.10, pxLng);
      // 极区经线收敛成一团，真实地球仪也会省略密集经线
      lngBand *= smoothstep(84.0, 74.0, abs(latDeg));

      float grid = max(latBand, lngBand);
      /*
       * 网格要「陆上暗、海上亮」才同时成立。
       *
       * 网格是加色的话，深藏蓝的海洋上很明显，亮绿色的陆地上就被淹掉了
       * —— 同一根线在球的两半边清晰度差好几倍，看起来像画了一半。
       *
       * 真实地球仪的做法就是刻线：浅色面上的线是刻上去的（压暗），
       * 深色面上的线才是亮的（反光）。这里照做——陆地上把颜色乘暗，
       * 海洋上加亮，两边都保持「看得见但不抢戏」。
       */
      vec3 gridInk = vec3(0.66, 0.78, 0.82);
      col = mix(col, col * 0.68, grid * land * (0.45 + 0.35 * day));
      col += gridInk * grid * (1.0 - land) * (0.05 + 0.13 * day);
    }
  }
  #endif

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
   *
   * 指数决定高光斑的角半径：120 意味着 ~15°，在屏幕上就是印度洋里一大团
   * 青色圆斑，像水下探照灯。900（~3.4°）已经是窄亮点了，但仍读作
   * 「一个贴上去的蓝点」——因为它没有渐变尾巴，是硬边圆斑。
   * 这里改到 420（~5.5°）并把强度从 0.55 降到 0.30：
   * 稍大一点、淡一点，才像海面对阳光的镜面反射，而不是一个画上去的圆。
   */
  vec3 V = -rd;
  vec3 Hv = normalize(sun + V);
  float spec = pow(max(dot(N, Hv), 0.0), 420.0) * (1.0 - land) * 0.30;
  col += vec3(0.42, 0.78, 0.86) * spec;

  /*
   * 晨昏带：日落色序的双层渐变——贴着晨昏线的是橙色
   * （低角度阳光穿透大气的散射色），往外过渡到更冷的蓝紫（平流层散射）。
   *
   * 混合比例按 |lam|：离晨昏线越远越冷。
   *
   * 色彩预算：整个球面只允许**一族暖色**（晨昏的橙 + 夜灯的黄 + 太阳点的
   * 米白）与**一族蓝绿**（海、陆、洲界、海岸、高光、大气）+ **中性白**。
   * 原来的紫罗兰（0.45, 0.22, 0.58）是画面里唯一的异色相，一眼就跳出来，
   * 像贴错了色的图层。往蓝紫收（0.34, 0.26, 0.46）——仍是黄昏的冷调，
   * 但落进了蓝绿族的邻域，不再与橙色争夺注意力。
   *
   * 橙本身也收了一档：原来的 (0.98, 0.42, 0.14) 是满饱和的信号橙，
   * 在球缘（视线与球面近乎平行，晨昏线被压缩）会挤成一条又宽又亮的漆带，
   * 读起来像贴了一条胶带而不是大气散射。降到 (0.94, 0.47, 0.20)：
   * 仍然是暖橙，但不那么「冲」，能和其他元素共存。
   */
  float term = exp(-pow(lam / 0.042, 2.0));
  float dusk = exp(-pow(lam / 0.19, 2.0));
  vec3 twilight = mix(
    vec3(0.94, 0.47, 0.20),
    vec3(0.34, 0.26, 0.46),
    clamp(abs(lam) * 7.0, 0.0, 1.0)
  );
  col += twilight * term * 0.40;
  col += twilight * dusk * 0.10;

  /*
   * 夜半球城市灯光：~0.65° 网格的哈希在陆地上撒灯，
   * 只在夜面且 lam < 0（完全入夜）后亮起——刚过晨昏线灯光渐次点亮，
   * 和真实卫星夜景照片的观感一致。灯是「点」不是「格」：
   * 格内再算一次到格中心的距离，避免出现一格格的方块灯。
   *
   * 但「每格一盏」的均匀撒法近景会读成**橙色噪点阵**：密度太高时，
   * 灯与灯之间的暗缝消失，整个夜面变成一层橘色的椒盐。
   * 真实夜景照里的光是**成片的城市群**——亮斑聚成几大团，团与团之间是暗的。
   *
   * 做法：叠一层更粗的「聚落密度场」（~5.5° 网格），
   * 只有落在高密度格里的细灯才亮，且密度场本身也调制灯的疏密。
   * 这样夜面读起来是几片有主次的城市光，而不是满屏噪点。
   */
  float night = 1.0 - day;
  // 聚落密度场：粗网格，每格一个 0..1 的值
  vec2 cityGrid = vec2(lng, lat) * 5.5;
  vec2 cgp = floor(cityGrid);
  float cluster = fract(sin(dot(cgp, vec2(51.7, 289.1))) * 21374.1231);
  // 只有 cluster 高的区域才有灯（阈值 0.42 → 约 58% 的粗格有城市）
  float inhabited = smoothstep(0.42, 0.62, cluster);
  // 细灯：~0.65° 网格
  vec2 lampGrid = vec2(lng, lat) * 90.0;
  vec2 gp = floor(lampGrid);
  float h2 = fract(sin(dot(gp, vec2(127.1, 311.7))) * 43758.5453);
  // 密度门槛随 cluster 浮动：城市群中心密，边缘疏
  float lampThresh = mix(0.93, 0.74, cluster);
  float lamp = step(lampThresh, h2) * land * inhabited;
  vec2 lampF = fract(lampGrid) - 0.5;
  float lampDot = smoothstep(0.30, 0.06, length(lampF));
  float lampGlow = lamp * lampDot * night * smoothstep(0.12, -0.04, lam);
  col += vec3(1.0, 0.72, 0.34) * lampGlow * 0.62;

  /*__BORDER_DRAW__*/

  /*
   * 球缘大气：法线越背离视线越亮。
   *
   * 这里用 **dot(N,-rd)**（法线与视线的夹角）而不是径向距离，
   * 因为它天然贴着「正对相机的那圈轮廓」——径向距离在球心方向也有值，
   * 会把整颗球都提亮。
   *
   * 指数 6 太陡：亮度在最后 1.5% 里从 0 冲到 1，屏幕上就是一条**硬描边**
   * （像给球镶了一圈霓虹管）。但指数 3.5 又太缓 —— 实测球缘内侧 5% 的范围内
   * 绿通道从 8 升到 40，圈出一整条青弧，夜面尤其明显（背光侧本该是暗的）。
   *
   * 5.0 是折中：亮度集中在最外 ~2.5%，读作一层贴着轮廓的薄气，
   * 而不是一圈光晕。
   *
   * 强度也压低（0.80 → 0.30），夜面基底从 0.04 降到 0.02 ——
   * 背光侧的轮廓本该是暗的，那圈青光是「球被打了光」的假象来源。
   */
  float rim = pow(1.0 - clamp(dot(N, -rd), 0.0, 1.0), 5.0);
  col += vec3(0.10, 0.36, 0.46) * rim * (0.02 + 0.30 * day);

  /*
   * 太阳直射点。**只画一个实心点，不画环。**
   *
   * 原来是「小核 + 一圈环」，远景（球缩到 300px）时那一圈环正好读成一只
   * 眼睛——核是瞳孔、环是眼白。地图软件的惯例是画一个标记点，最多加一个
   * 极淡的外晕；环状装饰在这个尺度上只会变成图形。
   */
  float sd = 1.0 - dot(N, sun);
  float core = smoothstep(0.00022, 0.00004, sd);
  float halo = smoothstep(0.0016, 0.00022, sd);
  col += vec3(1.0, 0.88, 0.62) * (core * 0.95 + halo * 0.10);

  // 球缘 1.5px 软化：ray-sphere 的边界是硬切（disc 的符号突变），
  // 不做这一步在低 DPR 屏幕上会看到一圈台阶。
  //
  // 这里必须和球外分支**代数连续**：rr→1 时球内输出要等于球外输出，
  // 否则球缘会出现一圈比夜面还亮的青色描边（踩过：用固定 halo 色混合，
  // 夜面边缘直接被提亮成 #1a2634，整颗球看起来像被打了光）。
  float rr = length(p) / Rs;
  float cover = 1.0 - smoothstep(1.0 - aa / Rs, 1.0, rr);
  // 与球外分支共用同一 haloCol 表达式：rr→1 时两侧输出必须连续（踩过夜面描边的坑）
  float haloEdge = exp(-pow((rr - 1.08) / 0.16, 2.0)) * (0.18 + 0.82 * side);
  // 与球外分支共用同一 haloCol 表达式：rr→1 时两侧输出必须连续（踩过夜面描边的坑）
  vec3 haloCol = mix(vec3(0.10, 0.14, 0.36), vec3(0.16, 0.55, 0.62), side);
  vec3 outCol = mix(haloCol * haloEdge, col, cover);
  float outAlpha = mix(haloEdge * 0.38, 1.0, cover);
  gl_FragColor = vec4(outCol, outAlpha);
}`;

/**
 * 导数扩展前缀。
 *
 * WebGL1 里 `dFdx/dFdy` 属于 `OES_standard_derivatives`：光有 JS 侧
 * `gl.getExtension()` 不够，着色器里还必须显式 `#extension ... : enable`，
 * 否则 GLSL 编译器根本不认识 `dFdx` 这两个函数。
 *
 * `#extension` 指令必须出现在任何非预处理语句之前，所以这段前缀要拼在整个
 * 着色器源码的最前面——放在 `precision` 声明之后会被部分实现拒收。
 *
 * `#define GLOBE_DERIV 1` 与源码里的 `#ifdef GLOBE_DERIV` 配对：拿不到扩展
 * 时不注入这段前缀，那段代码就被预处理跳过，经纬网整体退化为不画。
 */
export const FRAG_DERIV_HEAD = `#extension GL_OES_standard_derivatives : enable
#define GLOBE_DERIV 1
`;

/**
 * 基础 shader（无边界层）。二级页与 globe-shader.test 断言的都是它。
 * 两个 `/*__BORDER_*__*\/` 占位是合法 GLSL 注释，编译期无副作用。
 */
export const FRAG = FRAG_BASE;

/**
 * 带边界层的 shader（仅主页）：编译期字符串替换注入，基础 shader 一个字节不改。
 * 三通道纹理 R=国界 G=洲界 B=时区界，每通道存的是**到该线轴的距离场**，
 * 线宽由 uBorderScale（一个屏幕像素跨多少 texel）在这里换算成像素。
 * 夜面边界压暗一档但保留（否则夜半球没有行政区划感），又不能盖过城市灯光。
 */
export const FRAG_WITH_BORDERS = FRAG_BASE
  .replace(
    '/*__BORDER_UNIFORMS__*/',
    `uniform sampler2D uBorders;
uniform vec3 uBorderMix;
uniform float uBorderScale;
#define SDF_RANGE 8.0`,
  )
  .replace(
    '/*__BORDER_DRAW__*/',
    `  vec2 uv = vec2(0.5 + lng / TAU, 0.5 - lat / PI);
  vec3 bd = texture2D(uBorders, uv).rgb;
  /*
   * 边界是距离场，不是掩码：纹理只回答「离线轴多远（texel）」，线宽在这里
   * 按屏幕像素决定。旧版是二值图，1 度只有 5.7 texel，缩到全球视角时一个
   * 像素跨 2 texel，采样点落在线上是 255、旁边一格是 0，一条连续国界被
   * 打成断续的点阵 —— 「缩小后像素、不精致」就是它。二值图也没有线宽信息，
   * 放大时线宽跟着纹理同比变粗（1.55 倍时 4px 的国界变成 8px 白胶带）。
   *
   * tpp = 一个屏幕像素跨多少 texel；球缘按 1/N·V 补偿（同一块地面在边缘被
   * 压到更少像素上，不补偿的话边缘的线会粗一倍还带台阶）。
   */
  float ndv = max(dot(N, -rd), 0.0);
  float tpp = uBorderScale / max(ndv, 0.15);
  float texPerPx = max(tpp, 1e-4);
  float dCountry   = abs(bd.r - 0.5) * 2.0 * SDF_RANGE / texPerPx;
  float dContinent = abs(bd.g - 0.5) * 2.0 * SDF_RANGE / texPerPx;
  float dZone      = abs(bd.b - 0.5) * 2.0 * SDF_RANGE / texPerPx;
  // 覆盖率 = clamp(半宽 + 0.5 − 距离)：半宽决定视觉线宽，0.5 是抗锯齿过渡。
  // 三条线宽度不同是刻意的——国界要最锐，洲界是「板块」所以更粗更淡，时区最细。
  //
  // 线宽还跟着缩放走：球缩到 330px 时 2.8px 的线会糊成一团、把陆地切成碎块，
  // 而放大到球填满视口时 2px 又显得虚。远景收细、近景放宽，是制图里常见的做法。
  float far = clamp((uCam.z - 1.55) / 4.65, 0.0, 1.0);   // 0 近、1 远（与 CAM_Z_MIN/MAX 同源）
  float wCountry   = mix(0.85, 0.48, far);
  float wContinent = mix(1.15, 0.68, far);
  float wZone      = mix(0.55, 0.34, far);
  float aCountry   = clamp(wCountry + 0.5 - dCountry,   0.0, 1.0) * uBorderMix.x;
  float aContinent = clamp(wContinent + 0.5 - dContinent, 0.0, 1.0) * uBorderMix.y;
  float aZone      = clamp(wZone + 0.5 - dZone,      0.0, 1.0) * uBorderMix.z;
  /*
   * 三层边界的墨色。
   *
   * 色彩预算：球面只允许一族蓝绿 + 一族暖色 + 中性白。
   * 时区界原来用紫（0.82, 0.55, 0.96）——画面里唯一的第二个异色相，
   * 一出现就把视线从「这是一颗有行政划分的球」拉到「这里画错了颜色」。
   * 收成冷蓝（0.46, 0.66, 0.92）：仍是三种线里最「冷」的那根，
   * 与洲界的青、国界的白能分得开，但不再跳出蓝绿族。
   *
   * 洲界（G 通道）画的实际是**大陆海岸轮廓**（同洲合并后取环、裁到陆地内部），
   * 所以它沿着每一条海岸线走。原来用高饱和亮青（0.35, 0.92, 0.82），
   * 与「已选城市」的薄荷点（#2ee6c5 ≈ 0.18, 0.90, 0.77）几乎同色同亮——
   * 结果整圈海岸线在发光，把薄荷点这个唯一的高饱和薄荷抢走了，
   * 球看起来像「发光的霓虹线框」而不是「刻了线的地球仪」。
   *
   * 改成**深青墨**（0.20, 0.46, 0.44）：仍是蓝绿族，但明度压到陆地之下，
   * 读作「陆与海的分界刻线」。海岸线的作用是分隔，不该是画面里最亮的东西。
   */
  vec3 borderInk = vec3(0.92, 0.90, 0.78) * aCountry
                 + vec3(0.20, 0.46, 0.44) * aContinent
                 + vec3(0.46, 0.66, 0.92) * aZone;
  float borderAmt = clamp(aCountry + aContinent + aZone, 0.0, 1.0);
  float borderLight = mix(0.46, 1.0, day);
  col = mix(col, borderInk / max(borderAmt, 1e-4), borderAmt * borderLight * 0.82);`,
  );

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
/**
 * 载入一张掩码/距离场纹理。
 *
 * `mipmap: true` 只给海陆掩码用：4096×2048 的二值图缩到全球视角时一个像素
 * 要跨好几个 texel，没有 mipmap 就只能取其中一格——海岸线会闪、会爬。
 *
 * 距离场纹理**绝对不能**开 mipmap：距离的平均值不是平均距离。mip 一降，
 * 「离国界 3 texel」被抹成「离国界 0.2 texel」，整片大陆会浮起一层假线。
 */
async function loadMaskTexture(
  gl: WebGLRenderingContext,
  url: string,
  mipmap = false,
): Promise<WebGLTexture> {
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
  if (mipmap) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}

/* ── 投影（JS 侧，必须与 shader 完全一致） ─────────────── */

interface Projection {
  /**
   * **以画布高度为单位**的归一化坐标（0–1 在高度方向），不是「x 占宽度几成」。
   *
   * shader 里 `p = (gl_FragCoord.xy * 2 - uRes) / uRes.y`：x 与 y 同除高度，
   * 球在宽屏上才是正圆而不是椭圆。所以 x 的 0.67 表示「离中心 0.67 个半高」，
   * 换算像素时必须乘**高度**（见 `toPx`）。
   */
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
}

/**
 * 归一化投影 → stage 内像素坐标。
 *
 * 曾经两个轴各乘自己的宽高（`p.x * cw`、`p.y * ch`），在 1600×860 的桌面上
 * 把横向拉伸 1.86 倍：北京、伦敦、新加坡的点被甩到球外的夜空里，
 * 悬浮时间卡却还在原处——用户看到的就是「两个点都在飘，没钉在球上」。
 * 球面是圆的，横向也必须按高度换算。
 */
function toPx(p: Projection, cw: number, ch: number): { x: number; y: number } {
  return { x: cw / 2 + (p.x - 0.5) * ch, y: ch / 2 + (p.y - 0.5) * ch };
}

function project(
  lat: number,
  lng: number,
  spin: number,
  pitch: number,
  camZ: number,
  alt = 0,
): Projection {
  const la = lat * DEG;
  const lo = lng * DEG;

  // 地理 → 3D。alt > 0 时把点抬离地表（飞行弧线用），方向不变、半径放大
  const R = 1 + alt;
  const px = Math.cos(la) * Math.sin(lo) * R;
  const py = Math.sin(la) * R;
  const pz = Math.cos(la) * Math.cos(lo) * R;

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

  const depth = camZ - z2;
  if (depth < 0.05) return { x: 0, y: 0, visible: false };

  const f = FOCAL / depth;
  const ndcX = x2 * f;
  const ndcY = y2 * f;

  // 法线（旋转不改变长度，仍是单位向量）与「点到相机」的夹角
  const vx = x2;
  const vy = y2;
  const vz = z2 - camZ;
  const vlen = Math.hypot(vx, vy, vz) || 1;
  const facing = -((x2 * vx + y2 * vy + z2 * vz) / vlen);

  return {
    x: ndcX * 0.5 + 0.5,
    y: 0.5 - ndcY * 0.5,
    // 留 0.06 的余量：标签有宽度，法线刚过地平线时整块露出来会像贴边浮着
    visible: facing > 0.06,
  };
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

  // 移动端切后台 / GPU 进程崩溃会丢上下文。不 preventDefault 就永远不会 restored；
  // 丢上下文期间停掉 rAF，避免每帧对失效的 gl 发命令。
  const onContextLost = (event: Event): void => {
    event.preventDefault();
    stop();
  };
  const onContextRestored = (): void => {
    options.onContextRestored?.();
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  /*
   * WebGL1 里 fwidth/dFdx 属于 OES_standard_derivatives 扩展，**必须先在 JS 侧
   * getExtension 才行**，否则着色器里的 fwidth 编译不过（或静默返回 0）。
   * 经纬网的线宽要按屏幕像素算，靠的就是 fwidth。
   *
   * 拿不到扩展时降级为不画经纬网（gridStep 返回 0），其余功能不受影响。
   */
  const hasDerivatives = gl.getExtension('OES_standard_derivatives') !== null;

  // 基础 shader 用 4 个片元 uniform 槽位（uCam / uSun / uMap / uRes），
  // 带边界版多 2 个（uBorders / uBorderMix）。
  // WebGL 规范保证至少 16 个，这个检查只是为了不让「上限为 0」的假实现混过去。
  const withBorders = Boolean(options.bordersUrl);
  /* 城市层现在纯 canvas 矢量，不参与 shader：它开不开都不影响编译出的变体，
   * 所以下面选变体只看 bordersUrl。 */
  const withCityLayer = Boolean(options.cityLayer);
  const maxVec = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number;
  if (maxVec < (withBorders ? 12 : 8)) throw new Error(`globe: uniform 预算不足 (${maxVec})`);

  const program = linkProgram(
    gl,
    VERT,
    (hasDerivatives ? FRAG_DERIV_HEAD : '') + (withBorders ? FRAG_WITH_BORDERS : FRAG),
  );

  const loc = {
    res: gl.getUniformLocation(program, 'uRes'),
    cam: gl.getUniformLocation(program, 'uCam'),
    sun: gl.getUniformLocation(program, 'uSun'),
    map: gl.getUniformLocation(program, 'uMap'),
    grid: gl.getUniformLocation(program, 'uGridStep'),
    borders: withBorders ? gl.getUniformLocation(program, 'uBorders') : null,
    borderMix: withBorders ? gl.getUniformLocation(program, 'uBorderMix') : null,
    borderScale: withBorders ? gl.getUniformLocation(program, 'uBorderScale') : null,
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

  // 触屏设备把画布像素比压到 1.5：球面是低频渐变，2x 与 1.5x 肉眼几乎无差，
  // 但片元着色器的像素量少 44%，移动端首帧与每帧的主线程占用都明显下降。
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const dpr = Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.5 : 2);
  const animate = !options.reducedMotion;
  /** 触屏 30fps，桌面 60fps；地球不是视频，30fps 足够读晨昏线。 */
  const frameInterval = coarsePointer ? 33 : 16.7;
  let lastDraw = 0;

  let cities: readonly GlobeCity[] = [];
  /** 城市层：次级城市点（canvas 绘制，见 GlobeCityDot） */
  let cityDots: readonly GlobeCityDot[] = [];
  /** 城市层覆盖画布。仅主页（传了 cityLayer）创建；二级页为 null，零开销 */
  let areaCanvas: HTMLCanvasElement | null = null;
  let areaCtx: CanvasRenderingContext2D | null = null;
  let dotsCanvas: HTMLCanvasElement | null = null;
  let dotsCtx: CanvasRenderingContext2D | null = null;
  /** 上一帧城市层是否真的画了东西：mix 归零时只清一次，不必每帧 clearRect */
  let dotsPainted = false;
  /** 区域层上一帧画到的 LOD 级数：相机与级别都没变就跳过重绘 */
  let areaPainted = false;
  let areaCamKey = '';
  /**
   * 点层上一帧的相机指纹。
   *
   * 这层原来**每帧无条件全量重绘**：默认视角下球是静止的（`mode='follow'`
   * 且无拖拽），像素一个都不变，却仍然每帧 156 次 `arc + fill` 加 52 次
   * 文字描边/填充，一直烧到标签页关掉。手机上这就是「什么都不做也烫」。
   * 指纹一变才重画，静止时成本归零。
   */
  let dotsKey = '';
  /** 访问者位置（第 5 条反馈）。null = 没定位到，不画 */
  let herePoint: { lat: number; lng: number; label: string } | null = null;
  /** 城市区域多边形（懒加载的 /city-areas.bin） */
  let cityAreas: CityAreaSet | null = null;
  /** 已选城市：这些 slug 的黄点不画（DOM 标签已画薄荷点） */
  let pickedSlugs: ReadonlySet<string> = new Set();
  /** 上一帧画出的城市点屏幕坐标，供 dotAt 做命中检测 */
  let dotHits: { x: number; y: number; slug: string }[] = [];
  let spin = 58 * DEG; // 北京 116.4 与伦敦 −0.1 的环形中点
  let pitch = 0.20;
  /**
   * 相机距离。进场动画从远处推近到 targetCamZ（默认 CAM_Z）。
   * 用户缩放改 targetCamZ，camZ 每帧缓动逼近它——两套状态分开，
   * 否则进场动画的 `camZ = CAM_Z` 会把用户的缩放一帧抹掉。
   */
  let camZ = CAM_Z;
  let targetCamZ = CAM_Z;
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
  /** 时间漫游偏移（分钟，±12h）。null = 按真实时钟 */
  let sunOffsetMin: number | null = null;
  /**
   * 边界三通道权重 [国界, 洲界, 时区界]，页面层设置的「最大权重」。
   * 实际绘制值 = 最大权重 × 当前缩放级别的显示比例（见 effectiveBorderWeights），
   * 这样页面层只管「想显示哪几层」，缩放分级由渲染器统一处理。
   */
  let borderWeights: readonly [number, number, number] = [0, 0, 0];

  /**
   * 缩放 → 边界分级（只主页生效）。zoom = (CAM_Z_MAX−camZ)/(MAX−MIN)，0远1近：
   *   洲界：全程常显（最大洲界 = 板块轮廓，缩到最小也要看得见）
   *   国界：中景起显现（zoom≥0.28）
   *   时区界：近景才亮（zoom≥0.62），避免全球视图时区线糊成一片
   */
  /** 当前缩放级别（0 远、1 近）。边界分级、光斑、城市点都读它，只有一处定义 */
  const zoomNow = (): number => (CAM_Z_MAX - camZ) / (CAM_Z_MAX - CAM_Z_MIN);

  const effectiveBorderWeights = (): readonly [number, number, number] => {
    const zoom = zoomNow();
    const cont = 1;
    const country = Math.max(0, Math.min(1, (zoom - 0.18) / 0.30));
    const zone = Math.max(0, Math.min(1, (zoom - 0.60) / 0.28));
    return [borderWeights[0] * country, borderWeights[1] * cont, borderWeights[2] * zone];
  };

  /**
   * 一个屏幕像素跨多少 texel（球面正对相机处）。
   *
   * 边界线宽要靠它换算成屏幕像素，才能在任意缩放级别保持同一粗细——这是
   * 「精致」的核心：线宽是屏幕的属性，不是纹理的属性。
   *
   * 球的屏幕半径 = FOCAL/√(camZ²−1) × 0.5 × 画布高（与 shader 投影同源），
   * 球心处 1 弧度对应 rPx 像素，而纹理 BORDER_TEX_W 个 texel 铺满 2π 弧度。
   */
  const borderTexelsPerPx = (): number => {
    const rPx = (FOCAL / Math.sqrt(Math.max(0.0001, camZ * camZ - 1))) * 0.5 * ch;
    return BORDER_TEX_W / TAU / Math.max(1, rPx);
  };

  // 拖拽状态。必须在 `frame` 之前声明：`frame` 每帧都会读它，
  // 放到后面虽然运行时不炸（闭包），但 TS 的 use-before-declare 检查会拦。
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  /** 双指 pinch：记录两个活动指针的上一帧距离（像素） */
  const activePointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist = 0;

  const anchors = new Map<string, HTMLDivElement>();
  const lastTransform = new Map<string, string>();
  /** 已创建的纹理，destroy 时统一释放（含 mask 与可选的边界图） */
  const textures: WebGLTexture[] = [];

  /* 尺寸 */

  const measure = (): void => {
    const rect = host.getBoundingClientRect();
    cw = Math.max(1, Math.round(rect.width));
    ch = Math.max(1, Math.round(rect.height));
  };

  /*
   * 城市层画布：挂在 stage 里、主 canvas 之上、锚点之下。
   * 用独立 canvas 而不是往 SVG 里塞几百个 <circle>：circle 每帧要改 cx/cy 属性，
   * 会触发 SVG 重排；canvas 只重画位图，且 clearRect 一次就干净。
   */
  if (withCityLayer) {
    /*
     * 城市区域层：主 canvas 之上、点层之下。
     *
     * 单独一张画布是为了「相机不动就不重绘」：2139 个多边形、1.8 万点的路径
     * 每帧重建约 8–12 ms，而自转/拖拽时点层本来就要重绘，两张画布互不拖累。
     */
    areaCanvas = document.createElement('canvas');
    areaCanvas.className = 'globe-area-layer';
    areaCanvas.setAttribute('aria-hidden', 'true');
    canvas.insertAdjacentElement('afterend', areaCanvas);
    areaCtx = areaCanvas.getContext('2d');

    dotsCanvas = document.createElement('canvas');
    dotsCanvas.className = 'globe-city-layer';
    dotsCanvas.setAttribute('aria-hidden', 'true');
    /*
     * 紧跟主 canvas 之后插入（而不是 appendChild 到末尾）：层叠顺序靠 DOM 而非
     * z-index —— 后面还有 .globe-links（钉子）与 .globe-anchor（时间卡），
     * 追加到末尾会把城市点画在钉子与卡片上面。
     */
    canvas.insertAdjacentElement('afterend', dotsCanvas);
    dotsCtx = dotsCanvas.getContext('2d');
  }

  const syncCanvasSize = (): void => {
    const w = Math.round(cw * dpr);
    const h = Math.round(ch * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (areaCanvas && (areaCanvas.width !== w || areaCanvas.height !== h)) {
      areaCanvas.width = w;
      areaCanvas.height = h;
      areaPainted = false;
    }
    if (dotsCanvas && (dotsCanvas.width !== w || dotsCanvas.height !== h)) {
      dotsCanvas.width = w;
      dotsCanvas.height = h;
      dotsPainted = false;
      dotsKey = '';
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
      // 不能加 aria-hidden：里面有可聚焦的按钮。可访问名称由按钮自己的 aria-label 提供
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
    labelSizes.delete(id);
    lastPlace.delete(id);
    screenPos.delete(id);
  };

  /* 渲染 */

  const updateSun = (now: number): void => {
    if (options.sunOverride) {
      sunPoint = { lat: options.sunOverride.lat, lng: options.sunOverride.lng };
      sunVec = latLngToVector(sunPoint.lat, sunPoint.lng);
      return;
    }
    /*
     * 时间漫游（批次3）：页面层可设一个分钟偏移（±12h），
     * 太阳按「现在 + 偏移」计算——拖动滑块看晨昏线扫过地球。
     * 偏移非空时每帧都重算（便宜：一次三角函数），不做 10s 节流。
     */
    if (sunOffsetMin !== null) {
      const at = Date.now() + sunOffsetMin * 60_000;
      sunVec = subsolarVector(at);
      sunPoint = subsolarPoint(at);
      return;
    }
    if (now < nextSunAt) return;
    nextSunAt = now + 10_000;
    const at = Date.now();
    sunVec = subsolarVector(at);
    sunPoint = subsolarPoint(at);
  };

  /** 悬停 / 聚焦中的城市：锚点写 data-hover，点提亮、标签展开都由 CSS 接管 */
  let hovered: string | null = null;
  const screenPos = new Map<string, { x: number; y: number; visible: boolean }>();
  const HOST_HIT_RADIUS = 13;
  /**
   * 城市层点的命中半径（px）。比视觉半径大得多：420 个点的屏幕半径只有
   * 2–4px，手指点上去几乎不可能命中。14px 半径 = 28px 直径，仍是
   * WCAG 2.5.8 下限（24px）以上；多个点重叠时取最近的那个。
   */
  const DOT_HIT_RADIUS = 14;

  /* 标签布局：每帧更新锚点位置，但避让决策按 90ms 节流
   *
   * 避让要读 16 个标签的 offsetWidth，这是同步布局；每帧读会把 rAF 拖长。
   * 90ms 的延迟肉眼看不出来——标签跟着点走靠的是锚点的 transform（每帧更新），
   * 布局只决定「放哪一侧」和「常显还是悬停」。
   */
  const LAYOUT_INTERVAL_MS = 90;
  const SIZE_REFRESH_MS = 1200;
  /* 标签离城市点的距离（px）。已选城市拉远到 44，连线才有肉眼可辨的一段；
   * 普通城市 32，也留出可见的引线；再长十几个标签就互相打架。CSS 读 --label-off 定位，
   * 布局器用同一个数做碰撞检测，两边必须一致。 */
  const LABEL_OFFSET_PINNED = 44;
  const LABEL_OFFSET_PLAIN = 32;
  const labelSizes = new Map<string, { w: number; h: number }>();
  const lastPlace = new Map<string, string>();
  let sizesAt = 0;
  let lastLayoutAt = 0;
  let sizesDirty = true;
  /*
   * hero 避让矩形缓存：syncAnchors 每帧都要判断「这个点是否在标题下面」，
   * 不能每帧读 getBoundingClientRect（会强制同步布局）。挂载时先取一次，
   * 之后每次标签重排（80ms 一次或 resize 强制）再刷新。
   */
  let avoidRects: readonly AvoidRect[] = options.avoid?.() ?? [];

  /**
   * 同时常显几个标签，按**球的屏幕直径**分档。
   *
   * 根因不是避让失效，是避让的前提错了：避让只防「标签互相压」，
   * 不防「标签把球压住」。球缩到 330px 时，一个标签（≈110×26）就有球的
   * 十分之一大，6 个叠上去，用户看到的是一堆悬浮卡片而不是一颗球。
   *
   * 地图软件的通行做法是「缩小看全局时不标城市，放大才逐步加细节」——
   * 这里的档位就是这条规则的量化。球的直径越大，能容下的标签越多；
   * 远景只留最高优先级的几个（已选城市优先级最高，自然留在里面）。
   *
   * 直径算法与 shader 的球半径同源（FOCAL/√(camZ²−1)·0.5·ch），
   * 所以档位切换点正好落在「标签开始压球」的那一刻。
   */
  const labelBudget = (): number => {
    const rPx = (FOCAL / Math.sqrt(Math.max(0.0001, camZ * camZ - 1))) * 0.5 * ch;
    const d = rPx * 2;
    if (d < 420) return 3;   // 远景：球比一个标签大不了多少
    if (d < 620) return 6;
    if (d < 860) return 10;
    return 16;               // 近景：球填满视口，标签放得开
  };

  const layoutAnchors = (now: number, force: boolean): void => {
    if (!force && now - lastLayoutAt < LAYOUT_INTERVAL_MS) return;
    lastLayoutAt = now;
    avoidRects = options.avoid?.() ?? [];
    const remeasure = force || sizesDirty || now - sizesAt > SIZE_REFRESH_MS;
    // 只在真的重量时才推进时间戳。曾经写成每次布局都推进，于是
    // 「超过 1200ms 重量一次」永远不触发——标签一直沿用首次测量时
    // （时间文本还是空的）偏小的宽度，球缘城市的标签就这样出了界。
    if (remeasure) sizesAt = now;
    sizesDirty = false;

    const items: LabelItem[] = [];
    for (const city of cities) {
      const el = anchors.get(city.id);
      if (!el) continue;
      let size = labelSizes.get(city.id);
      if (remeasure || !size) {
        const box = el.querySelector<HTMLElement>('[data-globe-box]');
        size = box ? { w: box.offsetWidth, h: box.offsetHeight } : { w: 0, h: 0 };
        labelSizes.set(city.id, size);
      }
      const p = project(city.lat, city.lng, spin, pitch, camZ);
      const q = toPx(p, cw, ch);
      items.push({
        id: city.id,
        x: q.x,
        y: q.y,
        w: size.w,
        h: size.h,
        visible: p.visible,
        priority: city.priority,
        mandatory: city.mandatory,
        offset: city.mandatory ? LABEL_OFFSET_PINNED : LABEL_OFFSET_PLAIN,
      });
    }

    const result = layoutLabels(items, cw, ch, {
      maxShown: labelBudget(),
      avoid: avoidRects,
    });
    for (const item of items) {
      const el = anchors.get(item.id);
      if (!el) continue;
      const r = result.get(item.id);
      if (!r) continue;
      const off = item.offset ?? 0;
      const sig = `${r.place}|${r.shown ? 1 : 0}|${off}`;
      if (lastPlace.get(item.id) === sig) continue;
      lastPlace.set(item.id, sig);
      el.dataset.place = String(r.place as LabelPlace);
      el.dataset.shown = r.shown ? '1' : '0';
      if (off > 0) el.style.setProperty('--label-off', `${off}px`);
    }
  };

  const syncAnchors = (now: number, forceLayout = false): void => {
    for (const city of cities) {
      const el = anchors.get(city.id);
      if (!el) continue;
      const p = project(city.lat, city.lng, spin, pitch, camZ);
      const q = toPx(p, cw, ch);
      const tx = `${q.x.toFixed(2)}px, ${q.y.toFixed(2)}px`;
      const prev = lastTransform.get(city.id);
      if (prev !== tx) {
        el.style.transform = `translate3d(${tx}, 0)`;
        lastTransform.set(city.id, tx);
      }
      const vis = p.visible ? '1' : '0';
      const inAvoid =
        p.visible &&
        avoidRects.some((r) => q.x >= r.left && q.x <= r.right && q.y >= r.top && q.y <= r.bottom);
      const shownVis = inAvoid ? '0' : vis;
      if (el.dataset.visible !== shownVis) el.dataset.visible = shownVis;
      screenPos.set(city.id, { x: q.x, y: q.y, visible: p.visible && !inAvoid });
    }
    layoutAnchors(now, forceLayout);
  };

  /* ── 城市层（第 7 条反馈：缩放时出现的「城市这一层」）────────
   *
   * 前几版只做了贴图光斑，用户三次反馈「没实现」。原因不是没画，而是
   * **看不出是城市**：4096 宽的纹理跨 360°，赤道上 1 纹素 ≈ 0.11px，
   * 12 纹素的光斑落屏只有 1.3px，和底图自带的夜间灯光糊在一起。
   * 所以这一层改成 canvas 点 + 近景城市名：点径按屏幕像素算，与缩放无关地
   * 保持可辨；名字按 rank 抢占，密度自然由屏幕空间决定。
   */

  /** 城市名宽度缓存：measureText 是同步布局，每帧对上百个名字调用太贵 */
  const nameWidth = new Map<string, number>();

  const dotRadius = (rank: number, mix: number): number => (1.0 + rank * 0.5) * (0.6 + 0.8 * mix);

  const NAME_LIMIT = 28;

  /* ── 城市区域（第 8 条反馈：要「区域划分」，不要一团黄雾）──────────
   *
   * 2139 个建成区多边形、1.8 万点，逐帧投影到屏幕。**为什么不是贴图**：
   * 4096 宽的纹理里 1 度只有 11 像素，1000 km² 的城市只有 3×3 像素，
   * 采样完必然是一片雾——这就是前三版「怎么都看不出是城市」的真因。
   *
   * 分级：远景只画 423 座（rank ≤ 3），近了再铺满 2143 座，避免西欧/华东
   * 在高纬压扁后挤成一块。相机与级别都没变时直接 return（自转停下后零成本）。
   */
  /** 城市区域的最小可见直径（px）。见下方补圆处的说明 */
  const MIN_AREA_PX = 7;

  const drawCityAreas = (mix: number): void => {
    const ctx = areaCtx;
    const el = areaCanvas;
    if (!ctx || !el) return;

    if (mix <= 0.002 || !cityAreas) {
      if (areaPainted) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, el.width, el.height);
        areaPainted = false;
        areaCamKey = '';
      }
      return;
    }

    const levels = mix < 0.34 ? 2 : mix < 0.7 ? 3 : cityAreas.levelStart.length - 1;
    const limit = cityAreas.levelStart[levels] ?? cityAreas.count;
    const key = `${spin.toFixed(4)}|${pitch.toFixed(4)}|${camZ.toFixed(4)}|${cw}x${ch}|${limit}`;
    if (areaPainted && key === areaCamKey) return;
    areaCamKey = key;
    areaPainted = true;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const cs = Math.cos(-spin);
    const ss = Math.sin(-spin);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const half = ch * 0.5;

    ctx.save();
    // 裁到球面圆内：贴地平线的多边形经透视除法会被甩出球外，不裁会拖出尾巴
    const rPx = (FOCAL / Math.sqrt(Math.max(0.0001, camZ * camZ - 1))) * 0.5 * ch;
    ctx.beginPath();
    ctx.arc(cw / 2, ch / 2, rPx * 0.999, 0, TAU);
    ctx.clip();

    const path = new Path2D();
    for (let i = 0; i < limit; i += 1) {
      const n = cityAreas.counts[i]!;
      const base = cityAreas.starts[i]!;
      // 背面剔除：多边形很小（平均 17 点、跨度 <1°），首个顶点足够代表整块
      const la0 = cityAreas.coords[base + 1]! * 0.01 * DEG;
      const lo0 = cityAreas.coords[base]! * 0.01 * DEG;
      const cl0 = Math.cos(la0);
      const z2 =
        sp * Math.sin(la0) + cp * (-ss * (cl0 * Math.sin(lo0)) + cs * (cl0 * Math.cos(lo0)));
      if (z2 < 0.12) continue;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let k = 0; k < n; k += 1) {
        const la = cityAreas.coords[base + k * 2 + 1]! * 0.01 * DEG;
        const lo = cityAreas.coords[base + k * 2]! * 0.01 * DEG;
        const cl = Math.cos(la);
        const px = cl * Math.sin(lo);
        const py = Math.sin(la);
        const pz = cl * Math.cos(lo);
        const xr = cs * px + ss * pz;
        const zr = -ss * px + cs * pz;
        const yr = cp * py - sp * zr;
        const zz = sp * py + cp * zr;
        // depth 下限而不是 return null：路径一旦中断，整条 Path2D 的填充就散了
        const f = FOCAL / Math.max(0.06, camZ - zz);
        const sx = cw / 2 + xr * f * half;
        const sy = ch / 2 - yr * f * half;
        if (sx < minX) minX = sx;
        if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
        if (k === 0) path.moveTo(sx, sy);
        else path.lineTo(sx, sy);
      }
      path.closePath();

      /*
       * 太小就补一个圆：膨胀 0.09° 之后，中小城市在近景仍有 4–6 像素，
       * 一圈描边正好把填充吃掉，屏幕上只剩一个针眼——和「没有区域」没区别。
       * 这里给一个 7 像素的最小直径，形状退化成圆，但「有边界的块」这个
       * 读法保住了；真实形状在放得更大时自然回来。
       */
      if (maxX - minX < MIN_AREA_PX && maxY - minY < MIN_AREA_PX) {
        path.moveTo((minX + maxX) / 2 + MIN_AREA_PX / 2, (minY + maxY) / 2);
        path.arc((minX + maxX) / 2, (minY + maxY) / 2, MIN_AREA_PX / 2, 0, TAU);
      }
    }

    ctx.globalAlpha = 0.16 + 0.32 * mix;
    ctx.fillStyle = '#ffc35e';
    ctx.fill(path);
    ctx.globalAlpha = 0.42 + 0.44 * mix;
    ctx.lineWidth = 0.6 + 0.9 * mix;
    ctx.strokeStyle = '#ffe9b8';
    ctx.stroke(path);
    ctx.globalAlpha = 1;
    ctx.restore();
  };

  const drawCityLayer = (mix: number, now: number): void => {
    const ctx = dotsCtx;
    const el = dotsCanvas;
    if (!ctx || !el) return;

    // 「你在这里」始终要画（默认视角也画），所以清屏条件不能只看城市层的 mix
    if ((mix <= 0.002 || cityDots.length === 0) && herePoint === null) {
      // 只在「上一帧画过」时清一次，之后每帧直接返回
      if (dotsPainted) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, el.width, el.height);
        dotsPainted = false;
        dotsKey = '';
      }
      dotHits = [];
      return;
    }

    /*
     * 相机与 mix 都没变就跳过：默认视角下球是静止的，重画出来的每个像素
     * 都和上一帧一样。这里必须在 setPicked / setCityDots / setHere 里把
     * dotsKey 清空，否则「点亮城市」会不刷新。
     */
    const key =
      `${spin.toFixed(4)}|${pitch.toFixed(4)}|${camZ.toFixed(4)}|${cw}x${ch}|${mix.toFixed(3)}|` +
      (herePoint ? `${herePoint.lat.toFixed(4)},${herePoint.lng.toFixed(4)}` : '-') +
      `|${avoidRects.map((r) => `${r.left.toFixed(0)},${r.top.toFixed(0)},${r.right.toFixed(0)},${r.bottom.toFixed(0)}`).join(';')}`;
    if (dotsPainted && key === dotsKey) return;
    dotsKey = key;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    dotsPainted = true;

    interface Shown {
      x: number;
      y: number;
      r: number;
      rank: number;
      name: string;
    }
    const shown: Shown[] = [];
    const hits: { x: number; y: number; slug: string }[] = [];
    if (mix > 0.002) {
      for (const d of cityDots) {
        // 已选城市不再画黄点：DOM 标签已经在同一位置画了薄荷点，
        // 两个点叠在一起会变成一个「带黄边的青点」，看不出「点亮」。
        if (pickedSlugs.has(d.slug)) continue;
        const p = project(d.lat, d.lng, spin, pitch, camZ);
        if (!p.visible) continue;
        const q = toPx(p, cw, ch);
        // hero 文案压住的区域不画城市点：点落在标题上比没有点更脏
        if (avoidRects.some((r) => q.x >= r.left && q.x <= r.right && q.y >= r.top && q.y <= r.bottom)) {
          continue;
        }
        shown.push({ x: q.x, y: q.y, r: dotRadius(d.rank, mix), rank: d.rank, name: d.name });
        hits.push({ x: q.x, y: q.y, slug: d.slug });
      }
    }
    dotHits = hits;

    // 点：深色底环 + 暖白芯。单一颜色的点要么被白天浅绿吞掉，要么在夜面过曝
    ctx.globalAlpha = 0.30 + 0.70 * mix;
    for (const s of shown) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r + 1.15, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(6, 10, 18, 0.6)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 228, 172, 0.96)';
      ctx.fill();
    }

    // 城市名：近景才出，rank 高的先占位，撞了就跳过（不做二次排布，避免抖动）
    if (mix > 0.5 && shown.length > 0) {
      const alpha = Math.min(1, (mix - 0.5) / 0.3);
      ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, "Noto Sans SC", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
      const named = shown.filter((s) => s.rank >= 2).sort((a, b) => b.rank - a.rank || a.y - b.y);
      let count = 0;
      for (const s of named) {
        if (count >= NAME_LIMIT) break;
        let w = nameWidth.get(s.name);
        if (w === undefined) {
          w = ctx.measureText(s.name).width;
          nameWidth.set(s.name, w);
        }
        const x = s.x + s.r + 4;
        const y = s.y;
        const box = { x0: x - 1, y0: y - 6.5, x1: x + w + 1, y1: y + 6.5 };
        if (box.x1 > cw - 4 || box.y0 < 4) continue;
        if (placed.some((r) => box.x0 < r.x1 && box.x1 > r.x0 && box.y0 < r.y1 && box.y1 > r.y0)) continue;
        placed.push(box);
        count += 1;
        ctx.globalAlpha = alpha * 0.92;
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = 'rgba(6, 10, 18, 0.85)';
        ctx.strokeText(s.name, x, y);
        ctx.fillStyle = 'rgba(255, 242, 218, 0.96)';
        ctx.fillText(s.name, x, y);
      }
    }
    ctx.globalAlpha = 1;

    /* 「你在这里」：紫色脉冲环 + 实心点 + 标签。
     * 紫色是用户指定的强调色：地图上薄荷色属于「已选的主要城市」、
     * 黄色属于「还没点亮的城市」，定位点与这两套都区分开。
     * 实心点加粗并带光晕，保证在夜景和密集城市灯里也能第一眼看到。 */
    if (herePoint) {
      const p = project(herePoint.lat, herePoint.lng, spin, pitch, camZ);
      if (p.visible) {
        const q = toPx(p, cw, ch);
        for (const phase of [0, 0.5]) {
          const t = ((now / 2400 + phase) % 1 + 1) % 1;
          ctx.globalAlpha = (1 - t) * 0.8;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 7 + t * 20, 0, Math.PI * 2);
          ctx.strokeStyle = HERE_COLOR;
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        // 深色底衬 + 白色细边 + 紫色光晕：不靠放大牺牲精度，也能从城市点里跳出来
        ctx.beginPath();
        ctx.arc(q.x, q.y, 7.2, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(6, 10, 18, 0.55)';
        ctx.fill();

        ctx.save();
        ctx.shadowColor = HERE_COLOR;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 5.6, 0, Math.PI * 2);
        ctx.fillStyle = HERE_COLOR;
        ctx.fill();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(q.x, q.y, 5.6, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        /*
         * 窄屏只画点，不画「你在这里」四个字：390 宽的球上，这行字正好压在
         * 东京的时间卡上（实测截图），而标签避让管不到 canvas 里的文字。
         * 点位本身（紫色脉冲环）已经足够说明「这是我」。
         */
        if (cw >= 480) {
          ctx.font = '600 12px ui-sans-serif, system-ui, -apple-system, "Noto Sans SC", sans-serif';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          ctx.globalAlpha = 1;
          ctx.lineWidth = 3.2;
          ctx.strokeStyle = 'rgba(6, 10, 18, 0.9)';
          ctx.strokeText(herePoint.label, q.x + 11, q.y);
          ctx.fillStyle = HERE_TEXT;
          ctx.fillText(herePoint.label, q.x + 11, q.y);
        }
      }
    }
  };

  const setHovered = (id: string | null): void => {
    if (id === hovered) return;
    hovered = id;
    for (const [cityId, el] of anchors) {
      const want = cityId === id ? '1' : '0';
      if (el.dataset.hover !== want) el.dataset.hover = want;
    }
  };

  /** 屏幕坐标 → 最近的城市 id。坐标系是视口（clientX/Y），与鼠标事件一致 */
  const cityAt = (clientX: number, clientY: number): string | null => {
    const rect = host.getBoundingClientRect();
    let best: string | null = null;
    let bestDist = HOST_HIT_RADIUS * HOST_HIT_RADIUS;
    for (const city of cities) {
      const pos = screenPos.get(city.id);
      if (!pos || !pos.visible) continue;
      const dx = rect.left + pos.x - clientX;
      const dy = rect.top + pos.y - clientY;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = city.id;
      }
    }
    return best;
  };

  /**
   * 经纬网的间距（度），按缩放分级。
   *
   * 判据不是「固定几度」，而是「网格线在屏幕上的间距大致恒定」——
   * 这才是缩放时不变的东西。球缩到 200px 时 10° 只有 20px 宽，会挤成摩尔纹；
   * 球放大到填满视口时 30° 有 600px 宽，整张图上就稀稀拉拉几根线。
   *
   * 目标间距约 100px：raw = 100 / (每度多少像素)。再吸附到候选档
   * （60/30/15/10/5 度）里最细的那一档，保证线不会比目标密太多。
   *
   * 远景（球很小）时连 5° 都比目标密，此时 60° 也不够疏——干脆不画网格：
   * 小球上再密的网格也只是噪声。
   */
  const gridStep = (): number => {
    if (!options.graticule) return 0;
    // 拿不到导数扩展就没有「每像素跨多少度」，网格会糊成宽带 —— 干脆不画
    if (!hasDerivatives) return 0;
    const rPx = (FOCAL / Math.sqrt(Math.max(0.0001, camZ * camZ - 1))) * 0.5 * ch;
    if (rPx < 60) return 0;
    // 球面上的「一度」在屏幕上的长度：球半径 rPx 对应约 90° 的张角（边缘处更挤）
    const pxPerDeg = (rPx * Math.PI) / 180 / 1.2;
    const raw = 100 / Math.max(pxPerDeg, 1e-3);
    for (const step of [60, 30, 15, 10, 5]) {
      if (step <= raw) return step;
    }
    return 5;
  };

  const draw = (): void => {
    if (cw < 2 || ch < 2) return;
    gl.uniform2f(loc.res, canvas.width, canvas.height);
    gl.uniform4f(loc.cam, spin, pitch, camZ, FOCAL);
    gl.uniform3f(loc.sun, sunVec[0], sunVec[1], sunVec[2]);
    gl.uniform1i(loc.map, 0);
    gl.uniform1f(loc.grid, gridStep());
    if (withBorders) {
      const bw = effectiveBorderWeights();
      gl.uniform1i(loc.borders, 1);
      gl.uniform3f(loc.borderMix, bw[0], bw[1], bw[2]);
      gl.uniform1f(loc.borderScale, borderTexelsPerPx());
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  /**
   * 静止状态下的一次完整重绘：球面 shader + 城市层 + 标签锚点。
   *
   * 所有「不等 rAF、立刻重绘」的路径（首帧、resize、pinch、拖拽、换城市、
   * 改边界权重）都必须走这里——否则会出现「球变了城市层没变」的错位，
   * 表现为缩放后城市点留在上一帧的位置。
   */
  const redraw = (now = performance.now(), forceLayout = false): void => {
    draw();
    const mix = cityLayerMix(zoomNow());
    drawCityAreas(mix);
    drawCityLayer(mix, now);
    syncAnchors(now, forceLayout);
  };

  /* 进场动画（批次3）：相机从远处推近 + 附加自旋，1.8s ease-out。
   * reducedMotion 直接落在终态。拖拽优先：动画期间拖动不叠加自旋。 */
  const INTRO_MS = 1800;
  const INTRO_CAM_FROM = 4.4;
  const introPlaying = animate && options.intro !== false;
  let introT = introPlaying ? 0 : 1;

  const frame = (now: number): void => {
    if (destroyed || !running) return;
    raf = requestAnimationFrame(frame);
    // 触屏降帧：Lighthouse 的 TBT 窗口里，连续绘制的长任务会被累计成阻塞时间。
    if (coarsePointer && now - lastDraw < frameInterval) return;
    lastDraw = now;

    const dt = lastFrame === 0 ? 16.7 : Math.min(now - lastFrame, 100);
    lastFrame = now;

    updateSun(now);

    if (introT < 1) {
      introT = Math.min(1, introT + dt / INTRO_MS);
      const eased = 1 - Math.pow(1 - introT, 3);
      // 进场推近到用户当前的目标缩放（进场期间通常是默认值，但 URL 带 zoom 时尊重它）
      camZ = INTRO_CAM_FROM - (INTRO_CAM_FROM - targetCamZ) * eased;
      if (!dragging) spin += dt * 0.00006 * (1 - eased);
    } else if (Math.abs(camZ - targetCamZ) > 0.001) {
      // 用户缩放：缓动逼近目标。缩放本身不改 shader，只改相机 + 边界分级。
      camZ += (targetCamZ - camZ) * Math.min(1, ZOOM_EASE * dt / 16.7);
      if (Math.abs(camZ - targetCamZ) <= 0.001) camZ = targetCamZ;
    }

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
    redraw(now);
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

  /** 把两个活动指针的中心距算出来，作为 pinch 的基准 */
  const pinchDistance = (): number => {
    const pts = [...activePointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
  };

  const onPointerDown = (event: PointerEvent): void => {
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
    if (activePointers.size >= 2) {
      // 第二指落下：进入 pinch，暂停单指拖拽惯性与球自转
      dragging = false;
      lastPinchDist = pinchDistance();
      return;
    }
    dragging = true;
    spinVel = 0;
    pitchVel = 0;
    targetSpin = null;
    lastX = event.clientX;
    lastY = event.clientY;
    canvas.style.cursor = 'grabbing';
    // 用户一旦拖动，就退出「跟随」，否则松手后会被拉回原位
    mode = 'spin';
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!activePointers.has(event.pointerId)) return;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (activePointers.size >= 2) {
      // 双指：距离变大 = 放大（camZ 变小）
      const dist = pinchDistance();
      if (lastPinchDist > 0 && dist > 0) {
        targetCamZ = Math.max(CAM_Z_MIN, Math.min(CAM_Z_MAX, targetCamZ * (lastPinchDist / dist)));
      }
      lastPinchDist = dist;
      if (!running) {
        camZ = targetCamZ;
        redraw();
      }
      return;
    }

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
      redraw();
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    activePointers.delete(event.pointerId);
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (activePointers.size >= 2) {
      lastPinchDist = pinchDistance();
      return;
    }
    if (activePointers.size === 1) {
      // 两指松一指：用剩下那指继续单指拖拽，避免跳动
      const [id, pt] = [...activePointers.entries()][0]!;
      dragging = true;
      lastX = pt.x;
      lastY = pt.y;
      canvas.setPointerCapture(id);
      return;
    }
    if (!dragging) return;
    dragging = false;
    canvas.style.cursor = 'grab';
  };

  /** 滚轮缩放：deltaY>0（向下/远离）= 缩小；preventDefault 阻止页面滚动 */
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const factor = Math.pow(ZOOM_STEP, Math.max(-3, Math.min(3, event.deltaY / 100)));
    targetCamZ = Math.max(CAM_Z_MIN, Math.min(CAM_Z_MAX, targetCamZ * factor));
  };

  /** 双击：在「当前缩放」与「默认」之间切换，方便一键回正 */
  const onDoubleClick = (event: MouseEvent): void => {
    event.preventDefault();
    const zoomed = Math.abs(targetCamZ - CAM_Z) > 0.15;
    targetCamZ = zoomed ? CAM_Z : CAM_Z_MIN + 0.35;
  };

  canvas.style.cursor = 'grab';
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', onDoubleClick);

  /*
   * 悬停 / 键盘聚焦委托。点击不在这里处理——「点了城市点该干什么」是页面层的
   * 产品决策（切换时钟？打开城市页？），渲染器不该知道。
   */
  const cityFromEvent = (event: Event): string | null =>
    (event.target as Element | null)?.closest?.('[data-globe-city]')?.getAttribute('data-globe-city') ?? null;

  /*
   * 悬停按「离指针最近的可见城市」判定，不看事件目标——与点击同一套规则。
   * 鼠标停在巴黎的点上时，盖在最上层的很可能是伦敦的按钮（两点只差几像素），
   * 按事件目标判定会展开伦敦的标签，用户指哪打哪的感觉就没了。
   */
  const onHostPointerMove = (event: PointerEvent): void => {
    if (dragging) return;
    setHovered(cityAt(event.clientX, event.clientY));
  };
  const onHostPointerLeave = (): void => setHovered(null);
  const onFocusIn = (event: FocusEvent): void => {
    const id = cityFromEvent(event);
    if (id !== null) setHovered(id);
  };
  const onFocusOut = (): void => setHovered(null);

  host.addEventListener('pointermove', onHostPointerMove);
  host.addEventListener('pointerleave', onHostPointerLeave);
  host.addEventListener('focusin', onFocusIn);
  host.addEventListener('focusout', onFocusOut);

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
      redraw(performance.now(), true);
    }
  });
  ro.observe(host);

  measure();
  syncCanvasSize();

  /* 启动 */

  const maskUrl = options.maskUrl ?? `${import.meta.env.BASE_URL}earth-mask.png`;

  const ready = (async (): Promise<void> => {
    // 不开 mipmap：4096×2048 的 mip 链有 12 级、多占 33% 显存（≈11 MB），
    // 实测 generateMipmap 本身就是一次 1.1 秒的长任务（软渲染，真机上是
    // GPU blit 但要几毫秒到几十毫秒）；而它的收益只有「远景陆地边缘少闪」。
    // 海岸线的带宽已经由 shader 里的 landStep 按屏幕像素归一化，不需要 mip 撑。
    const tex = await loadMaskTexture(gl, maskUrl, false);
    textures.push(tex);
    if (destroyed) {
      return;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (withBorders && options.bordersUrl) {
      // loadMaskTexture 内部 bindTexture 绑到「当前活动单元」，先切到 1 再加载，
      // 否则会覆盖刚绑到单元 0 的 mask。
      gl.activeTexture(gl.TEXTURE1);
      const borderTex = await loadMaskTexture(gl, options.bordersUrl);
      textures.push(borderTex);
      if (destroyed) {
        return;
      }
      gl.activeTexture(gl.TEXTURE0); // 恢复默认单元，draw() 不依赖活动单元状态
    }
    updateSun(performance.now());
    // 首帧同步画一次，保证 ready resolve 时像素已经在 canvas 上
    redraw(performance.now(), true);
    start();
  })();

  // 纹理没到时也不要静默失败：把错误抛给调用方，由它降级成静态球
  ready.catch(() => {});

  return {
    ready,
    setCities(next) {
      cities = next.slice(0, MAX_CITY_POINTS);
      const kept = new Set(next.map((c) => c.id));
      for (const id of [...anchors.keys()]) {
        if (!kept.has(id)) dropAnchor(id);
      }
      for (const c of next) ensureAnchor(c.id);
      // 这里不强制做标签布局：此刻页面层还没往锚点里放标签，量到的尺寸全是 0，
      // 强制布局只是白读 16 次 offsetWidth。页面层放完标签会调 invalidateLabelSizes()
      if (running) redraw();
      // 换城市是明确的意图，镜头必须跟过去（缓动，不瞬移）。
      // 这里只看已选城市（tier ≥ 1）：16 个推荐城市的环形中点没有意义，
      // 而且用户在地球另一侧点了一个城市后，想看的就是那一个。
      const selected = next.filter((c) => c.tier !== 0);
      const focusOn = selected.length > 0 ? selected : next;
      if (focusOn.length > 0) {
        targetSpin = focusSpinLng(focusOn);
      }
    },
    setCityDots(next) {
      cityDots = next;
      dotsKey = '';
      if (running) redraw();
    },
    setCityAreas(next) {
      cityAreas = next;
      areaCamKey = '';
      if (running) redraw();
    },
    setPicked(slugs) {
      pickedSlugs = new Set(slugs);
      // 指纹里不含已选集合（它只影响画不画），所以必须手动失效
      dotsKey = '';
      if (running) redraw();
    },
    dotAt(clientX, clientY) {
      if (dotHits.length === 0) return null;
      const rect = host.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      let best: string | null = null;
      let bestDist = DOT_HIT_RADIUS * DOT_HIT_RADIUS;
      for (const h of dotHits) {
        const dx = h.x - x;
        const dy = h.y - y;
        const d = dx * dx + dy * dy;
        if (d < bestDist) {
          bestDist = d;
          best = h.slug;
        }
      }
      return best;
    },
    setHere(point) {
      herePoint = point;
      dotsKey = '';
      if (running) redraw();
    },
    focus(list) {
      if (list.length === 0) return;
      mode = 'follow';
      targetSpin = focusSpinLng(list);
    },
    focusLng(lng) {
      mode = 'follow';
      targetSpin = lng;
    },
    anchor(id) {
      return anchors.get(id) ?? null;
    },
    invalidateLabelSizes() {
      sizesDirty = true;
      if (running) syncAnchors(performance.now(), true);
    },
    cityAt,
    setSpinMode(next) {
      mode = next;
      if (next === 'follow') {
        const selected = cities.filter((c) => c.tier !== 0);
        const focusOn = selected.length > 0 ? selected : cities;
        if (focusOn.length > 0) targetSpin = focusSpinLng(focusOn);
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
    /**
     * 任意经纬度（可带高度 alt）的当前**画布像素**投影。
     * 飞行弧线每帧用它把大圆插值点画到 SVG 层——与 shader 同一套公式，
     * 球转到背面时 visible=false，弧线段随之断开。
     */
    projectPoint(lat: number, lng: number, alt = 0) {
      const p = project(lat, lng, spin, pitch, camZ, alt);
      const q = toPx(p, cw, ch);
      return { x: q.x, y: q.y, visible: p.visible };
    },
    /** 时间漫游：分钟偏移（±720），null 恢复真实时钟 */
    setSunOffset(minutes: number | null) {
      sunOffsetMin = minutes;
      if (minutes !== null) {
        const at = Date.now() + minutes * 60_000;
        sunVec = subsolarVector(at);
        sunPoint = subsolarPoint(at);
      }
    },
    /** 边界三通道最大权重 [国界, 洲界, 时区界]（主页专属，基础 shader 无 uniform 直接忽略） */
    setBorderWeights(weights: readonly [number, number, number]) {
      borderWeights = weights;
      if (running) redraw();
    },
    zoomBy(factor: number) {
      targetCamZ = Math.max(CAM_Z_MIN, Math.min(CAM_Z_MAX, targetCamZ * Math.max(0.2, factor)));
    },
    zoomLevel() {
      return (CAM_Z_MAX - camZ) / (CAM_Z_MAX - CAM_Z_MIN);
    },
    earthRadiusPx() {
      // 与 shader 的球缘同源：FOCAL / √(camZ²−1) 是半高比例，乘 ch/2 换成像素
      return (FOCAL / Math.sqrt(camZ * camZ - 1)) * (ch / 2);
    },
    zoomReset() {
      targetCamZ = CAM_Z;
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
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('dblclick', onDoubleClick);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      host.removeEventListener('pointermove', onHostPointerMove);
      host.removeEventListener('pointerleave', onHostPointerLeave);
      host.removeEventListener('focusin', onFocusIn);
      host.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('visibilitychange', onVisibility);
      for (const id of [...anchors.keys()]) dropAnchor(id);
      dotsCanvas?.remove();
      dotsCanvas = null;
      dotsCtx = null;
      for (const tex of textures) gl.deleteTexture(tex);
      gl.deleteBuffer(quad);
      gl.deleteProgram(program);
    },
  };
}
