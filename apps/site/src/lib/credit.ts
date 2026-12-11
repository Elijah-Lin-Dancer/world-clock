/**
 * 地标照署名行的三段式拆解。
 *
 * 为什么要拆：作者名是**专有名词**，中文用户起的 Commons 用户名（「毛貓大少爺」）
 * 在英文页上也该照写原名——给人编个英文名不是署名，是替人改性。但英文页的
 * M6-a 硬指标是「正文 CJK 字符数为 0」，所以作者名必须能被单独标出来：
 * 渲染时包进 `<span data-foreign-name lang="zh-Hans">`，扫描脚本按这个标记跳过
 * （且只跳过 ≤16 字的片段，防止有人拿它当漏翻的口子）。
 *
 * 这里只负责把 i18n 模板切成「前缀 / 作者 / 后缀」，不碰 HTML——
 * 服务端渲染（详情页）与客户端拼串（首页信息卡）各按自己的方式加标。
 */
import { tf, type Lang } from '../i18n/ui';
import { plainText } from './plain-text';

/** 占位符：不会出现在任何文案里，也不会被 HTML 转义影响。 */
const TOKEN = '\u0000';

/** 判断名字是否含 CJK（决定要不要加 `lang` 与 `data-foreign-name`）。 */
export function hasCjk(s: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(s);
}

export function creditParts(
  lang: Lang,
  author: string,
  license: string,
): { before: string; author: string; after: string; cjk: boolean } {
  const raw = tf(lang, 'info.credit', { author: TOKEN, license });
  const [before = '', after = ''] = raw.split(TOKEN);
  const name = plainText(author);
  return { before, author: name, after, cjk: hasCjk(name) };
}
