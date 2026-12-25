// Who may fill how much of the cloud database (V2.36.2). Half of the plan's
// allowance is the admin's and everybody else divides the other half equally.
// Should there be several admins, they divide the admin half between them.
//
// It is a yardstick, not a lock: nothing is refused when somebody goes over.

const MB = 1024 * 1024

/** One person's share in bytes. `admins` and `members` count open accounts, the person included. */
export function shareBytes(cloudMb: number, who: { admin: boolean; admins: number; members: number }): number {
  return (cloudMb * MB) / 2 / Math.max(1, who.admin ? who.admins : who.members)
}

/** 41 kB, 3.2 MB, 125 MB. One way of writing sizes wherever cloud use is shown. */
export function cloudSize(bytes: number): string {
  if (bytes < MB / 10) return `${bytes > 0 ? Math.max(1, Math.round(bytes / 1024)) : 0} kB`
  const mb = bytes / MB
  return `${mb < 10 ? Number(mb.toFixed(1)) : Math.round(mb)} MB`
}

/** How full a share is, in words. A lab book is mostly text, so it is usually far below one per cent. */
export function shareUsed(used: number, share: number): string {
  const percent = share > 0 ? (100 * used) / share : 0
  return used > 0 && percent < 1 ? 'less than 1%' : `${Math.round(percent)}%`
}
