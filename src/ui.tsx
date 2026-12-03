import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Trip } from './state'
import { shareLink, personName } from './state'

/* ---------- Tools: key, label, icon path, title, intro, group ---------- */

export type ToolKey = 'tableau' | 'groupe' | 'dates' | 'budget' | 'itineraire' | 'bagages' | 'formalites' | 'decalage' | 'frais' | 'suivi' | 'devises' | 'compte' | 'plus' | 'epargne'
export type GroupKey = 'home' | 'set' | 'plan' | 'prep' | 'go'

export const TOOLS: { k: ToolKey; label: string; icon: string; title: string; intro: string; group: GroupKey }[] = [
  { k: 'tableau', label: 'Tableau de bord', icon: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z', title: '', intro: 'Où en est le voyage.', group: 'home' },
  { k: 'groupe', label: 'Le groupe', icon: 'M8 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6M16 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6M3 20c0-3 2.2-5 5-5s5 2 5 5M13.5 15.3c.8-.2 1.6-.3 2.5-.3 2.8 0 5 2 5 5', title: 'Le groupe', intro: 'Qui part, et sous quel nom.', group: 'set' },
  { k: 'dates', label: 'Dates', icon: 'M4 6h16v14H4zM4 10h16M9 3v5M15 3v5', title: 'Dates', intro: 'Étape 1 · Les dates où le plus d’amis sont dispo.', group: 'plan' },
  { k: 'budget', label: 'Budget', icon: 'M4 20h16M7 20v-7M12 20V6M17 20v-10', title: 'Budget', intro: 'Étape 2 · Un budget qui convient à tous.', group: 'plan' },
  { k: 'itineraire', label: 'Itinéraire', icon: 'M5 19c7 0 3-12 14-12M5 19h.01M19 7h.01', title: 'Itinéraire', intro: 'Étape 3 · Le programme, jour par jour.', group: 'plan' },
  { k: 'epargne', label: 'Épargne', icon: 'M5 11a7 6 0 0 1 13-2h2v4h-2l-1 4h-3v-2h-4v2H7l-1-3a6 6 0 0 1-1-3zM15 10h.01M10 6.5a3 3 0 0 1 5 0', title: 'Épargne', intro: 'Mettre de côté chaque mois, pour être prêt à partir.', group: 'prep' },
  { k: 'bagages', label: 'Bagages', icon: 'M5 8h14v12H5zM9 8V5h6v3M5 13h14', title: 'Bagages', intro: 'Une liste commune, chacun coche les siennes.', group: 'prep' },
  { k: 'formalites', label: 'Formalités d’entrée', icon: 'M6 3h12v18H6zM12 8a3 3 0 1 0 0 6a3 3 0 1 0 0-6M9 17h6', title: 'Formalités d’entrée', intro: 'Les papiers à vérifier avant de partir.', group: 'prep' },
  { k: 'decalage', label: 'Décalage horaire', icon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z', title: 'Décalage horaire', intro: 'Arriver en forme.', group: 'prep' },
  { k: 'frais', label: 'Partage des frais', icon: 'M12 3a9 9 0 1 0 9 9h-9zM15 3.5A9 9 0 0 1 20.5 9H15z', title: 'Partage des frais', intro: 'Qui doit combien à qui.', group: 'go' },
  { k: 'suivi', label: 'Budget en direct', icon: 'M3 17l5-5 4 4 8-8M15 8h5v5', title: 'Budget en direct', intro: 'Les dépenses réelles face au budget prévu.', group: 'go' },
  { k: 'devises', label: 'Devises', icon: 'M4 8h15l-4-4M20 16H5l4 4', title: 'Devises', intro: 'Convertir les prix sur place.', group: 'go' },
]
TOOLS.push(
  { k: 'compte', label: 'Mon compte', icon: 'M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8M4 21c0-4 3.6-7 8-7s8 3 8 7', title: 'Mon compte', intro: 'Vos voyages, votre abonnement.', group: 'set' },
  { k: 'plus', label: 'Wayfarer Plus', icon: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z', title: 'Wayfarer Plus', intro: 'Le voyage en direct pour tout le groupe.', group: 'set' },
)
export const GROUPS: [GroupKey, string, string][] = [
  ['plan', 'Planifier', 'Avant de réserver, dans cet ordre'],
  ['prep', 'Préparer le départ', 'Ce qu’il faut avoir et savoir'],
  ['go', 'Pendant le voyage', 'Sur place, au quotidien'],
]
export const FLOW: ToolKey[] = ['groupe', 'dates', 'budget', 'itineraire', 'epargne', 'bagages', 'formalites', 'decalage', 'frais', 'suivi', 'devises']
export const tool = (k: ToolKey) => TOOLS.find((t) => t.k === k)!

/* ---------- Icons ---------- */

export function PathIcon({ d, size = 20, sw = 2 }: { d: string; size?: number; sw?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
export const Arrow = () => (
  <svg className="arr" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
)
export const Back = () => <PathIcon d="M19 12H5M11 6l-6 6 6 6" size={18} sw={2.2} />
export const X = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
)
export const Heart = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.1 1.8-1.9 3.3-3.1 5.4-3.1 3.6 0 5.7 3.8 4.2 7.2C19.5 16.4 12 21 12 21z" /></svg>
)
export const Check = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
)
export const StepIcon = ({ n, ok }: { n: number; ok: boolean }) => (ok ? <Check /> : <>{n}</>)

/* ---------- The road mark (logo, hero, header watermark) ---------- */

export function LogoMark() {
  return (
    <svg width="34" height="28" viewBox="0 0 32 26" fill="none" aria-hidden="true">
      <path d="M1 5.5C9.5 5.5 14.2 10 14.2 25" stroke="#fff" strokeWidth="5.6" />
      <path d="M31 5.5C22.5 5.5 17.8 10 17.8 25" stroke="#fff" strokeWidth="5.6" />
      <path className="lane" d="M1 5.5C9.5 5.5 14.2 10 14.2 25" stroke="#111" strokeWidth=".8" />
      <path className="lane" d="M31 5.5C22.5 5.5 17.8 10 17.8 25" stroke="#111" strokeWidth=".8" />
    </svg>
  )
}

export function Roads({ className, faint }: { className: string; faint?: boolean }) {
  const a = 'M1 5.5C9.5 5.5 14.2 10 14.2 31', b = 'M31 5.5C22.5 5.5 17.8 10 17.8 31'
  return (
    <svg className={className} viewBox="0 0 32 26" fill="none" aria-hidden="true">
      <path d={a} stroke="#111" strokeOpacity={faint ? 0.12 : 1} strokeWidth="5.6" />
      <path d={b} stroke="#111" strokeOpacity={faint ? 0.12 : 1} strokeWidth="5.6" />
      <path className="lane" d={a} stroke="#fff" strokeOpacity={faint ? 0.7 : 1} strokeWidth={faint ? 0.25 : 0.28} />
      <path className="lane" d={b} stroke="#fff" strokeOpacity={faint ? 0.7 : 1} strokeWidth={faint ? 0.25 : 0.28} />
    </svg>
  )
}

/* ---------- People ---------- */

const AVC: [string, string][] = [['#FFFFFF', '#111111'], ['#FFCFC6', '#111111'], ['#F7806B', '#111111'], ['#111111', '#FFFFFF'], ['#FFE38A', '#111111'], ['#BFE3D0', '#111111'], ['#E8E5E0', '#111111']]

export function Av({ trip, id }: { trip: Trip; id: string }) {
  const i = trip.people.findIndex((p) => p.id === id)
  const c = AVC[(i < 0 ? 6 : i) % AVC.length]
  const name = personName(trip, id)
  return <span className="av" style={{ background: c[0], color: c[1] }} aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
}

export function VoteRow({ trip, yes }: { trip: Trip; yes: (id: string) => boolean }) {
  return (
    <span className="vrow">
      {trip.people.map((p) => (
        <span key={p.id} className={`vav ${yes(p.id) ? 'yes' : ''}`} title={p.name}><Av trip={trip} id={p.id} /></span>
      ))}
    </span>
  )
}

export const names = (a: string[]) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' et ' + a[a.length - 1])
export const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`

/** The group agreement panel used by Budget and Itinéraire. */
export function VoteBox({ trip, agree, what, onToggle }: { trip: Trip; agree: string[]; what: string; onToggle: () => void }) {
  const a = trip.people.filter((p) => agree.includes(p.id))
  const all = a.length === trip.people.length
  const mine = agree.includes(trip.me)
  return (
    <div className="panel" aria-live="polite">
      <h2 style={{ fontSize: 22 }}>{all ? 'Tout le monde est d’accord' : `${a.length} sur ${trip.people.length} d’accord`}</h2>
      <p className="note" style={{ margin: '4px 0 12px' }}>{all ? 'Cette étape est validée par le groupe.' : `L’étape est validée quand tout le groupe a donné son accord sur ${what}.`}</p>
      <div className="vlist">
        {trip.people.map((p) => {
          const y = agree.includes(p.id)
          return (
            <span key={p.id} className={`vp ${y ? 'yes' : ''}`}>
              <Av trip={trip} id={p.id} /><span>{p.name}{p.id === trip.me ? ' (vous)' : ''}</span><small>{y ? 'D’accord' : 'En attente'}</small>
            </span>
          )
        })}
      </div>
      <button className={`btn ${mine ? 'b-line' : 'b-or'}`} style={{ marginTop: 14 }} onClick={onToggle}>{mine ? 'Retirer mon accord' : 'Je suis d’accord'}</button>
    </div>
  )
}

/* ---------- Page chrome ---------- */

export function CopyLink({ trip, page }: { trip: Trip; page: string }) {
  const [ok, setOk] = useState(false)
  const copy = async () => {
    const link = shareLink(trip, page)
    try {
      // Safari only allows the copy during the click itself, so hand it the link as a promise.
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': link.then((u) => new Blob([u], { type: 'text/plain' })) })])
      } else {
        await navigator.clipboard.writeText(await link)
      }
    } catch {
      const url = await link
      try { await navigator.clipboard.writeText(url) } catch { window.prompt('Copiez ce lien :', url) }
    }
    setOk(true)
    setTimeout(() => setOk(false), 1800)
  }
  return <button className="btn b-dark" style={{ minHeight: 42 }} onClick={copy} aria-live="polite">{ok ? 'Lien copié' : 'Copier le lien'}</button>
}

export function PageHeader({ trip, k, title }: { trip: Trip; k: ToolKey; title?: string }) {
  const t = tool(k)
  const grp = GROUPS.find((g) => g[0] === t.group)
  return (
    <header className="ph g">
      <RoadY className="wmy" faint />
      <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
        <span style={{ fontWeight: 700 }}>{k === 'tableau' ? 'Tableau de bord' : `${grp ? grp[1] + ' / ' : ''}${t.label}`}</span>
        <CopyLink trip={trip} page={k} />
      </div>
      <h1>{title ?? t.title}.</h1>
      <p>{t.intro}</p>
    </header>
  )
}

export function Pager({ k }: { k: ToolKey }) {
  const i = FLOW.indexOf(k)
  if (i < 0) return null
  const p = FLOW[i - 1], n = FLOW[i + 1]
  return (
    <nav className="pager" aria-label="Étapes">
      {p ? <a className="btn b-line" href={`#${p}`}><Back />{tool(p).label}</a> : <span />}
      {n ? <a className="btn b-dark" href={`#${n}`}>Suivant : {tool(n).label} <Arrow /></a> : <a className="btn b-dark" href="#tableau">Retour au tableau de bord <Arrow /></a>}
    </nav>
  )
}

