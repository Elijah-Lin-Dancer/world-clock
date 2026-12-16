/**
 * 城市数据的两个人工作业区 —— **人工资产，需 review**。
 *
 * 为什么需要：
 * `@vvo/tzdb` 提供 317 个 IANA zone 与其国家，但**不含坐标**；
 * `city-timezones` 提供 7,329 个城市的坐标，但按"城市"索引，与 zone 不是一一对应。
 * 两者相交后仍有缺口，缺口必须人工补，不能靠"取最近的"猜 —— 猜出来的点位在地球上会掉进海里。
 *
 * 两条铁律：
 * 1. 这里只写地理坐标，**不写任何 UTC 偏移**。偏移永远问 Intl。
 * 2. 每条都要能说清出处。查不到可信坐标的，宁可 `null`（地球不画点），不许估。
 */

/**
 * 代表城市偏好：zone 默认取「人口最大的城市」，但产品上常常该取首都或 zone 名字面城市。
 *
 * 例：`Europe/Amsterdam` 人口最大是鹿特丹，但用户搜「阿姆斯特丹」只认首都；
 * `Asia/Kolkata` 人口最大是孟买，但印度标准时的代表城市是新德里。
 * 这里写的是英文名，脚本拿它去 `city-timezones` 查坐标；查不到会让构建失败，逼着改对。
 */
export const PREFERRED_CITY: Readonly<Record<string, string>> = {
  'Asia/Shanghai': 'Beijing',
  'Asia/Kolkata': 'New Delhi',
  'Asia/Riyadh': 'Riyadh',
  'Asia/Manila': 'Manila',
  'Europe/Amsterdam': 'Amsterdam',
  'Europe/Malta': 'Valletta',
  'America/Edmonton': 'Edmonton',
  'America/Guayaquil': 'Quito',
  'Africa/Porto-Novo': 'Porto-Novo',
  'Africa/Blantyre': 'Lilongwe',
  'Africa/Lome': 'Lome',
  'Africa/Accra': 'Accra',
  'Africa/Douala': 'Yaounde',
  'Asia/Makassar': 'Ujungpandang',
  'Pacific/Palau': 'Melekeok',
};

/**
 * 坐标补充表：`city-timezones` 里查不到、但产品需要存在的 zone。
 *
 * 数值取该地行政中心的大地坐标，保留 4 位小数（≈11 m，远超地球打点所需精度）。
 * `pop` 用于「热门城市」排序，取都市区量级，量级对即可（不用于任何计算）。
 */
export const EXTRA_COORDS: Readonly<
  Record<
    string,
    { readonly lat: number; readonly lng: number; readonly pop: number; readonly city?: string }
  >
