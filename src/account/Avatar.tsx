import { useEffect, useRef, type ReactNode } from 'react'
import { useAuth, useAuthOptional } from '../auth/AuthProvider'
import { Link } from 'react-router-dom'
import { ANIMALS, AVATAR_COLOURS, defaultAvatar, inkOn, validAvatar, type Avatar } from '../domain/avatars'

// The profile picture: an animal drawn in line on a coloured disc.

/** Line drawings on a 24 × 24 grid, stroked in the disc's ink. */
const MOTIFS: Record<string, ReactNode> = {
  axolotl: (
    <>
      <ellipse cx="12" cy="13.5" rx="5" ry="4" />
      <path d="M7.4 11.5 4.5 9.5M7 13.5H4M7.4 15.5l-2.9 2M16.6 11.5l2.9-2M17 13.5h3M16.6 15.5l2.9 2M10.5 15.2c.9.6 2.1.6 3 0" />
      <circle cx="10" cy="12.6" r=".5" fill="currentColor" />
      <circle cx="14" cy="12.6" r=".5" fill="currentColor" />
    </>
  ),
  capybara: (
    <>
      <path d="M4.5 15.5c0-4 3-7 7.5-7h3c2.6 0 4.5 1.8 4.5 4.2v2.6c0 1-.8 1.7-1.7 1.7H6.2c-1 0-1.7-.6-1.7-1.5z" />
      <path d="M8.5 9.4c-.2-1.3.6-2.2 1.6-2.2s1.6.8 1.5 1.6" />
      <circle cx="14.5" cy="11.8" r=".55" fill="currentColor" />
      <path d="M19.3 14.2h-.9" />
    </>
  ),
  llama: (
    <>
      <path d="M9.5 21v-9.3c0-2.6 1.4-4.2 3.3-4.2 1.7 0 2.9 1.1 2.9 2.6 0 1.3-.9 2.2-2.2 2.2H13V21" />
      <path d="M11.2 7.8 10.6 4M14.3 8 14.9 4.2" />
      <circle cx="13.6" cy="9.8" r=".5" fill="currentColor" />
    </>
  ),
  narwhal: (
    <>
      <path d="M3.5 14.5c1.5-3.5 5-5 9-5 3.3 0 5.5 1.6 5.5 4s-2.4 4-6 4H7l-3.5 2.5.7-3.2z" />
      <path d="m17.6 11.3 3.4-4.8" />
      <circle cx="14.6" cy="12.6" r=".5" fill="currentColor" />
    </>
  ),
  pangolin: (
    <>
      <path d="M3.5 16.5c1-5 4.5-8 9-8 4 0 7 2.6 7 5.5 0 1.6-1.2 2.5-2.6 2.5H3.5z" />
      <path d="M8 16.4c0-2.2 1.5-4 3.4-4s3.4 1.8 3.4 4M10.2 9.3c.6 1.4 2 2.4 3.6 2.4M14.3 9.4c.5 1.3 1.6 2.2 3 2.3" />
      <path d="M19.4 14.6 21 15.5" />
    </>
  ),
  platypus: (
    <>
      <ellipse cx="13.5" cy="13" rx="5.5" ry="4" />
      <path d="M8.3 11.7H5c-1 0-1.6.6-1.6 1.3s.6 1.3 1.6 1.3h3.3" />
      <path d="M18.6 14.6 21 17" />
      <circle cx="11" cy="11.8" r=".5" fill="currentColor" />
    </>
  ),
  tardigrade: (
    <>
      <path d="M4.5 13.5c0-2.6 2-4.3 4.2-4.3h6.6c2.3 0 4.2 1.7 4.2 4.3 0 1.6-1.2 2.6-2.6 2.6H7.1c-1.4 0-2.6-1-2.6-2.6z" />
      <path d="M7.4 16v2M10.4 16v2M13.6 16v2M16.6 16v2M9.5 9.3v1.2M12 9.2v1.3M14.5 9.3v1.2" />
      <circle cx="6.6" cy="12.6" r=".5" fill="currentColor" />
    </>
  ),
  sloth: (
    <>
      <circle cx="12" cy="12.5" r="6.5" />
      <path d="M7.6 11.4c.9-1.4 2.3-1.6 3.1-.6M16.4 11.4c-.9-1.4-2.3-1.6-3.1-.6M10.6 15.2c.8.5 2 .5 2.8 0" />
      <circle cx="9.4" cy="12.3" r=".55" fill="currentColor" />
      <circle cx="14.6" cy="12.3" r=".55" fill="currentColor" />
      <ellipse cx="12" cy="13.6" rx=".8" ry=".5" fill="currentColor" />
    </>
  ),
  flamingo: (
    <>
      <path d="M10.5 6.5c1.6-1.3 3.7-.2 3.2 1.6-.6 2-3.6 2.8-3.6 5.2 0 2.1 1.8 3.2 3.8 3.2 1.9 0 3.6-1 4.6-2.6-1.6 0-3-.6-3.7-1.6" />
      <path d="M13.8 16.5V21M13.8 18.5l-2 1M10.5 6.5 8.7 8.4" />
      <circle cx="12.6" cy="6.6" r=".45" fill="currentColor" />
    </>
  ),
  echidna: (
    <>
      <path d="M4.5 16.5c.4-4.4 3.6-7.2 7.6-7.2s6.5 2.4 7.2 5.2l2.2 1.2-2.4.8H4.5z" />
      <path d="M6.5 11.4 5 9.6M8.6 9.9 7.8 7.7M11.2 9.3V7M13.8 9.6l.9-2.1M16.2 10.8 17.8 9.2" />
      <circle cx="17" cy="13.9" r=".5" fill="currentColor" />
    </>
  ),
}

export function AvatarPicture({ avatar, size = 32, label }: { avatar: Avatar; size?: number; label?: string }) {
  const ink = inkOn(avatar.colour)
  const name = ANIMALS.find((a) => a.id === avatar.animal)?.label ?? 'Animal'
  return (
    <svg className="avatar" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={label ?? name} style={{ color: ink }}>
      <circle cx="12" cy="12" r="12" fill={avatar.colour} />
      <g fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" transform="translate(2.4 2.4) scale(.8)">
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
  if (!mine) return null
  const save = (a: Avatar) => void backend.setAvatar(a).then(() => refresh())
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
