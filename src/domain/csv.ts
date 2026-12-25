/**
 * Rows as CSV. A cell that starts with =, +, - or @ is given a leading
 * apostrophe, because a spreadsheet would otherwise run it as a formula.
 */
export function toCsv(rows: string[][]): string {
  const cell = (raw: string) => {
    const s = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
