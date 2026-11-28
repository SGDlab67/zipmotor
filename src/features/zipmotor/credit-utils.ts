// Pure helpers for the credit report, no React Native imports so they can be unit tested in node.

export type RecordCounts = { onTime: number; late: number; defaults: number; leasesCompleted: number }

// Percent of installments paid on time, floored so only a perfect record shows 100.
// Null when nothing was paid: a rate over zero payments is not computable.
export function onTimeRate({ onTime, late }: Pick<RecordCounts, 'onTime' | 'late'>): number | null {
  const payments = onTime + late
  return payments > 0 ? Math.floor((onTime * 100) / payments) : null
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function summarizeRecord(record: RecordCounts | null): string {
  if (!record) return 'No repayment history yet'
  const { onTime, late, defaults, leasesCompleted } = record
  const payments = onTime + late
  const parts = [payments > 0 ? `${onTime} of ${plural(payments, 'payment')} on time` : 'No payments recorded yet']
  if (defaults > 0) parts.push(plural(defaults, 'default'))
  if (leasesCompleted > 0) parts.push(`${plural(leasesCompleted, 'lease')} paid off`)
  return parts.join(', ')
}

export function countDistinct<T>(values: T[]): number {
  return new Set(values).size
}