> = {
  'Asia/Yangon': { lat: 16.8661, lng: 96.1951, pop: 5_200_000 },
  'Pacific/Chatham': { lat: -43.9535, lng: -176.5597, pop: 600 },
  'Australia/Lord_Howe': { lat: -31.5553, lng: 159.0821, pop: 350 },
  'Pacific/Kiritimati': { lat: 1.8721, lng: -157.4278, pop: 6_500 },
  'Pacific/Kanton': { lat: -2.8106, lng: -171.6786, pop: 20 },
  'America/Nuuk': { lat: 64.1836, lng: -51.7214, pop: 19_000 },
  'Europe/Monaco': { lat: 43.7384, lng: 7.4246, pop: 39_000 },
  'Europe/Vatican': { lat: 41.9029, lng: 12.4534, pop: 800 },
  'Europe/Guernsey': { lat: 49.4540, lng: -2.5760, pop: 63_000 },
  'Europe/Jersey': { lat: 49.2138, lng: -2.1313, pop: 100_000 },
  'Europe/Isle_of_Man': { lat: 54.1500, lng: -4.4800, pop: 84_000 },
  'Pacific/Easter': { lat: -27.1127, lng: -109.3497, pop: 7_700 },
  'Pacific/Pitcairn': { lat: -25.0667, lng: -130.1000, pop: 50 },
  'Pacific/Norfolk': { lat: -29.0408, lng: 167.9547, pop: 1_700 },
  'Pacific/Nauru': { lat: -0.5477, lng: 166.9209, pop: 11_000 },
  'Pacific/Wallis': { lat: -13.2816, lng: -176.1742, pop: 1_200 },
  'Pacific/Chuuk': { lat: 7.4479, lng: 151.8450, pop: 54_000 },
  'Pacific/Kosrae': { lat: 5.3250, lng: 162.9810, pop: 6_600 },
  'America/Adak': { lat: 51.8800, lng: -176.6581, pop: 300, city: 'Adak' },
  'Pacific/Midway': { lat: 28.2072, lng: -177.3735, pop: 40 },
  'Pacific/Wake': { lat: 19.2823, lng: 166.6470, pop: 100 },
  'Pacific/Fakaofo': { lat: -9.3803, lng: -171.2467, pop: 500 },
  'Pacific/Niue': { lat: -19.0534, lng: -169.8672, pop: 1_600 },
  'Pacific/Marquesas': { lat: -9.7812, lng: -139.0323, pop: 9_300 },
  'Pacific/Gambier': { lat: -23.1330, lng: -134.9670, pop: 1_300 },
  'Indian/Cocos': { lat: -12.1870, lng: 96.8290, pop: 600 },
  'Indian/Christmas': { lat: -10.4475, lng: 105.6904, pop: 1_800 },
  'Indian/Chagos': { lat: -7.3195, lng: 72.4229, pop: 3_000 },
  'Indian/Kerguelen': { lat: -49.3500, lng: 70.2167, pop: 100 },
  'Atlantic/St_Helena': { lat: -15.9387, lng: -5.7168, pop: 4_500 },
  'America/Noronha': { lat: -3.8447, lng: -32.4108, pop: 3_100 },
  'America/Punta_Arenas': { lat: -53.1548, lng: -70.9113, pop: 130_000 },
  'America/Miquelon': { lat: 47.0980, lng: -56.3800, pop: 6_000 },
  'America/Anguilla': { lat: 18.2206, lng: -63.0686, pop: 15_000 },
  'America/Tortola': { lat: 18.4286, lng: -64.6185, pop: 9_400 },
  'America/Montserrat': { lat: 16.7064, lng: -62.2139, pop: 5_000 },
  'America/Kralendijk': { lat: 12.1500, lng: -68.2667, pop: 3_000 },
  'America/Lower_Princes': { lat: 18.0500, lng: -63.0500, pop: 40_000 },
  'America/Marigot': { lat: 18.0696, lng: -63.0831, pop: 5_700 },
  'America/St_Barthelemy': { lat: 17.8964, lng: -62.8506, pop: 9_000 },
  'America/Ciudad_Juarez': { lat: 31.6904, lng: -106.4245, pop: 1_500_000 },
  'Australia/Eucla': { lat: -31.6767, lng: 128.8833, pop: 700 },
};

/**
 * 搜索别称（S1）：拼音与常用缩写。
 *
 * S1 判据要求「中文名、英文名、拼音、常用别称」四类都搜得到。中文名由上面的
 * `EXTRA_ALIASES` 覆盖；中国城市英文名本身就是拼音（`beijing`）也已覆盖。
 * 剩下的缺口是**海外城市的中文拼音**（「纽约」的拼音是 niuyue，但英文名是
 * New York——拼音对不上）和**英文常用缩写**（NYC / LA / SF / HK）。
 *
 * 只收高频城市的拼音与几乎无歧义的缩写：拼音按普通话全拼小写（fold 已去分隔符）；
 * 缩写必须「通用人一看就懂」——NYC/LA/SF/HK 可以，两三个字母的机场代码不收
 * （歧义大，且不是判据要求的「常用别称」）。
 */
