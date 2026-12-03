import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import {
  sb, fr, signIn, signUp, sendMagicLink, signOut, startCheckout, openBillingPortal, listMyTrips, createCloudTrip,
  deleteCloudTrip, makeInvite, getEmailReminders, setEmailReminders, OFFERS, type Kind, type PlusStatus, type CloudTripRow,
} from './cloud'
import {
  type Trip, type Update, type Source, type SyncState, EXPENSE_CATS, LEVELS, fmt, tripDates, tripDays, parseISO,
  balances, settle, personName, rangeLabel,
} from './state'
import { Arrow, Check, X, confirmBox, plural } from './ui'

/* =========================================================
   Shared cloud context (who is signed in, what is open, is it Plus)
   ========================================================= */

export interface CloudCtx {
  user: User | null
  ready: boolean
  plus: PlusStatus              // the signed-in user's own subscription
  source: Source
  sync: SyncState
  tripPlus: boolean             // the open trip is synced (subscription of its owner, or a pass)
  openLocal: () => void
  openCloud: (id: string) => void
  refresh: () => void
}
export const Cloud = createContext<CloudCtx>(null as unknown as CloudCtx)
export const useCloud = () => useContext(Cloud)

/** Plus features are on when the open trip is synced Plus, or the user subscribes. */
export function usePlusOn() {
  const c = useCloud()
  return c.plus.subscribed || (c.source.kind === 'cloud' && c.tripPlus)
}

const configured = !!sb

/* ---------- Small pieces ---------- */

export function PlusBadge({ dark }: { dark?: boolean }) {
  return <span className="pill" style={{ background: dark ? 'var(--or)' : 'var(--ink)', color: dark ? 'var(--ink)' : '#fff' }}>Plus</span>
}

export function SyncBadge() {
  const { source, sync } = useCloud()
  if (source.kind === 'local') return null
  const label: Record<SyncState, string> = {
    local: '', loading: 'Chargement…', saved: 'Synchronisé', saving: 'Enregistrement…',
    readonly: 'Lecture seule', offline: 'Connectez-vous', error: 'Erreur de synchro',
  }
  const ok = sync === 'saved' || sync === 'saving'
  return (
    <span className="pill" title="Voyage partagé" style={{ background: ok ? '#E7F3EA' : '#FFE0D9', color: ok ? '#1D5B33' : '#9A1F14' }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: 'currentColor', marginRight: 6 }} />{label[sync]}
    </span>
  )
}

/** Shown in place of a Plus-only tool. */
export function PlusGate({ what, children }: { what: string; children?: ReactNode }) {
  return (
    <div className="panel dark" style={{ display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'flex-start' }}>
      <PlusBadge dark />
      <h2 style={{ fontSize: 'clamp(28px,3.4vw,40px)' }}>{what}</h2>
      {children}
      <a className="btn b-or" href="#plus">Découvrir Wayfarer Plus <Arrow /></a>
    </div>
  )
}

function Err({ msg }: { msg: string }) {
  return msg ? <p className="err" role="alert">{msg}</p> : null
}

/* =========================================================
   Wayfarer Plus — the offer
   ========================================================= */

const FEATURES: [string, string][] = [
  ['Groupe synchronisé', 'Chacun son compte, le voyage se met à jour en direct sur tous les téléphones : votes, dépenses, bagages.'],
  ['Budget en direct', 'Les dépenses réelles face au budget prévu, par catégorie, avec le reste à dépenser par jour et une alerte en cas de dépassement.'],
  ['Devises et reçus', 'Taux de change du jour, dépenses saisies en monnaie locale et converties, photo du reçu jointe à chaque dépense.'],
  ['Voyages illimités et export', 'Tous vos voyages au même endroit, et le bilan des dépenses exporté en tableur ou en PDF.'],
]

