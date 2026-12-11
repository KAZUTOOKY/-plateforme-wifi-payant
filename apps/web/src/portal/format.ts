export function formatDuration(seconds: number): string {
  const units: Array<[number, string]> = [
    [86_400, 'j'],
    [3_600, 'h'],
    [60, 'min'],
  ];
  let remainder = seconds;
  const parts: string[] = [];
  for (const [unit, label] of units) {
    const amount = Math.floor(remainder / unit);
    if (amount > 0) {
      parts.push(`${amount}${label}`);
      remainder %= unit;
    }
  }
  if (remainder > 0 || parts.length === 0) parts.push(`${remainder}s`);
  return parts.slice(0, 2).join(' ');
}

export function formatPrice(price: number): string {
  return `${new Intl.NumberFormat('fr-CI', { maximumFractionDigits: 0 }).format(price)} FCFA`;
}

export function formatDateTime(value: string | null): string {
  if (!value) return 'Non communiqué';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Non communiqué';
  return new Intl.DateTimeFormat('fr-CI', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
