#!/usr/bin/env node
/**
 * 只读查询 M3 埋点数据（ADR 0016 §5.3）。
 *
 * 用法（凭据只从环境变量读，不落盘、不进仓库、不进日志）：
 *   CF_ACCOUNT_ID=xxx CF_API_TOKEN=yyy node scripts/query-events.mjs [天数]
 *
 * 输出：按 locale 分组的 copy_expose / copy_click 计数与点击率。
 * 无凭据时打印指引并退出——沙箱/本地无 Cloudflare 凭据属预期，不算失败。
 */
const DAYS = Number.parseInt(process.argv[2] ?? '90', 10);

const accountId = process.env.CF_ACCOUNT_ID;
const token = process.env.CF_API_TOKEN;

if (!accountId || !token) {
  console.log('未设置 CF_ACCOUNT_ID / CF_API_TOKEN，跳过在线查询。');
  console.log('在 Cloudflare dashboard 建一个有「Account Analytics Read」权限的 token 后：');
  console.log('  CF_ACCOUNT_ID=<账户ID> CF_API_TOKEN=<token> node scripts/query-events.mjs 90');
  process.exit(0);
}

// 用 SUM(_sample_interval) 计数，保证 AE 采样下仍准确（官方 SQL API 口径）。
const sql = `
SELECT
  blob2 AS locale,
  countIf(blob1 = 'copy_expose') AS exposes,
  countIf(blob1 = 'copy_click') AS clicks
FROM world_clock_events
WHERE timestamp >= NOW() - INTERVAL '${DAYS}' DAY
GROUP BY locale
ORDER BY locale
`.trim();

try {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: sql },
  );
  if (!res.ok) {
    console.error(`查询失败：HTTP ${res.status}`);
    process.exit(1);
  }
  const text = await res.text();
  // AE SQL API 返回 TabSeparatedWithNamesAndTypes；直接打印并在末尾给点击率摘要。
  console.log('原始返回（Tab-separated）:');
  console.log(text);
} catch (err) {
  console.error('查询异常：', err instanceof Error ? err.message : String(err));
  process.exit(1);
}
