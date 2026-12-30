import { USAGE_DAYS } from './quota-levels.ts'

export interface DailyTokens {
  date: string
  totalTokens: number
}

const pad = (n: number) => String(n).padStart(2, '0')

export function localDate(at: number | Date): string {
  const d = at instanceof Date ? at : new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function dailyBuckets(now: Date, days = USAGE_DAYS) {
  const daily: DailyTokens[] = []
  const index = new Map<string, DailyTokens>()
  for (let i = days - 1; i >= 0; i--) {
    // WHY: from calendar parts: subtracting 24 h would skip or repeat a date on a daylight-saving day.
    const date = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i))
    const bucket = { date, totalTokens: 0 }
    daily.push(bucket)
    index.set(date, bucket)
  }
  return {
    daily,
    add(at: number, tokens: number): void {
      if (!Number.isFinite(at) || tokens <= 0) return
      const bucket = index.get(localDate(at))
      if (bucket) bucket.totalTokens += tokens
    },
  }
}