export const SEARCH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'America/New_York': ['NYC', 'niuyue', 'ny'],
  'America/Los_Angeles': ['LA', 'SF', 'luoshanji', 'sanfrancisco'],
  'America/Chicago': ['zhijiage'],
  'America/Denver': ['yancheng'],
  'America/Toronto': ['duolunduo'],
  'America/Vancouver': ['wengehua'],
  'America/Mexico_City': ['mosige'],
  'America/Sao_Paulo': ['shengbaoluo'],
  'America/Anchorage': ['ansklq'],
  'Europe/London': ['lundun', 'LDN'],
  'Europe/Paris': ['bali'],
  'Europe/Berlin': ['bolin'],
  'Europe/Madrid': ['madeli'],
  'Europe/Moscow': ['mosike'],
  'Europe/Istanbul': ['yisitanbu'],
  'Asia/Tokyo': ['dongjing'],
  'Asia/Seoul': ['shouer'],
  'Asia/Singapore': ['xinjiapo'],
  'Asia/Bangkok': ['mangu'],
  'Asia/Dubai': ['dibai'],
  'Asia/Jakarta': ['yajiadanda'],
  'Asia/Hong_Kong': ['HK', 'xianggang'],
  'Asia/Macau': ['aomen'],
  'Asia/Taipei': ['taibei'],
  'Australia/Sydney': ['xini'],
  'Australia/Melbourne': ['moerben'],
  'Pacific/Auckland': ['aokelan'],
  'Pacific/Honolulu': ['tanxiangshan'],
};

/**
 * 额外别名：同城群的中文名。
 *
 * 问题：`Asia/Shanghai` 展示「北京」，但广州、深圳、成都的用户搜的是自己城市。
 * 这些城市与北京同时区，正确的结果就是「北京」这一条 —— 关键是**搜得到**。
 *
 * 英文别名由脚本从 `city-timezones` 自动生成（`Guangzhou` / `Shenzhen` 都在里面），
 * 中文别名自动生成不了，只能手写。只补中国城市与少数亚洲近邻，不要在这里堆全世界。
 */
export const EXTRA_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'Asia/Shanghai': [
    '上海', '广州', '深圳', '成都', '重庆', '杭州', '武汉', '西安', '南京', '天津',
    '苏州', '郑州', '长沙', '沈阳', '青岛', '大连', '厦门', '福州', '昆明', '合肥',
    '济南', '哈尔滨', '长春', '石家庄', '太原', '南昌', '贵阳', '南宁', '海口', '兰州',
    '西宁', '银川', '拉萨', '呼和浩特', '无锡', '宁波', '佛山', '东莞', '珠海', '三亚',
  ],
  'Asia/Urumqi': ['喀什', '克拉玛依', '伊宁', '库尔勒'],
  'Asia/Hong_Kong': ['九龙', '新界'],
  'Asia/Taipei': ['高雄', '台中', '台南', '新竹'],
  'Asia/Tokyo': ['大阪', '京都', '名古屋', '横滨', '札幌', '福冈'],
  'Asia/Seoul': ['釜山', '仁川', '大邱'],
  'Asia/Singapore': ['狮城'],
  'Asia/Bangkok': ['清迈', '普吉'],
  'Asia/Dubai': ['阿布扎比', '沙迦'],
  'Asia/Kuala_Lumpur': ['槟城', '新山'],
  'Europe/London': ['曼彻斯特', '爱丁堡', '伯明翰'],
  'Europe/Paris': ['里昂', '马赛'],
  'Europe/Berlin': ['慕尼黑', '汉堡', '法兰克福'],
  'Europe/Madrid': ['巴塞罗那', '瓦伦西亚'],
  'Europe/Rome': ['米兰', '那不勒斯', '都灵'],
  'America/New_York': ['波士顿', '费城', '华盛顿', '亚特兰大', '迈阿密'],
  'America/Chicago': ['休斯敦', '达拉斯', '奥斯汀', '明尼阿波利斯'],
  'America/Denver': ['盐湖城', '博尔德'],
  'America/Los_Angeles': ['旧金山', '圣迭戈', '圣何塞', '西雅图', '拉斯维加斯'],
  'America/Toronto': ['渥太华', '蒙特利尔'],
  'America/Vancouver': ['维多利亚', '卡尔加里'],
  'Australia/Sydney': ['墨尔本', '堪培拉', '纽卡斯尔'],
  'Australia/Brisbane': ['黄金海岸', '凯恩斯'],
  'Pacific/Auckland': ['惠灵顿', '基督城'],
};

