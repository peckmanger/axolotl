import { boxGrid, boxFill, showSampleNumber, type Sample, type SampleBox } from '../domain/samples'

// The box as it looks on the bench: tilted, with a tube standing in every
// filled position, so you see how full it is without counting. The tube you
// click rises out of the box and stays risen while its card is open.

export function Box3D({
  box,
  samples,
  chosen,
  onPick,
}: {
  box: SampleBox
  samples: Sample[]
  chosen?: string | null
  onPick: (cell: { position: string; sample?: Sample }) => void
}) {
  const grid = boxGrid(box, samples)
  const fill = boxFill(box, samples)
  return (
    <div className="box3d" style={{ ['--cols' as string]: box.cols, ['--rows' as string]: box.rows }}>
      <div className="box3d-grid" role="grid" aria-label={`${box.name}, ${fill.used} of ${fill.size} positions filled`}>
        {grid.map((c) => {
          const label = c.sample ? `${c.position} · ${showSampleNumber(c.sample.number)} ${c.sample.name}` : `${c.position} · empty`
          return (
            <button
              key={c.position}
              role="gridcell"
              type="button"
              className={`hole${c.sample ? ' full' : ''}${chosen && c.sample?.id === chosen ? ' up' : ''}`}
              aria-label={label}
              title={label}
              onClick={() => onPick(c)}
            >
              <span className="tube" aria-hidden="true" />
            </button>
          )
        })}
      </div>
    </div>
  )
}
