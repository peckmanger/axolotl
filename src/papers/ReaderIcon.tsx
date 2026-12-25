const PATHS = {
  back: 'M15 5l-7 7 7 7',
  pages: 'M4 4h16v16H4zM10 4v16',
  sheet: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  highlight: 'm5 19 3-1 10-10-2.5-2.5L5.500 15.500zM4 21.500h16',
  text: 'M5 6V4.500h14V6M12 4.500v15M9 19.500h6',
  callout: 'M9 4.500h11v9H9zM9 11l-5 8',
  comment: 'M4 5h16v11h-9l-4 4v-4H4z',
  box: 'M4.500 5.500h15v13h-15z',
  draw: 'M4 17c3-8 5-8 6-3s3 4 4-1 3-5 6-3',
  pdf: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7',
  panel: 'M4 4h16v16H4zM14 4v16',
} as const
export type ReaderIconName = keyof typeof PATHS

export const ReaderIcon = ({ name }: { name: ReaderIconName }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d={PATHS[name]} strokeDasharray={name === 'box' ? '3 2.5' : undefined} />
  </svg>
)
