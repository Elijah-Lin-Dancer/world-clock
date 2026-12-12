/**
 * Commons 的 `Artist` 字段常带 `<a href>`、`<ul><li>` 甚至整段 HTML
 * （多作者 + derivative work 会拼成一串列表）。署名行只要纯文本，
 * 标签全部抹掉、空白折叠成单空格。
 *
 * 不引入解析器：这里只处理「浏览器之外也要能算」的构建期字符串，
 * 目的不是安全（不渲染 HTML），而是别把尖括号印到页面上。
 */
export function plainText(s: string): string {
  return s
    .replace(/<[^>]*>/g, ' ')
    // Commons 的 Artist 字段本身是 HTML，`&amp;` 是它里面的实体；不还原就会
    // 被 Astro 再转义一次，页面上印成 `&amp;amp;`（Darwin 等 4 城曾如此）。
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
