/** 统一的日期显示：当年省略年份，跨年补全年份。 */

function toDate(value: string | number | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatDate(
  value: string | number | Date,
  now: Date = new Date(),
): string {
  const date = toDate(value);
  if (!date) {
    return "";
  }
  const monthDay = `${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
  return date.getFullYear() === now.getFullYear()
    ? monthDay
    : `${date.getFullYear()}/${monthDay}`;
}

export function formatDateTime(
  value: string | number | Date,
  now: Date = new Date(),
): string {
  const date = toDate(value);
  if (!date) {
    return "";
  }
  return `${formatDate(date, now)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 消息时间：今天只显示时分，同一年显示月/日，跨年补年份。 */
export function formatMessageTime(
  value: string | number | Date,
  now: Date = new Date(),
): string {
  const date = toDate(value);
  if (!date) {
    return "";
  }
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay ? time : formatDateTime(date, now);
}
