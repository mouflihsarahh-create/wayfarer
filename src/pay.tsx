import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { type Trip, type Update, type PayInfo, type Transfer, fmt, personName, settle, stillOwed, uid } from './state'
import { nudge } from './cloud'
import { useCloud, usePlusOn } from './plus'
import { Av } from './ui'

/* ---------- IBAN + SEPA QR (EPC069-12, read by most European banking apps) ---------- */

export const cleanIban = (s: string) => s.replace(/\s+/g, '').toUpperCase()
export const formatIban = (s: string) => cleanIban(s).replace(/(.{4})/g, '$1 ').trim()

/** ISO 13616 check: moves the country code to the end and checks the remainder mod 97 is 1. */
export function validIban(raw: string) {
  const s = cleanIban(raw)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false
  const moved = s.slice(4) + s.slice(0, 4)
  let rem = 0
  for (const ch of moved) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55)
    for (const d of v) rem = (rem * 10 + Number(d)) % 97
  }
  return rem === 1
}

export function epcPayload(holder: string, iban: string, amount: number, note: string) {
  return ['BCD', '002', '1', 'SCT', '', holder.slice(0, 70), cleanIban(iban), `EUR${amount.toFixed(2)}`, '', '', note.slice(0, 140)].join('\n')
}

export const paypalLink = (user: string, amount: number) =>
  `https://www.paypal.com/paypalme/${encodeURIComponent(user.replace(/^@/, '').replace(/^.*paypal\.me\//i, ''))}/${amount.toFixed(2)}EUR`

/* ---------- My payment details ---------- */