export function Ring({ done, total, size, track }: { done: number; total: number; size: number; track: string }) {
  const C = 2 * Math.PI * 50
  const dash = `${(total ? (done / total) * C : 0).toFixed(1)} ${C.toFixed(1)}`
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="50" fill="none" stroke={track} strokeWidth="14" />
      <circle cx="60" cy="60" r="50" fill="none" stroke="#F03C24" strokeWidth="14" strokeLinecap="round" strokeDasharray={dash} transform="rotate(-90 60 60)" />
    </svg>
  )
}

export const Panel = ({ children, className = '', style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) => (
  <div className={`panel ${className}`} style={style}>{children}</div>
)

/** The big "Y": two lanes that merge into one road going down — the group leaving together. */
export function RoadY({ className, faint }: { className: string; faint?: boolean }) {
  const d = 'M40 -40 C40 260 330 300 330 560 L330 1240 M620 -40 C620 260 330 300 330 560'
  return (
    <svg className={className} viewBox="0 0 660 1200" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      <path d={d} fill="none" stroke="#111" strokeOpacity={faint ? 0.13 : 1} strokeWidth="150" />
      <path className="lane-y" d={d} fill="none" stroke="#fff" strokeOpacity={faint ? 0.75 : 1} strokeWidth="9" />
    </svg>
  )
}

/* ---------- Confirm box (the browser's confirm() is blocked in some apps' built-in browsers) ---------- */

type Ask = { text: string; ok: string; resolve: (yes: boolean) => void }
let showAsk: ((a: Ask) => void) | null = null

/** Asks a yes/no question inside the page. Resolves true on the confirm button. */
export function confirmBox(text: string, ok = 'Confirmer'): Promise<boolean> {
  return new Promise((resolve) => (showAsk ? showAsk({ text, ok, resolve }) : resolve(window.confirm(text))))
}

export function ConfirmHost() {
  const [ask, setAsk] = useState<Ask | null>(null)
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { showAsk = setAsk; return () => { showAsk = null } }, [])
  useEffect(() => { if (ask && box.current && !box.current.open) box.current.showModal() }, [ask])
  const answer = (yes: boolean) => {
    ask?.resolve(yes)
    setAsk(null)
    box.current?.close()
  }
  return (
    <dialog ref={box} className="ask" aria-labelledby="ask-t" onCancel={(e) => { e.preventDefault(); answer(false) }}>
      {ask && (
        <>
          <p id="ask-t">{ask.text}</p>
          <div className="ask-b">
            <button className="btn b-line" onClick={() => answer(false)}>Annuler</button>
            <button className="btn b-dark" autoFocus onClick={() => answer(true)}>{ask.ok}</button>
          </div>
        </>
      )}
    </dialog>
  )
}
