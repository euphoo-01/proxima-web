// вычисляем горизонт в целых месяцах до целевой даты (null если дата не задана или в прошлом)
export function computeMonthsUntilTargetDate(
  targetDate: string | null | undefined,
  now: Date = new Date()
): number | null {
  if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return null;
  const [y, m, d] = targetDate.split('-').map(Number);
  const nowY = now.getUTCFullYear();
  const nowM = now.getUTCMonth() + 1;
  const nowD = now.getUTCDate();

  if (y < nowY || (y === nowY && (m < nowM || (m === nowM && d <= nowD)))) {
    return null;
  }

  let months = (y - nowY) * 12 + (m - nowM);
  if (d < nowD && months > 0) {
    months -= 1;
  }
  if (months < 1) months = 1;
  return Math.min(1200, months);
}
