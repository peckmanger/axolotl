import QRCode from 'qrcode'
import { code128Bars } from '../domain/code128'
import { markingText, showMouse, type Mouse, type MouseLookups } from '../domain/mice'
import { printPage } from '../export/ExportPanel'
import { appUrl } from './MouseCodes'

// The printed card for a mouse (V2.37.0): the facts, the marking and the two
// codes on one sheet, through the browser's own print dialogue — which is
// also how it is saved as a PDF.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

function barcodeSvg(text: string): string {
  try {
    const { bars, width } = code128Bars(text)
    return `<svg viewBox="0 0 ${width} 30" preserveAspectRatio="none" style="width:58mm;height:12mm">
      ${bars.map((b) => `<rect x="${b.x}" y="0" width="${b.w}" height="30" fill="#000"/>`).join('')}</svg>`
  } catch {
    return ''
  }
}

function tailSvg(stripes: number | null): string {
  const n = Math.max(0, Math.min(3, stripes ?? 0))
  return `<svg viewBox="0 0 200 64" style="width:60mm">
    <path d="M0 14 C30 12 44 18 54 26 C100 24 150 32 194 42 C150 42 100 40 54 40 C44 50 26 56 0 54Z" fill="#f2f2f2" stroke="#000" stroke-width="2"/>
    ${Array.from({ length: n }, (_, i) => `<path d="M${72 + i * 16} 26 L${71 + i * 16} 41" stroke="#000" stroke-width="6"/>`).join('')}</svg>`
}

export async function printCard(mouse: Mouse, facts: { label: string; value: string }[], _look: MouseLookups): Promise<boolean> {
  const label = showMouse(mouse.number)
  const url = appUrl(`/mice/${mouse.id}`)
  let qr = ''
  try {
    qr = await QRCode.toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: 'M' })
  } catch {
    qr = ''
  }
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(label)}</title><style>
    @page { size: A5; margin: 12mm; }
    body { font: 11pt/1.45 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #000; }
    h1 { font-size: 24pt; margin: 0; letter-spacing: -.01em; }
    .sub { color: #555; margin: 2mm 0 6mm; }
    .cols { display: flex; gap: 8mm; align-items: flex-start; }
    table { border-collapse: collapse; width: 100%; }
    th { text-align: left; color: #555; font-weight: 500; padding: 1.2mm 6mm 1.2mm 0; vertical-align: top; white-space: nowrap; }
    td { padding: 1.2mm 0; font-weight: 600; }
    .codes { width: 46mm; flex: none; text-align: center; }
    .codes img { width: 38mm; }
    .cap { font-size: 8.5pt; color: #555; margin-top: 2mm; }
    hr { border: 0; border-top: 2px solid #000; margin: 4mm 0; }
  </style></head><body>
    <h1>${esc(label)}</h1>
    <div class="sub">${esc(markingText(mouse))}${mouse.lab_no ? ` · Lab no. ${esc(mouse.lab_no)}` : ''}</div>
    <hr>
    <div class="cols">
      <div style="flex:1">
        ${tailSvg(mouse.marking_scheme === 'tail' ? mouse.marking : null)}
        <table>${facts
          .filter((f) => f.value)
          .map((f) => `<tr><th>${esc(f.label)}</th><td>${esc(f.value)}</td></tr>`)
          .join('')}</table>
      </div>
      <div class="codes">
        ${qr ? `<img src="${qr}" alt="">` : ''}
        ${barcodeSvg(label)}
        <div class="cap">${esc(label)}</div>
      </div>
    </div>
  </body></html>`
  return printPage(html)
}
