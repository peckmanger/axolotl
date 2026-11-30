import { usePin, type PinKind } from './pins'

/** Pins a project or experiment to the sidebar on this device. */
export function PinButton({ kind, id }: { kind: PinKind; id: string }) {
  const [pinned, toggle] = usePin(kind, id)
  return (
    <button
      type="button"
      className={`btn pinbtn${pinned ? ' on' : ''}`}
      aria-pressed={pinned}
      title={pinned ? 'Pinned to the sidebar on this device' : 'Pin to the sidebar on this device'}
      onClick={toggle}
    >
      <span aria-hidden="true">{pinned ? '★' : '☆'}</span> {pinned ? 'Pinned' : 'Pin'}
    </button>
  )
}