export function PlusPage() {
  const c = useCloud()
  const [busy, setBusy] = useState<Kind | ''>('')
  const [err, setErr] = useState('')
  const buy = async (k: Kind) => {
    setErr('')
    if (!c.user) { location.hash = 'compte'; return }
    if (k === 'pass' && c.source.kind !== 'cloud') { location.hash = 'groupe'; return }
    setBusy(k)
    try { await startCheckout(k, c.source.kind === 'cloud' ? c.source.id : undefined) } catch (e) { setErr(e instanceof Error ? e.message : fr(e)); setBusy('') }
  }
  const sub = c.plus.subscribed
  return (
    <div className="col" style={{ gap: 24 }}>
      <div className="two">
        <div className="panel col">
          <h2 style={{ fontSize: 26 }}>Gratuit, pour toujours</h2>
          <p style={{ margin: 0 }}>Les 10 outils, un voyage, enregistré dans ce navigateur, partageable par lien.</p>
          <ul className="plist">
            {['Dates, budget, itinéraire', 'Bagages, formalités, décalage', 'Partage des frais et devises'].map((x) => <li key={x}><Check size={16} />{x}</li>)}
          </ul>
        </div>
        <div className="panel dark lift col">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}><h2 style={{ fontSize: 26 }}>Wayfarer Plus</h2><PlusBadge dark /></div>
          <p style={{ margin: 0, color: 'rgba(255,255,255,.8)' }}>Tout le gratuit, et le voyage vit en direct pour tout le groupe.</p>
          {FEATURES.map(([t, d]) => (
            <div key={t} className="row" style={{ alignItems: 'flex-start' }}>
              <span><strong style={{ display: 'block' }}>{t}</strong><span style={{ fontSize: 14, color: 'rgba(255,255,255,.75)' }}>{d}</span></span>
            </div>
          ))}
        </div>
      </div>

      {sub ? (
        <div className="panel col" style={{ alignItems: 'flex-start' }}>
          <h2 style={{ fontSize: 24 }}>Vous êtes abonné{c.plus.plan === 'yearly' ? ' (annuel)' : ' (mensuel)'}</h2>
          <p style={{ margin: 0 }}>{c.plus.until ? `Prochaine échéance le ${new Date(c.plus.until).toLocaleDateString('fr-FR')}.` : 'Abonnement actif.'} Vos amis profitent de Plus dans tous les voyages que vous créez.</p>
          <ManageButton />
        </div>
      ) : (
        <div className="lvl" role="group" aria-label="Choisir une offre">
          {(['monthly', 'yearly', 'pass'] as Kind[]).map((k) => (
            <button key={k} aria-pressed={k === 'yearly'} onClick={() => buy(k)} disabled={!!busy || !configured}>
              <strong>{OFFERS[k].label}</strong>
              <span className="big" style={{ fontSize: 40 }}>{OFFERS[k].price}</span>
              <span style={{ fontSize: 13 }}>{OFFERS[k].per}</span>
              <span className={`fit ${k === 'yearly' ? 'ok' : 'ok'}`}>{k === 'pass' ? 'Tout le groupe, pour ce voyage' : k === 'yearly' ? '2 mois offerts' : 'Sans engagement'}</span>
              <span style={{ marginTop: 'auto', fontWeight: 700 }}>{busy === k ? 'Ouverture du paiement…' : !c.user ? 'Créer un compte' : k === 'pass' && c.source.kind !== 'cloud' ? 'Choisir le voyage' : 'Choisir'}</span>
            </button>
          ))}
        </div>
      )}
      <Err msg={err} />
      <p className="note" style={{ margin: 0 }}>Paiement sécurisé par Stripe : Wayfarer ne voit jamais votre carte. L’abonnement se résilie en un clic, depuis Mon compte. Prix TTC.</p>
    </div>
  )
}

function ManageButton() {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <>
      <button className="btn b-dark" disabled={busy} onClick={async () => {
        setBusy(true); setErr('')
        try { await openBillingPortal() } catch (e) { setErr(e instanceof Error ? e.message : fr(e)); setBusy(false) }
      }}>{busy ? 'Ouverture…' : 'Gérer mon abonnement'}</button>
      <Err msg={err} />
    </>
  )
}

/* =========================================================
   Mon compte — sign in, plan, my trips
   ========================================================= */

