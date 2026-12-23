import { AvatarPicture } from '../account/Avatar'
import { defaultAvatar, validAvatar } from '../domain/avatars'

/** Somebody's picture and name, with a second line under it. */
export function PersonLine({ id, name, avatar, under }: { id: string; name: string | null; avatar: { animal: string; colour: string } | null; under?: string }) {
  return (
    <span className="person">
      <AvatarPicture avatar={validAvatar(avatar) ? avatar : defaultAvatar(id)} size={34} label="" />
      <span>
        <span className="strong">{name?.trim() || 'No name yet'}</span>
        {under && <small className="muted block">{under}</small>}
      </span>
    </span>
  )
}
