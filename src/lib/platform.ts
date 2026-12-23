// Which kind of computer or phone this is, and the words that go with it.
//
// Axolotl's desktop half runs in Chrome or Edge on a Mac or on Windows; the
// phone half is an iPhone. The app behaves the same on both computers, but
// the words should not: a Windows user has File Explorer and OneDrive, not
// Finder and iCloud Drive, and presses Ctrl where a Mac user presses ⌘.

export type Os = 'mac' | 'windows' | 'ios' | 'android' | 'linux' | 'other'

interface NavLike {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
  userAgentData?: { platform?: string }
}

export function detectOs(nav: NavLike = typeof navigator === 'undefined' ? { userAgent: '' } : (navigator as unknown as NavLike)): Os {
  const ua = nav.userAgent ?? ''
  const hint = nav.userAgentData?.platform ?? nav.platform ?? ''
  if (/iPhone|iPad|iPod/.test(ua) || (hint === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1)) return 'ios'
  if (/Android/.test(ua)) return 'android'
  if (/^Win|Windows/i.test(hint) || /Windows NT/.test(ua)) return 'windows'
  if (/^Mac|macOS/i.test(hint) || /Macintosh|Mac OS X/.test(ua)) return 'mac'
  if (/Linux/i.test(hint) || /Linux/.test(ua)) return 'linux'
  return 'other'
}

export type Browser = 'chrome' | 'edge' | 'other'

/** Chrome and Edge can use a folder on the computer; no other browser can. */
export function detectBrowser(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent): Browser {
  if (/Edg\//.test(ua)) return 'edge'
  if (/OPR\/|SamsungBrowser/.test(ua)) return 'other'
  return /Chrome\//.test(ua) ? 'chrome' : 'other'
}

export interface PlatformWords {
  os: Os
  /** What the desktop is called in a sentence: "Mac", "PC" or "computer". */
  computer: string
  /** The cloud folder people usually keep the lab book in. */
  cloud: string
  /** The app that shows files. */
  files: string
  /** The modifier key, as printed on the keyboard. */
  mod: string
  /** How to see hidden folders such as .labcompanion. */
  showHidden: string
  /** A sensible place for the lab book folder. */
  suggestedFolder: string
  /** How to make the cloud drive keep every file of the folder on this computer. */
  keepDownloaded: string
}

export function wordsFor(os: Os): PlatformWords {
  switch (os) {
    case 'windows':
      return {
        os,
        computer: 'PC',
        cloud: 'OneDrive',
        files: 'File Explorer',
        mod: 'Ctrl',
        showHidden: 'In File Explorer, choose View → Show → Hidden items.',
        suggestedFolder: 'a folder such as OneDrive\\Documents\\Axolotl, or Documents\\Axolotl if you do not use OneDrive',
        keepDownloaded: 'In File Explorer, right-click the lab book folder and choose "Always keep on this device".',
      }
    case 'mac':
    case 'ios':
      return {
        os,
        computer: 'Mac',
        cloud: 'iCloud Drive',
        files: 'Finder',
        mod: '⌘',
        showHidden: 'In Finder, press ⌘ ⇧ . to show hidden folders.',
        suggestedFolder: 'a folder in iCloud Drive, such as iCloud Drive/Axolotl',
        keepDownloaded: 'In Finder, right-click the lab book folder and choose "Keep Downloaded".',
      }
    default:
      return {
        os,
        computer: 'computer',
        cloud: 'your cloud drive',
        files: 'your file manager',
        mod: 'Ctrl',
        showHidden: 'Turn on "show hidden files" in your file manager.',
        suggestedFolder: 'a folder in your cloud drive or Documents',
        keepDownloaded: 'Set your cloud drive to keep the lab book folder available offline.',
      }
  }
}

const OS = detectOs()
/** The words for this device. On the phone, "computer" still means the Mac or PC that holds the folder. */
export const PLATFORM: PlatformWords = OS === 'ios' || OS === 'android' ? { ...wordsFor('mac'), os: OS, computer: 'computer' } : wordsFor(OS)

/** "Mac", "PC" or "computer", for sentences such as "Edit this on your Mac". */
export const COMPUTER = PLATFORM.computer

/** True when a keyboard event used the platform's command key (⌘ on a Mac, Ctrl elsewhere). */
export function isMod(e: { metaKey: boolean; ctrlKey: boolean }, os: Os = OS): boolean {
  return os === 'mac' || os === 'ios' ? e.metaKey : e.ctrlKey
}

/** A shortcut as the user's keyboard prints it: "⌘B" on a Mac, "Ctrl+B" on Windows. */
export function shortcut(key: string, os: Os = OS): string {
  return os === 'mac' || os === 'ios' ? `⌘${key}` : `Ctrl+${key}`
}