export function PayInfoForm({ trip, update }: { trip: Trip; update: Update }) {
  const me = trip.people.find((p) => p.id === trip.me)
  const [paypal, setPaypal] = useState(me?.pay?.paypal ?? '')
  const [iban, setIban] = useState(me?.pay?.iban ? formatIban(me.pay.iban) : '')
  const [holder, setHolder] = useState(me?.pay?.holder ?? me?.name ?? '')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  if (!me) return null
  const save = () => {
    setErr(''); setMsg('')
    const ib = cleanIban(iban)
    if (ib && !validIban(ib)) return setErr('Cet IBAN n’est pas valide : vérifiez les chiffres.')
    if (ib && !holder.trim()) return setErr('Indiquez le nom du titulaire du compte.')
    const pp = paypal.trim().replace(/^@/, '').replace(/^.*paypal\.me\//i, '')
    if (pp && !/^[A-Za-z0-9]{1,30}$/.test(pp)) return setErr('Identifiant PayPal.me invalide (lettres et chiffres).')
    const pay: PayInfo = { ...(pp ? { paypal: pp } : {}), ...(ib ? { iban: ib, holder: holder.trim() } : {}) }
    update((t) => ({ ...t, people: t.people.map((p) => (p.id === t.me ? { ...p, pay } : p)) }))
    setMsg('Enregistré. Vos amis peuvent vous rembourser en un geste.')
  }
  return (
    <div className="panel col">
      <h2 style={{ fontSize: 22 }}>Comment {me.name} veut être remboursé</h2>
      <p className="note" style={{ margin: 0 }}>Visible uniquement par les membres de ce voyage. Wayfarer ne fait jamais transiter l’argent.</p>
      <div className="f2">
        <div><label className="lab" htmlFor="pp">Identifiant PayPal.me</label><input id="pp" className="in" placeholder="ex. : anadupont" value={paypal} onChange={(e) => setPaypal(e.target.value)} autoComplete="off" /></div>
        <div><label className="lab" htmlFor="ho">Titulaire du compte</label><input id="ho" className="in" value={holder} onChange={(e) => setHolder(e.target.value)} autoComplete="name" maxLength={70} /></div>
      </div>
      <div><label className="lab" htmlFor="ib">IBAN (pour le virement par QR code)</label><input id="ib" className="in" inputMode="text" autoComplete="off" spellCheck={false} placeholder="FR76 …" value={iban} onChange={(e) => setIban(formatIban(e.target.value))} maxLength={42} /></div>
      {err && <p className="err" role="alert">{err}</p>}
      {msg && <p className="note" style={{ margin: 0, color: '#1D5B33', fontWeight: 600 }}>{msg}</p>}
      <button className="btn b-dark" style={{ alignSelf: 'flex-start' }} onClick={save}>Enregistrer</button>
    </div>
  )
}

/* ---------- Pay one debt ---------- */

function QR({ text }: { text: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => { QRCode.toDataURL(text, { errorCorrectionLevel: 'M', margin: 1, width: 220 }).then(setSrc).catch(() => setSrc('')) }, [text])
  return src ? <img src={src} width={176} height={176} alt="QR code du virement, à scanner avec l’application de votre banque" style={{ background: '#fff', borderRadius: 12, padding: 6 }} /> : null
}

function PayOptions({ trip, update, to, amount, onClose }: { trip: Trip; update: Update; to: string; amount: number; onClose: () => void }) {
  const dest = trip.people.find((p) => p.id === to)
  const pay = dest?.pay
  const note = `Wayfarer ${trip.name.trim() || 'voyage'} - ${personName(trip, trip.me)}`
  const [copied, setCopied] = useState(false)
  const declare = () => {
    const x: Transfer = { id: uid(), from: trip.me, to, amount, at: Date.now(), status: 'declared' }
    update((t) => ({ ...t, transfers: [...(t.transfers ?? []), x] }), `a remboursé ${fmt(amount)} à ${personName(trip, to)}`)
    onClose()
  }
  return (
    <div className="payopts">
      {!pay?.paypal && !pay?.iban && <p style={{ margin: 0 }}>{personName(trip, to)} n’a pas encore indiqué comment être remboursé. Payez-le comme d’habitude, puis cliquez sur « J’ai payé ».</p>}
      {pay?.paypal && <a className="btn b-or" href={paypalLink(pay.paypal, amount)} target="_blank" rel="noreferrer">Payer {fmt(amount)} avec PayPal</a>}
      {pay?.iban && pay.holder && (
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <QR text={epcPayload(pay.holder, pay.iban, amount, note)} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <span style={{ fontSize: 13, color: 'rgba(255,255,255,.7)' }}>Scannez avec l’appli de votre banque, ou copiez :</span>
            <strong style={{ wordBreak: 'break-all' }}>{formatIban(pay.iban)}</strong>
            <span style={{ fontSize: 13 }}>{pay.holder} · {fmt(amount)} · « {note} »</span>
            <button className="btn b-line" style={{ color: '#fff', borderColor: '#fff', minHeight: 38, alignSelf: 'flex-start' }}
              onClick={() => { navigator.clipboard?.writeText(cleanIban(pay.iban!)).then(() => setCopied(true)).catch(() => {}) }}>{copied ? 'IBAN copié' : 'Copier l’IBAN'}</button>
          </div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn b-or" onClick={declare}>J’ai payé {fmt(amount)}</button>
        <button className="btn b-line" style={{ color: '#fff', borderColor: '#fff' }} onClick={onClose}>Annuler</button>
      </div>
    </div>
  )
}

/* ---------- The repayment list on Partage des frais ---------- */

export function Repayments({ trip, update }: { trip: Trip; update: Update }) {
  const plusOn = usePlusOn()
  const cloud = useCloud()
  const [open, setOpen] = useState<string | null>(null)
  const [nudged, setNudged] = useState<Record<string, string>>({})
  const tr = settle(trip)
  const pending = (trip.transfers ?? []).filter((x) => x.status === 'declared')
  const canNudge = plusOn && cloud.source.kind === 'cloud'

  const confirm = (x: Transfer) =>
    update((t) => ({ ...t, transfers: (t.transfers ?? []).map((y) => (y.id === x.id ? { ...y, status: 'confirmed' } : y)) }), `confirme avoir reçu ${fmt(x.amount)} de ${personName(trip, x.from)}`)
  const cancel = (x: Transfer) =>
    update((t) => ({ ...t, transfers: (t.transfers ?? []).filter((y) => y.id !== x.id) }))
  const remind = async (pid: string) => {
    if (cloud.source.kind !== 'cloud') return
    setNudged((n) => ({ ...n, [pid]: 'Envoi…' }))
    try {
      const r = await nudge(cloud.source.id, pid)
      setNudged((n) => ({ ...n, [pid]: r }))
    } catch (e) { setNudged((n) => ({ ...n, [pid]: e instanceof Error ? e.message : 'Échec de l’envoi' })) }
  }

  return (
    <>
      {tr.map((t) => {
        const left = t.from === trip.me ? stillOwed(trip, trip.me).find((o) => o.to === t.to)?.amount ?? 0 : t.amount
        const key = `${t.from}-${t.to}`
        return (
          <div key={key} className="row" style={{ flexWrap: 'wrap' }}>
            <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><Av trip={trip} id={t.from} />{personName(trip, t.from)} rembourse {personName(trip, t.to)}</span>
            <span style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <span className="num" style={{ color: 'var(--or)' }}>{fmt(t.amount)}</span>
              {plusOn && t.from === trip.me && left > 0 && open !== key && <button className="btn b-or" style={{ minHeight: 36, padding: '0 14px' }} onClick={() => setOpen(key)}>Payer</button>}
              {canNudge && t.from !== trip.me && (
                <button className="btn b-line" style={{ minHeight: 36, padding: '0 14px', color: '#fff', borderColor: 'rgba(255,255,255,.5)' }} disabled={!!nudged[t.from]} onClick={() => remind(t.from)}>
                  {nudged[t.from] ?? 'Relancer'}
                </button>
              )}
            </span>
            {open === key && <PayOptions trip={trip} update={update} to={t.to} amount={left} onClose={() => setOpen(null)} />}
          </div>
        )
      })}
      {pending.length > 0 && <h3 style={{ fontSize: 17, margin: '18px 0 4px' }}>En attente de confirmation</h3>}
      {pending.map((x) => (
        <div key={x.id} className="row">
          <span>{personName(trip, x.from)} dit avoir payé {fmt(x.amount)} à {personName(trip, x.to)}</span>
          {x.to === trip.me ? <button className="btn b-or" style={{ minHeight: 36, padding: '0 14px' }} onClick={() => confirm(x)}>Reçu</button>
            : x.from === trip.me ? <button className="btn b-line" style={{ minHeight: 36, padding: '0 14px', color: '#fff', borderColor: 'rgba(255,255,255,.5)' }} onClick={() => cancel(x)}>Annuler</button>
            : <span className="note" style={{ margin: 0, color: 'rgba(255,255,255,.6)' }}>en attente</span>}
        </div>
      ))}
      {!plusOn && tr.length > 0 && <p style={{ margin: '12px 0 0', fontSize: 14, color: 'rgba(255,255,255,.75)' }}>Avec <a href="#plus" style={{ color: '#fff', fontWeight: 700 }}>Plus</a> : remboursement en un geste (PayPal ou QR code bancaire) et relances automatiques.</p>}
    </>
  )
}
