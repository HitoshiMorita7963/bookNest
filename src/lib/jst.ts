/** 日本時間の日付。サーバー（Vercel）の時計は世界標準時なので、そのままでは朝9時まで前の日になる */

/** 日本時間の日付（YYYY-MM-DD） */
export function jstDay(d: Date): string {
  return new Date(d.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * 「今日まで」の集計に使う、日本時間の今日の終わり（サーバーの時計での、その日付の 23:59:59.999）。
 * 読了日は日付だけを世界標準時の0時（日本の朝9時）で保存しているので、今の時刻までで区切ると、
 * 朝9時までは今日の読了が「まだ先の本」になって数に入らない
 */
export function endOfToday(now = new Date()): Date {
  const [y, m, d] = jstDay(now).split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}
