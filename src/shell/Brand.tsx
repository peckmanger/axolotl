import mark from './mark.svg?raw'

export const APP_NAME = 'Axolotl'

export function Mark() {
  return <span className="mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: mark }} />
}
