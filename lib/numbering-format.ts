/** قالب شمارهٔ سریال اسناد (بدون وابستگی به دیتابیس؛ قابل استفاده در کلاینت). */
export const DEFAULT_NUMBER_PREFIX = '00g';
export const DEFAULT_NUMBER_START = 166;

export function sequenceKey(prefix: string): string {
  return `serial-${prefix}`;
}

export function formatSerial(prefix: string, value: number): string {
  return `${prefix}${value}`;
}
