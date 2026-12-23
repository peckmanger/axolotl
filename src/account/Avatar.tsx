import { useEffect, useRef, type ReactNode } from 'react'
import { useAuth, useAuthOptional } from '../auth/AuthProvider'
import { Link } from 'react-router-dom'
import { ANIMALS, AVATAR_COLOURS, defaultAvatar, inkOn, validAvatar, type Avatar } from '../domain/avatars'

// The profile picture: an animal on a coloured disc. Axolotl and flamingo are
// line drawings; the rest are simple filled shapes (V2.6.1, Paul's request).

/** Drawings on a 24 × 24 grid in the disc's ink; var(--disc) cuts details back out. */
export const MOTIFS: Record<string, ReactNode> = {
  axolotl: (
    <>
      <ellipse cx="12" cy="13.5" rx="5" ry="4" />
      <path d="M7.4 11.5 4.5 9.5M7 13.5H4M7.4 15.5l-2.9 2M16.6 11.5l2.9-2M17 13.5h3M16.6 15.5l2.9 2M10.5 15.2c.9.6 2.1.6 3 0" />
      <circle cx="10" cy="12.6" r=".5" fill="currentColor" />
      <circle cx="14" cy="12.6" r=".5" fill="currentColor" />
    </>
  ),
  capybara: (
    <g fill="currentColor" stroke="none">
      <rect x="3.5" y="9.5" width="12.5" height="7.5" rx="3.75" />
      <rect x="11.5" y="7" width="9.5" height="6.8" rx="2.8" />
      <circle cx="13.6" cy="7.3" r="1.3" />
      <rect x="5.6" y="14.5" width="2.3" height="4.5" rx="1" />
      <rect x="12" y="14.5" width="2.3" height="4.5" rx="1" />
      <circle cx="16.6" cy="9.7" r=".75" fill="var(--disc)" />
      <circle cx="20" cy="11.3" r=".4" fill="var(--disc)" />
    </g>
  ),
  llama: (
    <g fill="currentColor" stroke="none">
      <rect x="3.5" y="11.5" width="11.5" height="6" rx="3" />
      <rect x="11" y="5.5" width="4" height="9" rx="2" />
      <rect x="11" y="5" width="8.5" height="4" rx="2" />
      <path d="M11.6 6 11.9 1.8l1.9 3.8zM14 5.6l1-3.6 1 3.9z" />
      <rect x="4.6" y="16" width="1.6" height="5" rx=".8" />
      <rect x="7.2" y="16" width="1.6" height="5" rx=".8" />
      <rect x="10.4" y="16" width="1.6" height="5" rx=".8" />
      <rect x="13" y="16" width="1.6" height="5" rx=".8" />
      <circle cx="15.6" cy="6.7" r=".7" fill="var(--disc)" />
    </g>
  ),
  narwhal: (
    <>
      <path d="m18.5 10.2 4.2-5.4" strokeWidth={1.6} />
      <g fill="currentColor" stroke="none">
        <path d="M2 10.5c1.4.2 2.7 1 3.6 2.2C7 9.9 10 8.5 13.5 8.5c4.3 0 7 2.2 7 5s-2.8 5-7.5 5c-3.4 0-6-1.2-7.4-3.2-.9 1.3-2.3 2.1-3.6 2.2.8-1.1 1.2-2.3 1.2-3.5s-.4-2.4-1.2-3.5z" />
        <circle cx="16.2" cy="12.6" r=".75" fill="var(--disc)" />
        <circle cx="10" cy="11.4" r=".55" fill="var(--disc)" />
        <circle cx="12.4" cy="10.6" r=".45" fill="var(--disc)" />
        <circle cx="9" cy="14" r=".45" fill="var(--disc)" />
      </g>
    </>
  ),
  pangolin: (
    <>
      <g fill="currentColor" stroke="none">
        <path d="M3 17.5c0-5.8 4-9.5 9-9.5 4.2 0 7.3 2.5 8.3 6l2.2 2.6-3.2.3c-.5.4-1.1.6-1.7.6z" />
        <path d="M3.4 16.5c-1.6.3-2.4 1.6-2 2.8.4 1.1 1.8 1.4 2.8.7l-.4-1.1c-.4.2-.9.1-1-.2-.1-.4.2-.8.9-.9z" />
        <rect x="6.6" y="16.5" width="2.2" height="3" rx="1" />
        <rect x="13.4" y="16.5" width="2.2" height="3" rx="1" />
        <circle cx="18.2" cy="14.2" r=".7" fill="var(--disc)" />
      </g>
      <path d="M9.8 11.4a1.4 1.4 0 0 0 2.8 0a1.4 1.4 0 0 0 2.8 0 M6.8 13.6a1.4 1.4 0 0 0 2.8 0a1.4 1.4 0 0 0 2.8 0a1.4 1.4 0 0 0 2.8 0a1.4 1.4 0 0 0 2.8 0 M5 15.6a1.4 1.4 0 0 0 2.8 0a1.4 1.4 0 0 0 2.8 0a1.4 1.4 0 0 0 2.8 0a1.4 1.4 0 0 0 2.8 0" stroke="var(--disc)" strokeWidth={0.8} />
    </>
  ),
  platypus: (
    <g fill="currentColor" stroke="none">
      <ellipse cx="11.5" cy="13" rx="6.5" ry="4.3" />
      <ellipse cx="4.2" cy="13.6" rx="3" ry="1.9" />
      <rect x="16" y="11" width="6.8" height="3.2" rx="1.6" />
      <rect x="8" y="15.5" width="2.4" height="3.6" rx="1.1" />
      <rect x="13.2" y="15.5" width="2.4" height="3.6" rx="1.1" />
      <circle cx="15.2" cy="11.6" r=".7" fill="var(--disc)" />
    </g>
  ),
  tardigrade: (
    <>
      <g fill="currentColor" stroke="none">
        <rect x="3" y="7.5" width="15" height="8.5" rx="4.25" />
        <circle cx="18.2" cy="11.8" r="3" />
        <rect x="4.4" y="14" width="2.4" height="4.5" rx="1.2" />
        <rect x="8.2" y="14" width="2.4" height="4.5" rx="1.2" />
        <rect x="12" y="14" width="2.4" height="4.5" rx="1.2" />
        <rect x="15.6" y="14" width="2.4" height="4.5" rx="1.2" />
        <circle cx="20.4" cy="12.2" r=".7" fill="var(--disc)" />
        <circle cx="18" cy="10.6" r=".55" fill="var(--disc)" />
      </g>
      <g stroke="var(--disc)" strokeWidth={1}>
        <path d="M7.4 8.2c-.6 2-.6 4 0 6M11.2 7.8c-.6 2.2-.6 4.4 0 6.6M15 8.2c-.6 2-.6 4 0 6" />
      </g>
    </>
  ),
  sloth: (
    <g fill="currentColor" stroke="none">
      <circle cx="12" cy="12" r="7.5" />
      <ellipse cx="12" cy="13" rx="5.6" ry="4.6" fill="var(--disc)" />
      <ellipse cx="9.2" cy="12.2" rx="2.1" ry="1.25" transform="rotate(-24 9.2 12.2)" />
      <ellipse cx="14.8" cy="12.2" rx="2.1" ry="1.25" transform="rotate(24 14.8 12.2)" />
      <circle cx="9.5" cy="12" r=".5" fill="var(--disc)" />
      <circle cx="14.5" cy="12" r=".5" fill="var(--disc)" />
      <ellipse cx="12" cy="14.4" rx="1" ry=".65" />
      <path d="M10.6 16c.9.6 1.9.6 2.8 0" fill="none" stroke="currentColor" strokeWidth={0.9} strokeLinecap="round" />
    </g>
  ),
  flamingo: (
    <>
      <path d="M10.5 6.5c1.6-1.3 3.7-.2 3.2 1.6-.6 2-3.6 2.8-3.6 5.2 0 2.1 1.8 3.2 3.8 3.2 1.9 0 3.6-1 4.6-2.6-1.6 0-3-.6-3.7-1.6" />
      <path d="M13.8 16.5V21M13.8 18.5l-2 1M10.5 6.5 8.7 8.4" />
      <circle cx="12.6" cy="6.6" r=".45" fill="currentColor" />
    </>
  ),
  echidna: (
    <g fill="currentColor" stroke="none">
      <path d="M3 17.5c0-4.8 3.7-8.3 8.6-8.3 3.6 0 6.2 1.9 7.2 4.4l4 2.3-4.3.6c-.4.6-1 1-1.7 1z" />
      <path d="m4 13.3-2.3-1.6 2.9.1zM5.6 10.9 4.4 8.3l2.5 1.5zM8.2 9.4l-.3-2.9 1.9 2.3zM11.2 8.9 12 6.1l.8 2.9zM14.3 9.4l1.7-2.4-.1 2.9z" />
      <rect x="6" y="16" width="2.3" height="3" rx="1" />
      <rect x="12.5" y="16" width="2.3" height="3" rx="1" />
      <circle cx="16.8" cy="13.4" r=".7" fill="var(--disc)" />
    </g>
  ),
}