/**
 * 关闭「自动别名」的 zone。
 *
 * `city-timezones` 把中国全境按 GeoNames 的行政划分散落到了 `Asia/Shanghai` / `Asia/Urumqi` 两个
 * zone 里，且明显错配（广东茂名、湛江、甘肃玉门被归到乌鲁木齐；沈阳拼成了 `Shenyeng`）。
 * 这些别名一旦进搜索，用户搜「茂名」会得到「乌鲁木齐」，比搜不到更糟。
 *
 * 因此中国相关 zone 只用手写别名（`EXTRA_ALIASES`），不吃自动生成。
 */
export const NO_AUTO_ALIASES: readonly string[] = [
  'Asia/Shanghai',
  'Asia/Urumqi',
  'Asia/Hong_Kong',
  'Asia/Macau',
  'Asia/Taipei',
];

/**
 * 首页推荐城市 / 地球最小点集（**有顺序**，第一个是默认 anchor）。
 *
 * 不用人口排序：人口最大的城市往往不是「跨时区协作」的真实节点
 * （孟买人口远超新德里，但印度标准时的代表城市是新德里）。
 * 这 16 个按地理分散 + 协作密度人工挑，覆盖全部主要时区带。
 */
export const FEATURED_ZONES: readonly string[] = [
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Europe/Moscow',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/London',
  'Africa/Johannesburg',
  'America/Sao_Paulo',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
  'Pacific/Auckland',
];

/**
 * 不进入产品城市表的 zone。
 *
 * 南极与南大洋站点的"当地时间"对目标用户没有意义（没有常驻协作方），
 * 且 `city-timezones` 无点位。留空比画一个假点诚实。
 * 将来若做科研场景，从这里移出并补 `EXTRA_COORDS` 即可。
 */
export const EXCLUDED_ZONES: readonly string[] = [
  'Antarctica/Palmer',
  'Antarctica/Troll',
  'Antarctica/Syowa',
  'Antarctica/Mawson',
  'Antarctica/Davis',
  'Antarctica/Casey',
  'Antarctica/DumontDUrville',
  'Antarctica/McMurdo',
];

/**
 * 扩展城市的**人口门槛**（ADR 0017）。
 *
 * 城市粒度升级后，城市页从「一 zone 一代表城」扩到「zone→多城市」：
 * pop ≥ 本门槛的城市各建一页（309 代表城之外的新增 614 座，共 923 城）。
 *
 * 50 万是内容质量与工程成本的交点：30 万会再翻 1600 页且重名组暴涨，
 * 100 万凑不齐「日本 20+ 城市」的内容目标。降门槛 = 改这一个数字重跑 `gen:cities`。
 */
export const CITY_POP_FLOOR = 500_000;

/**
 * 扩展城市中文名（不进入国家页「主要城市」清单，只用于扩展表的显示名与搜索）。
 *
 * 为什么单列一张表：`CITY_ZH` 同时是国家页的准入门槛——往里面加某个国家的城市，
 * 这个国家就可能跨过「≥12 座合格城市」的线被选进国家页名单。这里只补
 * 已经在会议城市对 / 城市指南 / 城市页里出现的扩展城，避开那个副作用。
 *
 * 收录标准与 `ZH_CITY_NAMES` 一致：只收通行译名，未收的回退英文，不机器翻译。
 */
export const EXTENDED_CITY_ZH: Readonly<Record<string, string>> = {
  'IN|Mumbai': '孟买',
  'IN|Bengaluru': '班加罗尔',
  'DE|Frankfurt': '法兰克福',
  'ZA|Cape Town': '开普敦',
};
