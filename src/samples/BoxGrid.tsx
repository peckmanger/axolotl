import { boxGrid, boxFill, kindColour, showSampleNumber, SAMPLE_KINDS, type Sample, type SampleBox } from '../domain/samples'

// V2.13.3: the box seen from straight above, the way you look into it on the
// bench. One circle per position: filled and coloured by what kind of sample
// it holds, or an outline you can click to put a sample there. The rows are
// lettered and the columns numbered down the edges, so a position can be read
// off the picture and matches what is written on the box.
//
// Each row is its own element with display: contents, so the grid is a real
// grid to a screen reader while the circles still lay themselves out in one
// CSS grid.

interface Cell {
  position: string
  row: number
  col: number
  sample?: Sample
}

export function BoxGrid({
  box,
  samples,
  chosen,
  onPick,
  legend = true,
}: {
  box: SampleBox
  samples: Sample[]
  chosen?: string | null
  onPick: (cell: { position: string; sample?: Sample }) => void
  /** The key under the grid. Off where the page already says what is what. */
  legend?: boolean
}) {
  const grid = boxGrid(box, samples)
  const fill = boxFill(box, samples)
  const rows: Cell[][] = Array.from({ length: box.rows }, (_, r) => grid.filter((c) => c.row === r))
  const kindsHere = SAMPLE_KINDS.filter((k) => grid.some((c) => c.sample?.kind === k.id))
  return (
    <div className="boxgrid-wrap">
      <div className="boxgrid" style={{ ['--cols' as string]: box.cols }} role="grid" aria-label={`${box.name}, ${fill.used} of ${fill.size} positions filled`}>
        <div className="boxgrid-row" role="row">
          <span className="boxgrid-head" role="columnheader" aria-label="Row" />
          {Array.from({ length: box.cols }, (_, c) => (
            <span key={c} className="boxgrid-head" role="columnheader">
              {c + 1}
            </span>
          ))}
        </div>
        {rows.map((cells, r) => (
          <div className="boxgrid-row" role="row" key={r}>
            <span className="boxgrid-head" role="rowheader">
              {cells[0]?.position.replace(/\d+$/, '') ?? ''}
            </span>
            {cells.map((c) => {
              const label = c.sample ? `${c.position} · ${showSampleNumber(c.sample.number)} ${c.sample.name}` : `${c.position} · empty`
              return (
                <button
                  key={c.position}
                  role="gridcell"
                  type="button"
                  className={`well${c.sample ? ' full' : ''}${chosen && c.sample?.id === chosen ? ' on' : ''}`}
                  style={c.sample ? { background: kindColour(c.sample.kind) } : undefined}
                  aria-label={label}
                  title={label}
                  onClick={() => onPick(c)}
                />
              )
            })}
          </div>
        ))}
      </div>
      {legend && (
        <div className="boxgrid-key">
          {kindsHere.map((k) => (
            <span key={k.id}>
              <i style={{ background: kindColour(k.id) }} />
              {k.label}
            </span>
          ))}
          <span>
            <i className="free" />
            Empty — click to put a sample there
          </span>
        </div>
      )}
    </div>
  )
}