/**
 * Each drawing's extent (x, y, width, height, from getBBox), so it can be
 * scaled and centred on the disc whatever its shape. Remeasure after a redraw.
 */
export const BOX: Record<string, [number, number, number, number]> = {
  axolotl: [4, 9.5, 16, 8],
  capybara: [3.5, 6, 17.5, 13],
  llama: [3.5, 1.8, 16, 19.2],
  narwhal: [2, 4.8, 20.7, 13.7],
  pangolin: [1.3, 8, 21.2, 12.38],
  platypus: [1.2, 8.7, 21.6, 10.4],
  tardigrade: [3, 7.5, 18.2, 11],
  sloth: [4.5, 4.5, 15, 15],
  flamingo: [8.7, 5.93, 9.8, 15.07],
  echidna: [1.7, 6.1, 21.1, 12.9],
}

/** Scales a drawing to fit the disc and puts its middle on the disc's middle. */
export function fitMotif(animal: string) {
  const [x, y, w, h] = BOX[animal] ?? BOX.axolotl
  const s = Math.min(15 / Math.max(w, h), 19 / Math.hypot(w, h))
  const r = (n: number) => Math.round(n * 1000) / 1000
  return { transform: `translate(${r(12 - s * (x + w / 2))} ${r(12 - s * (y + h / 2))}) scale(${r(s)})`, strokeWidth: r(1.2 / s) }
}

