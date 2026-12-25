import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { code128Bars } from '../domain/code128'

// A code per cage and per mouse (V2.37.0). The QR holds the address of the
// page in Axolotl, so the phone's own camera opens it; the barcode holds the
// number itself, for a reader at the bench.

/** The address a code opens: the app's own, so it works wherever it is installed. */
export const appUrl = (path: string) => `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}${path}`

export function Barcode({ text }: { text: string }) {
  let plan: { bars: { x: number; w: number }[]; width: number }
  try {
    plan = code128Bars(text)
  } catch {
    return null
  }
  return (
    <svg viewBox={`0 0 ${plan.width} 30`} className="barcode" role="img" aria-label={`Barcode, ${text}`} preserveAspectRatio="none">
      <rect x="0" y="0" width={plan.width} height="30" fill="#fff" />
      {plan.bars.map((b, i) => (
        <rect key={i} x={b.x} y="0" width={b.w} height="30" fill="#000" />
      ))}
    </svg>
  )
}

export function useQrDataUrl(text: string): string | null {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void QRCode.toDataURL(text, { margin: 1, width: 320, errorCorrectionLevel: 'M' })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(null))
    return () => {
      alive = false
    }
  }, [text])
  return src
}

function downloadDataUrl(dataUrl: string, name: string) {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = name
  a.click()
}

/** The QR and the barcode together, with the three things you do with them. */
export function CodeBlock({ path, label, blurb }: { path: string; label: string; blurb: string }) {
  const url = appUrl(path)
  const qr = useQrDataUrl(url)
  const [said, setSaid] = useState('')
  return (
    <div className="panel-box code-box">
      {qr ? <img className="qr" src={qr} alt={`QR code for ${label}`} /> : <div className="qr" aria-hidden="true" />}
      <div className="grow">
        <b>Scan opens {label}</b>
        <p className="muted small">{blurb}</p>
        <Barcode text={label} />
        <div className="actions tight">
          <button className="btn sm" onClick={() => void navigator.clipboard?.writeText(url).then(() => setSaid('Address copied.'))}>
            Copy address
          </button>
          <button className="btn sm" disabled={!qr} onClick={() => qr && downloadDataUrl(qr, `${label}.png`)}>
            Download
          </button>
        </div>
        <p className="muted small" role="status">
          {said}
        </p>
      </div>
    </div>
  )
}
