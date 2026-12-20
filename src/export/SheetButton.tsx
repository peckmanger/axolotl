import { useState } from 'react'
import { PLATFORM } from '../lib/platform'
import { printPage } from './ExportPanel'
import { toSheetHtml, type SheetDoc } from './sheet'

// V2.8.0: "Print bench sheet". One button, no panel: the sheet has nothing to
// choose. The page is built only when it is asked for.

export function SheetButton({ make, label = 'Print bench sheet' }: { make: () => SheetDoc; label?: string }) {
  const [said, setSaid] = useState('')
  const go = () => {
    const ok = printPage(toSheetHtml(make()))
    setSaid(ok ? (PLATFORM.os === 'ios' ? 'Print sheet opened. Share → Save to Files keeps a PDF.' : 'Print dialogue opened.') : 'The browser would not open a print view.')
    setTimeout(() => setSaid(''), 4000)
  }
  return (
    <>
      <button className="btn" onClick={go} title="The protocol on A4, with room to write beside each step">
        {label}
      </button>
      {said && (
        <span className="hint" role="status">
          {said}
        </span>
      )}
    </>
  )
}