export function AvatarPicture({ avatar, size = 32, label }: { avatar: Avatar; size?: number; label?: string }) {
  const ink = inkOn(avatar.colour)
  const name = ANIMALS.find((a) => a.id === avatar.animal)?.label ?? 'Animal'
  return (
    <svg className="avatar" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={label ?? name} style={{ color: ink, ['--disc' as string]: avatar.colour }}>
      <circle cx="12" cy="12" r="12" fill={avatar.colour} />
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" {...fitMotif(avatar.animal)}>
        {MOTIFS[avatar.animal] ?? MOTIFS.axolotl}
      </g>
    </svg>
  )
}

/** The signed-in account's picture: the chosen one, or the random one it was given. */
export function useMyAvatar(): Avatar | null {
  const state = useAuthOptional()?.state
  if (!state || !('session' in state)) return null
  const s = state.session
  return validAvatar(s.avatar) ? s.avatar : defaultAvatar(s.userId)
}

/**
 * Everyone who signs in without a picture yet gets their random one saved to
 * the account once, so it stays theirs and shows the same everywhere.
 */
export function AvatarAssign() {
  const auth = useAuthOptional()
  const done = useRef(false)
  useEffect(() => {
    if (!auth) return
    const { state, backend, refresh } = auth
    if (done.current || !state || state.status !== 'ready' || validAvatar(state.session.avatar)) return
    done.current = true
    void backend.setAvatar(defaultAvatar(state.session.userId)).then(() => refresh(), () => undefined)
  }, [auth])
  return null
}

/** The account in the sidebar: picture and address, a link to Settings → Security. */
export function AccountChip() {
  const auth = useAuthOptional()
  const mine = useMyAvatar()
  const email = auth?.state && 'session' in auth.state ? auth.state.session.email : ''
  if (!mine) return null
  return (
    <Link to="/settings/security" className="account-chip" title="Profile picture, password and security">
      <AvatarPicture avatar={mine} size={24} />
      <span className="grow">{email}</span>
    </Link>
  )
}

export function AvatarPicker() {
  const { backend, refresh } = useAuth()
  const mine = useMyAvatar()
  return mine && <AvatarChoice mine={mine} save={(a) => void backend.setAvatar(a).then(() => refresh())} />
}

export function AvatarChoice({ mine, save }: { mine: Avatar; save: (a: Avatar) => void }) {
  return (
    <div className="avatar-picker stack-s">
      <div className="avatar-now">
        <AvatarPicture avatar={mine} size={72} />
      </div>
      <div className="field">
        <span className="label">Animal</span>
        <div className="avatar-animals" role="radiogroup" aria-label="Animal">
          {ANIMALS.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={mine.animal === a.id} title={a.label} onClick={() => save({ ...mine, animal: a.id })}>
              <AvatarPicture avatar={{ animal: a.id, colour: mine.colour }} size={40} label={a.label} />
              <small>{a.label}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="label">Colour</span>
        <div className="swatches" role="radiogroup" aria-label="Colour">
          {AVATAR_COLOURS.map((c) => (
            <button key={c.hex} type="button" role="radio" aria-checked={mine.colour === c.hex} aria-label={c.name} title={c.name} className="swatch" style={{ background: c.hex }} onClick={() => save({ ...mine, colour: c.hex })} />
          ))}
        </div>
      </div>
    </div>
  )
}