export function Compte({ trip }: { trip: Trip; update: Update }) {
  const c = useCloud()
  if (!configured) return <div className="panel"><p style={{ margin: 0 }}>Les comptes ne sont pas encore activés sur ce site.</p></div>
  if (!c.ready) return <p className="note">Chargement…</p>
  return c.user ? <Account trip={trip} /> : <AuthForm />
}

function AuthForm() {
  const [mode, setMode] = useState<'in' | 'up' | 'link'>('in')
  const [email, setEmail] = useState('')
  const [pwd, setPwd] = useState('')
  const [name, setName] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(''); setMsg(''); setBusy(true)
    try {
      if (mode === 'in') await signIn(email.trim(), pwd)
      else if (mode === 'up') {
        const r = await signUp(email.trim(), pwd, name.trim())
        if (r.needsConfirm) setMsg('Compte créé. Ouvrez l’e-mail de confirmation, puis revenez vous connecter.')
      } else { await sendMagicLink(email.trim()); setMsg('Lien envoyé. Ouvrez-le depuis cet appareil pour vous connecter.') }
    } catch (e2) { setErr(fr(e2)) } finally { setBusy(false) }
  }
  return (
    <div className="two">
      <form className="panel col" onSubmit={submit}>
        <div className="seg" role="group" aria-label="Connexion ou inscription" style={{ alignSelf: 'flex-start' }}>
          <button type="button" aria-pressed={mode === 'in'} onClick={() => setMode('in')}>Se connecter</button>
          <button type="button" aria-pressed={mode === 'up'} onClick={() => setMode('up')}>Créer un compte</button>
          <button type="button" aria-pressed={mode === 'link'} onClick={() => setMode('link')}>Lien par e-mail</button>
        </div>
        {mode === 'up' && <div><label className="lab" htmlFor="a-name">Prénom</label><input id="a-name" className="in" autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></div>}
        <div><label className="lab" htmlFor="a-mail">E-mail</label><input id="a-mail" className="in" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        {mode !== 'link' && <div><label className="lab" htmlFor="a-pwd">Mot de passe</label><input id="a-pwd" className="in" type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} minLength={6} value={pwd} onChange={(e) => setPwd(e.target.value)} required /></div>}
        <Err msg={err} />
        {msg && <p className="note" style={{ margin: 0, color: '#1D5B33', fontWeight: 600 }}>{msg}</p>}
        <button className="btn b-dark" style={{ alignSelf: 'flex-start' }} disabled={busy}>{busy ? 'Un instant…' : mode === 'in' ? 'Se connecter' : mode === 'up' ? 'Créer mon compte' : 'Recevoir le lien'}</button>
      </form>
      <div className="panel dark lift col">
        <h2 style={{ fontSize: 26 }}>Pourquoi un compte ?</h2>
        <p style={{ margin: 0, color: 'rgba(255,255,255,.8)' }}>Sans compte, tout reste dans ce navigateur. Avec un compte, vous rejoignez les voyages de vos amis et, avec Plus, le voyage se synchronise en direct sur tous les téléphones.</p>
        <div className="row"><span>Vos données</span><span className="num">Chiffrées, hébergées à Paris</span></div>
        <div className="row"><span>Votre carte</span><span className="num">Jamais chez Wayfarer</span></div>
      </div>
    </div>
  )
}

