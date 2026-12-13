import zh from './zh.json';
import en from './en.json';

/**
 * UI 字符串字典的唯一入口。
 * 硬约束（ADR 0002 决策 4 / 总计划 §二 第 4 条）：页面与组件里不许写死文案，一律走 t()。
 */

export const languages = { zh: '简体中文', en: 'English' } as const;
export type Lang = keyof typeof languages;
export const locales = Object.keys(languages) as Lang[];

/** 默认语言：英文。中文走 /zh 前缀。 */
export const defaultLang: Lang = 'en';

/** 非默认语言的路径前缀：en → ''，zh → '/zh'。 */
export function localePrefix(lang: Lang): string {
  return lang === defaultLang ? '' : `/${lang}`;
}

/** 把站内绝对路径挂到目标语言下：/cities/ → /zh/cities/。 */
export function localePath(lang: Lang, pathname: string): string {
  const clean = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (lang === defaultLang) return clean;
  return clean === '/' ? `/${lang}/` : `/${lang}${clean}`;
}

/** 首页地址：默认语言无前缀。 */
export function homePath(lang: Lang): string {
  return localePath(lang, '/');
}

const dict: Record<Lang, Record<string, string>> = { zh, en };
export type MessageKey = keyof typeof zh;

/**
 * 取文案。缺键时返回 key 本身而不是空串——空串会让界面莫名少一块，
 * 而 key 直接显示出来，一眼就能看出漏了哪条翻译。
 */
export function t(lang: Lang, key: MessageKey): string {
  return dict[lang][key] ?? key;
}

/**
 * 带插值的取文案：`{n}` / `{city}` 这类占位按 `vars` 替换。
 *
 * 为什么不用模板字符串直接拼：拼出来的句子无法整体交给译者，
 * 而中英文的语序往往不同（「早 {n} 天」vs「{n} day(s) ahead」）。
 */
export function tf(
  lang: Lang,
  key: MessageKey,
  vars: Readonly<Record<string, string | number>>,
): string {
  return t(lang, key).replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

/**
 * 整份字典，供客户端脚本使用。
 *
 * 服务端渲染时把结果写进 `<script type="application/json">`，
 * 客户端 `JSON.parse` 一次即可 —— 比在每个 DOM 节点上塞 data 属性省字节，也更好调试。
 */
export function messagesFor(lang: Lang): Record<string, string> {
  return dict[lang];
}

/**
 * 同一页面在目标语言下的路径。
 * 默认语言 en 无前缀，中文加 /zh 前缀。
 */
export function altPath(lang: Lang, pathname: string): string {
  const clean = pathname.startsWith('/') ? pathname : `/${pathname}`;
  // 先剥掉任意语言前缀（含旧 /en），再按目标语言重新加
  const bare = clean.replace(/^\/(?:zh|en)(\/|$)/, '/');
  if (lang === defaultLang) return bare;
  return bare === '/' ? `/${lang}/` : `/${lang}${bare}`;
}

/** 语言的 BCP 47 标签，用于 <html lang> 与 hreflang */
export function htmlLang(lang: Lang): string {
  return lang === 'zh' ? 'zh-CN' : 'en';
}
