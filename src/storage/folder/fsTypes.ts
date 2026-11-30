// The parts of the File System Access API the app uses. Typed here because
// TypeScript's DOM types lack queryPermission/requestPermission, and so tests
// can supply an in-memory folder.

export type PermissionState = 'granted' | 'denied' | 'prompt'
export interface PermissionOpts {
  mode: 'read' | 'readwrite'
}

/** What the app needs of a File: text for records, bytes for attachments. */
export interface FileLike {
  text(): Promise<string>
  arrayBuffer?(): Promise<ArrayBuffer>
  lastModified: number
  size?: number
  type?: string
}

export interface FileHandleLike {
  kind: 'file'
  name: string
  getFile(): Promise<FileLike>
  createWritable(): Promise<{ write(data: string | Blob | ArrayBuffer): Promise<void>; close(): Promise<void> }>
}

export interface DirHandleLike {
  kind: 'directory'
  name: string
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirHandleLike>
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandleLike>
  removeEntry(name: string, opts?: { recursive?: boolean }): Promise<void>
  keys(): AsyncIterable<string>
  values(): AsyncIterable<FileHandleLike | DirHandleLike>
  queryPermission(opts: PermissionOpts): Promise<PermissionState>
  requestPermission(opts: PermissionOpts): Promise<PermissionState>
}

export type DirectoryPicker = () => Promise<DirHandleLike>

type WindowWithPicker = Window & {
  showDirectoryPicker?: (opts?: { id?: string; mode?: 'read' | 'readwrite'; startIn?: string }) => Promise<DirHandleLike>
}

/** True in Chrome and Edge on desktop. False in Safari, Firefox and on iPhone. */
export function folderAccessSupported(w: Window = window): boolean {
  return typeof (w as WindowWithPicker).showDirectoryPicker === 'function'
}

export const browserPicker: DirectoryPicker = () =>
  (window as WindowWithPicker).showDirectoryPicker!({ id: 'lab-companion', mode: 'readwrite', startIn: 'documents' })