function Account({ trip }: { trip: Trip }) {
  const c = useCloud()
  const [trips, setTrips] = useState<CloudTripRow[] | null>(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  useEffect(() => { listMyTrips().then(setTrips).catch((e) => setErr(fr(e))) }, [tick, c.source])
  const remove = async (t: CloudTripRow) => {
    if (!(await confirmBox(`Supprimer définitivement le voyage « ${t.name} » pour tout le groupe ? Cette action ne peut pas être annulée.`, 'Supprimer'))) return
    try {
      await deleteCloudTrip(t.id)
      if (c.source.kind === 'cloud' && c.source.id === t.id) c.openLocal()
      setTick((x) => x + 1)
    } catch (e) { setErr(fr(e)) }
  }
  const mine = (t: CloudTripRow) => t.owner_id === c.user!.id
  const active = (t: CloudTripRow) => c.plus.subscribed && mine(t) || (t.plus_until && Date.parse(t.plus_until) > Date.now())
  return (
    <div className="two">
      <div className="col">
        <div className="panel col">
          <h2 style={{ fontSize: 24 }}>Mes voyages</h2>
          <button className={`row`} style={{ background: 'none', border: 0, borderTop: '1px solid var(--line)', cursor: 'pointer', textAlign: 'left', font: 'inherit' }} onClick={() => { c.openLocal(); location.hash = 'tableau' }}>
            <span><strong>{c.source.kind === 'local' ? `${trip.name.trim() || 'Notre voyage'} ` : 'Voyage sur cet appareil '}</strong><small style={{ display: 'block', color: 'var(--muted)' }}>Enregistré dans ce navigateur uniquement</small></span>
            {c.source.kind === 'local' ? <span className="pill" style={{ background: 'var(--ink)', color: '#fff' }}>Ouvert</span> : <Arrow />}
          </button>
          {trips === null && <p className="note" style={{ margin: 0 }}>Chargement…</p>}
          {trips?.map((t) => (
            <div key={t.id} className="row">
              <button style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit', flex: 1 }} onClick={() => { c.openCloud(t.id); location.hash = 'tableau' }}>
                <strong>{t.name}</strong>
                <small style={{ display: 'block', color: 'var(--muted)' }}>{mine(t) ? 'Créé par vous' : 'Partagé avec vous'} · {active(t) ? 'synchronisé' : 'non synchronisé'} · modifié le {new Date(t.updated_at).toLocaleDateString('fr-FR')}</small>
              </button>
              {c.source.kind === 'cloud' && c.source.id === t.id && <span className="pill" style={{ background: 'var(--ink)', color: '#fff' }}>Ouvert</span>}
              {mine(t) && <button className="ib sm" aria-label={`Supprimer ${t.name}`} onClick={() => remove(t)}><X /></button>}
            </div>
          ))}
          {trips?.length === 0 && <p className="note" style={{ margin: 0 }}>Aucun voyage partagé pour l’instant. Partagez votre voyage depuis l’écran Le groupe.</p>}
          <Err msg={err} />
        </div>
      </div>
      <div className="panel dark lift col">
        <p style={{ margin: 0, color: 'rgba(255,255,255,.7)' }}>Connecté avec {c.user!.email}</p>
        <div className="big" style={{ fontSize: 'clamp(40px,5vw,60px)', color: 'var(--or)' }}>{c.plus.subscribed ? 'Plus' : 'Gratuit'}</div>
        <p style={{ margin: 0 }}>{c.plus.subscribed ? `${c.plus.plan === 'yearly' ? 'Abonnement annuel' : 'Abonnement mensuel'}${c.plus.until ? `, jusqu’au ${new Date(c.plus.until).toLocaleDateString('fr-FR')}` : ''}.` : 'Un voyage, outils de base, sans synchronisation.'}</p>
        {c.plus.subscribed ? <ManageButton /> : <a className="btn b-or" href="#plus" style={{ alignSelf: 'flex-start' }}>Passer à Plus</a>}
        <EmailOptOut />
        <button className="btn b-line" style={{ alignSelf: 'flex-start', color: '#fff', borderColor: '#fff' }} onClick={async () => { await signOut(); c.openLocal() }}>Se déconnecter</button>
      </div>
    </div>
  )
}

function EmailOptOut() {
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => { getEmailReminders().then(setOn).catch(() => setOn(true)) }, [])
  if (on === null) return null
  return (
    <label className="toggle" htmlFor="mail-rem" style={{ color: '#fff' }}>
      <span>Recevoir les relances par e-mail<small style={{ display: 'block', fontWeight: 400, color: 'rgba(255,255,255,.7)' }}>Rappels des votes, des bagages et des remboursements.</small></span>
      <input id="mail-rem" type="checkbox" checked={on} onChange={async (e) => { const v = e.target.checked; setOn(v); try { await setEmailReminders(v) } catch { setOn(!v) } }} />
    </label>
  )
}

