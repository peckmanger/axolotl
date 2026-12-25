// Icons for the phone's tab bar. Line drawings on a 24-box, one stroke
// weight, so they read at 22px against the dark bar. Each has a text label
// beside it in the sheet and an aria-label on the bar, so nothing depends on
// recognising a glyph.

const box = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }

export type IconName = 'today' | 'projects' | 'experiments' | 'protocols' | 'notes' | 'book' | 'plan' | 'todos' | 'calc' | 'cultures' | 'plasmids' | 'primers' | 'reagents' | 'recipes' | 'samples' | 'instruments' | 'settings' | 'more' | 'features' | 'cuts' | 'strands' | 'search' | 'papers' | 'people' | 'mice'

export function NavIcon({ name }: { name: IconName }) {
  switch (name) {
    case 'today':
      return (
        <svg {...box} aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 1.8" />
        </svg>
      )
    case 'projects':
      return (
        <svg {...box} aria-hidden="true">
          <path d="M3.5 7.5h6l1.6 2h9.4v9.5h-17z" />
          <path d="M3.5 7.5V5h5.2l1.5 2" />
        </svg>
      )
    case 'experiments':
      return (
        <svg {...box} aria-hidden="true">
          <path d="M10 3.5v6L5 18a2 2 0 0 0 1.7 3h10.6A2 2 0 0 0 19 18l-5-8.5v-6" />
          <path d="M8.8 3.5h6.4M7.6 14h8.8" />
        </svg>
      )
    case 'protocols':
      return (
        <svg {...box} aria-hidden="true">
          <path d="M5.5 4h9l4 4v12h-13z" />
          <path d="M14.5 4v4h4M8.5 12h7M8.5 16h5" />
        </svg>
      )
    case 'notes':
      return (
        <svg {...box} aria-hidden="true">
          <path d="M4.5 4.5h15v15h-15z" />
          <path d="M8 9h8M8 12.5h8M8 16h4.5" />
        </svg>
      )
    case 'papers':
      return (
        <svg {...box} aria-hidden="true">
          <path d="M4 5.5c3-1 5.5-.8 8 1 2.5-1.8 5-2 8-1V18c-3-1-5.5-.8-8 1-2.5-1.8-5-2-8-1z" />
          <path d="M12 6.5V19" />
        </svg>
      )
    case 'people':
      return (
        <svg {...box} aria-hidden="true">
          <circle cx="9" cy="8.5" r="3.5" />
          <path d="M3 19.5c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
          <path d="M15.5 5.3a3.5 3.5 0 0 1 0 6.4M17.5 14.6c2.1.7 3.5 2.5 3.5 4.9" />
        </svg>
      )
    case 'book':
      return (
        <svg {...box} aria-hidden="true">
          <path d="M5 4.5h8a3 3 0 0 1 3 3V20a2.5 2.5 0 0 0-2.5-2H5z" />
          <path d="M19 6.5V20a2.5 2.5 0 0 0-2.5-2H16" />
        </svg>
      )
    case 'plan':
      return (
        <svg {...box} aria-hidden="true">
          <rect x="3.5" y="5.5" width="17" height="15" rx="1" />
          <path d="M3.5 10h17M8 3.5v4M16 3.5v4" />
        </svg>
      )
    case 'todos':
      return (
        <svg {...box} aria-hidden="true">
          <rect x="3.5" y="4.5" width="5" height="5" rx=".5" />
          <path d="m4.8 7 1.2 1.2 2-2.2M11.5 7h9M11.5 16.5h9" />
          <rect x="3.5" y="14" width="5" height="5" rx=".5" />
        </svg>
      )
    case 'calc':
      return (
        <svg {...box} aria-hidden="true">
          <rect x="4.5" y="3.5" width="15" height="17" rx="1" />
          <path d="M7.5 7.5h9M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01" />
        </svg>
      )
    case 'cultures':
      return (
        <svg {...box} aria-hidden="true">
          <ellipse cx="12" cy="13" rx="8.5" ry="6.5" />
          <circle cx="9" cy="12" r="1.6" />
          <circle cx="14.5" cy="14.5" r="1.3" />
          <circle cx="14" cy="10.5" r=".6" />
        </svg>
      )
    case 'samples':
      // A cryobox seen from in front, with a tube standing in it.
      return (
        <svg {...box} aria-hidden="true">
          <path d="M3.5 9.5h17v11h-17z" />
          <path d="M3.5 9.5 6 5.5h12l2.5 4" />
          <path d="M9.5 13v4.5a2.5 2.5 0 0 0 5 0V13z" />
        </svg>
      )
    case 'mice':
      // A cage seen from the front at an angle, with its wire lid.
      return (
        <svg {...box} aria-hidden="true">
          <path d="M4 9.5h13v10H4z" />
          <path d="M4 9.5 7 5.5h13l-3 4" />
          <path d="M17 9.5 20 5.5v10l-3 4" />
          <path d="M8 13v3M12.5 13v3" />
        </svg>
      )
    case 'instruments':
      // A bench machine: a box with a dial and a door.
      return (
        <svg {...box} aria-hidden="true">
          <rect x="3.5" y="4.5" width="17" height="15" rx="1.5" />
          <path d="M3.5 9.5h17" />
          <circle cx="7" cy="7" r="1" />
          <rect x="7" y="12" width="10" height="4.5" rx="0.5" />
        </svg>
      )
    case 'recipes':
      // A recipe: a measuring cylinder with its graduations.
      return (
        <svg {...box} aria-hidden="true">
          <path d="M7.5 3.5h9v15a2.5 2.5 0 0 1-2.5 2.5h-4A2.5 2.5 0 0 1 7.5 18.5z" />
          <path d="M7.5 8.5h3M7.5 12h3M7.5 15.5h3" />
        </svg>
      )
    case 'reagents':
      return (
        <svg {...box} aria-hidden="true">
          <path d="M9 3.5h6M10 3.5v3.2L6 11v8.5A1.5 1.5 0 0 0 7.5 21h9a1.5 1.5 0 0 0 1.5-1.5V11l-4-4.3V3.5" />
          <path d="M6 14h12" />
        </svg>
      )
    case 'plasmids':
      return (
        <svg {...box} aria-hidden="true">
          {/* A plasmid map: the backbone ring with two features drawn as
              thick arcs along it (the old spokes read as a wheel or a sun). */}
          <circle cx="12" cy="12" r="7.5" />
          <path d="M12 4.5A7.5 7.5 0 0 1 18.5 8.25" strokeWidth="4" strokeLinecap="butt" />
          <path d="M15.75 18.5A7.5 7.5 0 0 1 8.25 18.5" strokeWidth="4" strokeLinecap="butt" />
        </svg>
      )
    case 'primers':
      // A short oligo over a longer strand, pointing the way it reads.
      return (
        <svg {...box} aria-hidden="true">
          <path d="M3 15h18" />
          <path d="M6 9.5h9l-2.2-2.2M15 9.5l-2.2 2.2" />
        </svg>
      )
    case 'settings':
      return (
        <svg {...box} aria-hidden="true">
          {/* A gear: eight teeth round a hub. */}
          <path d="M9.71 5.39 L10.03 3.01 L13.97 3.01 L14.29 5.39 L15.05 5.70 L16.96 4.25 L19.75 7.04 L18.30 8.95 L18.61 9.71 L20.99 10.03 L20.99 13.97 L18.61 14.29 L18.30 15.05 L19.75 16.96 L16.96 19.75 L15.05 18.30 L14.29 18.61 L13.97 20.99 L10.03 20.99 L9.71 18.61 L8.95 18.30 L7.04 19.75 L4.25 16.96 L5.70 15.05 L5.39 14.29 L3.01 13.97 L3.01 10.03 L5.39 9.71 L5.70 8.95 L4.25 7.04 L7.04 4.25 L8.95 5.70Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )
    case 'features':
      // A stretch of a sequence marked as a feature, with an arrowhead for its direction.
      return (
        <svg {...box} aria-hidden="true">
          <path d="M3 12h18" />
          <path d="M6 8.5h10l3 3.5-3 3.5H6z" />
        </svg>
      )
    case 'cuts':
      // Scissors: where an enzyme cuts.
      return (
        <svg {...box} aria-hidden="true">
          <circle cx="6.5" cy="7" r="2.5" />
          <circle cx="6.5" cy="17" r="2.5" />
          <path d="M8.6 8.4 20 17M8.6 15.6 20 7" />
        </svg>
      )
    case 'strands':
      // The two strands, read in opposite directions.
      return (
        <svg {...box} aria-hidden="true">
          <path d="M3.5 9h17l-2.5-2.5M20.5 15h-17L6 17.5" />
        </svg>
      )
    case 'search':
      return (
        <svg {...box} aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6" />
          <path d="M15 15l5.5 5.5" />
        </svg>
      )
    case 'more':
      return (
        <svg {...box} aria-hidden="true">
          <circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </svg>
      )
  }
}