/* =========================================================
   Partage du voyage (on the Le groupe screen)
   ========================================================= */

export function SharePanel({ trip, update }: { trip: Trip; update: Update }) {
  const c = useCloud()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [link, setLink] = useState('')
  if (!configured) return null
  const id = c.source.kind === 'cloud' ? c.source.id : null

  const share = async () => {
    setErr(''); setBusy(true)
    let newId: string | null = null
    try {
      newId = await createCloudTrip(trip.name.trim() || 'Notre voyage', trip)
      const id = newId
      // Open the shared trip only once payment is on its way, so a failure leaves this page as it was.
      if (c.plus.subscribed) c.openCloud(id)
      else await startCheckout('pass', id, () => c.openCloud(id))
    } catch (e) {
      // Payment didn't start: don't leave an unpaid, read-only copy behind.
      if (newId && !c.plus.subscribed) await deleteCloudTrip(newId).catch(() => {})
      setErr(e instanceof Error && !/sign in|unpaid/i.test(e.message) ? e.message : fr(e))
    } finally { setBusy(false) }
  }
  const invite = async () => {
    setErr('')
    try {
      const l = await makeInvite(id!)
      setLink(l)
      try { await navigator.clipboard.writeText(l) } catch { /* shown below */ }
    } catch (e) { setErr(fr(e)) }
  }

  return (
    <div className="panel col">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 22 }}>Voyager synchronisés</h2><PlusBadge />
      </div>
      {!c.user ? (
        <>
          <p style={{ margin: 0 }}>Créez un compte pour que chaque ami ait le voyage à jour sur son téléphone.</p>
          <a className="btn b-dark" href="#compte" style={{ alignSelf: 'flex-start' }}>Se connecter</a>
        </>
      ) : !id ? (
        <>
          <p style={{ margin: 0 }}>{c.plus.subscribed ? 'Votre abonnement Plus inclut la synchronisation : partagez ce voyage avec le groupe.' : `Mettez ce voyage en ligne pour tout le groupe : ${OFFERS.pass.price} une fois avec le Pass voyage, ou inclus dans l’abonnement.`}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn b-or" disabled={busy} onClick={share}>{busy ? 'Un instant…' : c.plus.subscribed ? 'Partager ce voyage' : `Partager avec le Pass (${OFFERS.pass.price})`}</button>
            {!c.plus.subscribed && <a className="btn b-line" href="#plus">Voir l’abonnement</a>}
          </div>
        </>
      ) : c.sync === 'readonly' ? (
        <>
          <p style={{ margin: 0 }}>Ce voyage n’est pas (ou plus) synchronisé : il reste lisible mais ne se modifie plus.</p>
          <button className="btn b-or" style={{ alignSelf: 'flex-start' }} onClick={() => startCheckout('pass', id).catch((e) => setErr(e.message))}>Activer le Pass voyage ({OFFERS.pass.price})</button>
        </>
      ) : (
        <>
          <p style={{ margin: 0 }}>Ce voyage est partagé. Envoyez le lien d’invitation à vos amis : il est valable 14 jours.</p>
          <label className="toggle" htmlFor="rem-auto">
            <span>Relances automatiques<small style={{ display: 'block', fontWeight: 400, color: 'var(--muted)' }}>Chaque matin, Wayfarer rappelle par e-mail à chacun ce qu’il lui reste à faire (au plus tous les 2 jours).</small></span>
            <input id="rem-auto" type="checkbox" checked={trip.settings?.reminders !== false} onChange={(e) => update((t) => ({ ...t, settings: { ...(t.settings ?? {}), reminders: e.target.checked } }), e.target.checked ? 'a activé les relances automatiques' : 'a désactivé les relances automatiques')} />
          </label>
          <button className="btn b-dark" style={{ alignSelf: 'flex-start' }} onClick={invite}>Créer un lien d’invitation</button>
          {link && <><label className="lab" htmlFor="inv">Lien copié</label><input id="inv" className="in" readOnly value={link} onFocus={(e) => e.target.select()} /></>}
        </>
      )}
      <Err msg={err} />
    </div>
  )
}

/* =========================================================
   Budget en direct (Plus)
   ========================================================= */

export function Suivi({ trip }: { trip: Trip; update: Update }) {
  const on = usePlusOn()
  const lv = LEVELS[trip.budget.level]
  const days = tripDays(trip)
  const n = trip.people.length
  const d = tripDates(trip)
  const data = useMemo(() => {
    const planned = EXPENSE_CATS.map((c) => ({ ...c, planned: c.part >= 0 ? lv.split[c.part] * days * n : 0, spent: 0 }))
    for (const e of trip.expenses) {
      const row = planned.find((p) => p.k === (e.cat ?? 'autre'))!
      row.spent += e.amount
    }
    const plannedTotal = lv.perDay * days * n
    const spent = trip.expenses.reduce((s, e) => s + e.amount, 0)
    // Days left: during the trip, count from today; before it, the whole trip.
    let left = days
    if (d) {
      const today = new Date(); today.setHours(0, 0, 0, 0)
      const start = parseISO(d.from), end = parseISO(d.to)
      if (today > end) left = 0
      else if (today >= start) left = Math.round((end.getTime() - today.getTime()) / 864e5) + 1
    }
    const remain = plannedTotal - spent
    return { planned, plannedTotal, spent, left, remain, perDayLeft: left ? remain / left / n : 0 }
  }, [trip, lv, days, n, d])

  if (!on) {
    return (
      <PlusGate what="Suivez vos dépenses face au budget, en direct.">
        <p style={{ margin: 0, color: 'rgba(255,255,255,.8)' }}>Chaque dépense est classée (hébergement, repas, transports, activités) et comparée au niveau {lv.label} choisi. Vous voyez le reste à dépenser par jour et êtes alerté dès que le groupe dépasse.</p>
      </PlusGate>
    )
  }

  const over = data.planned.filter((p) => p.planned > 0 && p.spent > p.planned)
  const pct = data.plannedTotal ? Math.round((data.spent / data.plannedTotal) * 100) : 0
  return (
    <div className="two">
      <div className="col">
        {over.length > 0 && (
          <div className="panel" role="alert" style={{ borderColor: 'var(--or)', boxShadow: '6px 6px 0 var(--or)' }}>
            <strong style={{ display: 'block', fontSize: 18 }}>Attention, le budget est dépassé</strong>
            <span>{over.map((o) => `${o.label} : +${fmt(o.spent - o.planned)}`).join(' · ')}</span>
          </div>
        )}
        <div className="panel">
          <h2 style={{ fontSize: 22, marginBottom: 6 }}>Par catégorie, pour le groupe</h2>
          {data.planned.filter((p) => p.planned > 0 || p.spent > 0).map((p) => {
            const ratio = p.planned ? Math.min(1, p.spent / p.planned) : 1
            const bad = p.planned > 0 && p.spent > p.planned
            return (
              <div key={p.k} style={{ padding: '11px 0', borderTop: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <span>{p.label}</span>
                  <strong style={{ color: bad ? '#A8231A' : undefined }}>{fmt(p.spent)} {p.planned > 0 && <span style={{ fontWeight: 500, color: 'var(--muted)' }}>/ {fmt(p.planned)}</span>}</strong>
                </div>
                <div className="bar" style={{ marginTop: 8 }}><i style={{ width: `${Math.round(ratio * 100)}%`, background: bad ? 'var(--ink)' : undefined }} /></div>
              </div>
            )
          })}
          <p className="note" style={{ margin: '12px 0 0' }}>Prévu = niveau {lv.label}, {plural(days, 'jour')}, {plural(n, 'voyageur')}. Classez chaque dépense dans Partage des frais.</p>
        </div>
      </div>
      <div className="panel dark lift" aria-live="polite">
        <p style={{ margin: 0, color: 'rgba(255,255,255,.7)' }}>{data.left ? `Reste à dépenser, par jour et par personne, sur ${plural(data.left, 'jour')}` : 'Bilan du voyage'}</p>
        <div className="big" style={{ fontSize: 'clamp(64px,8vw,96px)', color: data.remain < 0 ? '#fff' : 'var(--or)', margin: '10px 0 4px' }}>{data.left ? fmt(Math.max(0, data.perDayLeft)) : fmt(data.spent)}</div>
        <p style={{ margin: '0 0 14px', fontWeight: 700 }}>{data.remain >= 0 ? `${fmt(data.remain)} restants sur ${fmt(data.plannedTotal)}` : `${fmt(-data.remain)} de dépassement`}</p>
        <div className="bar"><i style={{ width: `${Math.min(100, pct)}%` }} /></div>
        <div className="row" style={{ marginTop: 10 }}><span>Dépensé</span><span className="num">{fmt(data.spent)} ({pct} %)</span></div>
        <div className="row"><span>Prévu pour le groupe</span><span className="num">{fmt(data.plannedTotal)}</span></div>
        {d && <div className="row"><span>Dates</span><span className="num">{rangeLabel(d.from, d.to)}</span></div>}
      </div>
    </div>
  )
}

/* =========================================================
   Export (Plus): spreadsheet + printable summary
   ========================================================= */

export function exportCsv(trip: Trip) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const cat = (k?: string) => EXPENSE_CATS.find((c) => c.k === (k ?? 'autre'))!.label
  const lines = [
    ['Date', 'Dépense', 'Catégorie', 'Payé par', 'Montant (EUR)', 'Montant payé', 'Devise'].map(esc).join(';'),
    ...trip.expenses.map((e) => [e.day ?? '', e.label, cat(e.cat), personName(trip, e.by), e.amount.toFixed(2).replace('.', ','), e.orig != null ? String(e.orig).replace('.', ',') : '', e.cur ?? 'EUR'].map(esc).join(';')),
    '',
    ['Qui rembourse qui', '', '', '', 'Montant (EUR)'].map(esc).join(';'),
    ...settle(trip).map((t) => [`${personName(trip, t.from)} rembourse ${personName(trip, t.to)}`, '', '', '', t.amount.toFixed(2).replace('.', ',')].map(esc).join(';')),
  ]
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${(trip.name.trim() || 'voyage').replace(/[^\p{L}\p{N}]+/gu, '-')}-depenses.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function exportPdf(trip: Trip) {
  const { total, share, rows } = balances(trip)
  const w = window.open('', '_blank')
  if (!w) return
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))
  const tr = settle(trip)
  w.document.write(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>${esc(trip.name)} · bilan</title>
<style>body{font:14px/1.5 Inter,system-ui,sans-serif;color:#111;margin:40px}h1{font:900 40px "Inter Tight",sans-serif;letter-spacing:-.04em;margin:0}h2{margin:28px 0 8px}table{width:100%;border-collapse:collapse}td,th{padding:6px 4px;border-bottom:1px solid #ddd;text-align:left}td.r,th.r{text-align:right}.or{color:#F03C24}</style>
<h1>${esc(trip.name.trim() || 'Notre voyage')}.</h1><p>Bilan des dépenses · ${new Date().toLocaleDateString('fr-FR')}</p>
<h2>Dépenses</h2><table><tr><th>Payé par</th><th>Dépense</th><th class="r">Montant</th></tr>
${trip.expenses.map((e) => `<tr><td>${esc(personName(trip, e.by))}</td><td>${esc(e.label)}</td><td class="r">${fmt(e.amount)}</td></tr>`).join('')}
<tr><th colspan="2">Total, soit ${fmt(share)} par personne</th><th class="r">${fmt(total)}</th></tr></table>
<h2>Pour être quittes</h2><table>${tr.map((t) => `<tr><td>${esc(personName(trip, t.from))} rembourse ${esc(personName(trip, t.to))}</td><td class="r or"><b>${fmt(t.amount)}</b></td></tr>`).join('') || '<tr><td>Tout le monde est quitte.</td></tr>'}</table>
<h2>Qui a payé combien</h2><table>${rows.map((r) => `<tr><td>${esc(personName(trip, r.id))}</td><td class="r">${fmt(r.paid)}</td></tr>`).join('')}</table>
<script>setTimeout(()=>print(),300)</script></html>`)
  w.document.close()
}

