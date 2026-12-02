import { useEffect, useMemo, useState } from 'react'
import { type Trip, type Update, LEVELS, fmt, tripDates, tripDays, parseISO, toISO, personName } from './state'
import { getMySavings, saveMySavings, groupSavings, fr, type MySavings, type SavingState } from './cloud'
import { PlusGate, useCloud, usePlusOn } from './plus'
import { Av, plural } from './ui'

const DAY = 86_400_000
const num = (s: string) => Number(String(s).replace(/\s/g, '').replace(',', '.'))

/** Savings must be ready one week before departure. */
export function savingsDeadline(t: Trip) {
  const d = tripDates(t)
  if (!d) return null
  return toISO(new Date(parseISO(d.from).getTime() - 7 * DAY))
}

/** Per-person target: the budget for the trip + transport bought beforehand. */
export function savingsTarget(t: Trip) {
  const budget = LEVELS[t.budget.level].perDay * tripDays(t)
  return Math.round((budget + (t.savings?.extra ?? 0)) * 100) / 100
}

/** How many paydays are left before the deadline (at least 1), counting this month's if it is still ahead. */
export function paydaysLeft(deadline: string, payday: number, now = new Date()) {
  const end = parseISO(deadline)
  let n = 0
  let d = new Date(now.getFullYear(), now.getMonth(), payday)
  if (d < new Date(now.getFullYear(), now.getMonth(), now.getDate())) d = new Date(now.getFullYear(), now.getMonth() + 1, payday)
  while (d <= end && n < 240) { n++; d = new Date(d.getFullYear(), d.getMonth() + 1, payday) }
  return Math.max(1, n)
}

const STATE: Record<SavingState, [string, string, string]> = {
  ready: ['Prêt', '#E7F3EA', '#1D5B33'],
  ontrack: ['Dans les temps', '#E7F3EA', '#1D5B33'],
  behind: ['Un peu en retard', '#FFE0D9', '#9A1F14'],
  none: ['Pas encore commencé', 'rgba(255,255,255,.12)', 'rgba(255,255,255,.8)'],
}

export function Epargne({ trip, update }: { trip: Trip; update: Update }) {
  const cloud = useCloud()
  const plusOn = usePlusOn()
  const tripId = cloud.source.kind === 'cloud' ? cloud.source.id : null
  const deadline = savingsDeadline(trip)
  const target = savingsTarget(trip)
  const budgetPart = LEVELS[trip.budget.level].perDay * tripDays(trip)

  const [mine, setMine] = useState<MySavings | null | undefined>(undefined)
  const [group, setGroup] = useState<Record<string, SavingState>>({})
  const [saved, setSaved] = useState('')
  const [payday, setPayday] = useState(5)
  const [extra, setExtra] = useState(trip.savings?.extra ? String(trip.savings.extra).replace('.', ',') : '')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!tripId || !plusOn) return
    let live = true
    Promise.all([getMySavings(tripId), groupSavings(tripId)]).then(([m, g]) => {
      if (!live) return
      setMine(m); setGroup(g)
      if (m) { setSaved(String(m.saved).replace('.', ',')); setPayday(m.payday) }
      // The group changed the budget, the transport or the dates: keep my stored target in step,
      // so the "on track" status the others see stays right.
      if (m && deadline && (Math.abs(m.target - target) > 0.009 || m.deadline !== deadline)) {
        saveMySavings(tripId, { target, saved: m.saved, payday: m.payday, deadline }, true)
          .then(() => groupSavings(tripId)).then((g2) => { if (live) setGroup(g2) }).catch(() => {})
      }
    }).catch((e) => setErr(fr(e)))
    return () => { live = false }
  }, [tripId, plusOn, tick, target, deadline])

  const savedNum = Math.max(0, num(saved) || 0)
  const plan = useMemo(() => {
    if (!deadline) return null
    const left = Math.max(0, target - savedNum)
    const n = paydaysLeft(deadline, payday)
    return { left, n, monthly: Math.ceil(left / n), pct: target ? Math.min(100, Math.round((savedNum / target) * 100)) : 0 }
  }, [deadline, target, savedNum, payday])

  if (!plusOn) {
    return (
      <PlusGate what="Épargnez ensemble, sans parler d’argent.">
        <p style={{ margin: 0, color: 'rgba(255,255,255,.8)' }}>Wayfarer calcule ce que chacun doit mettre de côté chaque mois pour être prêt une semaine avant le départ, et le rappelle le jour de la paie. Le groupe voit seulement qui est dans les temps, jamais les montants.</p>
      </PlusGate>
    )
  }
  if (!tripId) {
    return (
      <div className="panel col" style={{ alignItems: 'flex-start' }}>
        <h2 style={{ fontSize: 24 }}>Partagez d’abord le voyage</h2>
        <p style={{ margin: 0 }}>Le plan d’épargne se suit à plusieurs : mettez ce voyage en ligne avec le groupe, puis chacun crée son plan.</p>
        <a className="btn b-dark" href="#groupe">Partager le voyage</a>
      </div>
    )
  }
  if (!deadline || !plan) {
    return (
      <div className="panel col" style={{ alignItems: 'flex-start' }}>
        <h2 style={{ fontSize: 24 }}>Choisissez d’abord les dates</h2>
        <p style={{ margin: 0 }}>Sans date de départ, impossible de calculer combien mettre de côté chaque mois.</p>
        <a className="btn b-dark" href="#dates">Choisir les dates</a>
      </div>
    )
  }

  const save = async () => {
    setErr(''); setMsg('')
    const ex = Math.max(0, Math.round((num(extra) || 0) * 100) / 100)
    if (ex !== (trip.savings?.extra ?? 0)) update((t) => ({ ...t, savings: { ...(t.savings ?? {}), extra: ex } }), `a indiqué ${fmt(ex)} de transport par personne`)
    const tgt = Math.round((budgetPart + ex) * 100) / 100
    try {
      await saveMySavings(tripId, { target: tgt, saved: savedNum, payday, deadline }, !!mine)
      setMsg('Plan enregistré. Seul vous voyez ces montants.')
      setTick((x) => x + 1)
    } catch (e) { setErr(fr(e)) }
  }
  const deadlineLabel = new Date(deadline).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <div className="two">
      <div className="col">
        <div className="panel col">
          <h2 style={{ fontSize: 22 }}>Mon objectif</h2>
          <p className="note" style={{ margin: 0 }}>Vos montants ne sont visibles que par vous. Le groupe voit seulement si vous êtes dans les temps.</p>
          <div className="row"><span>Budget sur place ({LEVELS[trip.budget.level].label}, {plural(tripDays(trip), 'jour')})</span><span className="num">{fmt(budgetPart)}</span></div>
          <div>
            <label className="lab" htmlFor="sv-extra">Transport aller-retour, par personne (commun au groupe)</label>
            <input id="sv-extra" className="in" inputMode="decimal" placeholder="Ex. : 180" value={extra} onChange={(e) => setExtra(e.target.value)} />
          </div>
          <div className="row" style={{ fontWeight: 700 }}><span>Objectif par personne</span><span className="num">{fmt(budgetPart + Math.max(0, num(extra) || 0))}</span></div>
          <div className="f2">
            <div><label className="lab" htmlFor="sv-saved">Déjà mis de côté (€)</label><input id="sv-saved" className="in" inputMode="decimal" placeholder="0" value={saved} onChange={(e) => setSaved(e.target.value)} /></div>
            <div>
              <label className="lab" htmlFor="sv-pay">Jour de paie</label>
              <select id="sv-pay" className="in" value={payday} onChange={(e) => setPayday(Number(e.target.value))}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>le {d}{d === 1 ? 'er' : ''} du mois</option>)}
              </select>
            </div>
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          {msg && <p className="note" style={{ margin: 0, color: '#1D5B33', fontWeight: 600 }}>{msg}</p>}
          <button className="btn b-dark" style={{ alignSelf: 'flex-start' }} onClick={save}>{mine ? 'Mettre à jour mon plan' : 'Créer mon plan'}</button>
        </div>
        <div className="panel dark lift">
          <h2 style={{ fontSize: 22, marginBottom: 6 }}>Le groupe</h2>
          <p style={{ margin: '0 0 6px', fontSize: 14, color: 'rgba(255,255,255,.7)' }}>Sans montants : juste où en est chacun.</p>
          {trip.people.map((p) => {
            const st = STATE[group[p.id] ?? 'none']
            return (
              <div key={p.id} className="row">
                <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><Av trip={trip} id={p.id} />{personName(trip, p.id)}{p.id === trip.me ? ' (vous)' : ''}</span>
                <span className="pill" style={{ background: st[1], color: st[2] }}>{st[0]}</span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="panel dark lift" aria-live="polite">
        <p style={{ margin: 0, color: 'rgba(255,255,255,.7)' }}>{plan.left > 0 ? `À mettre de côté le ${payday}${payday === 1 ? 'er' : ''} de chaque mois, ${plural(plan.n, 'fois')}` : 'Objectif atteint'}</p>
        <div className="big" style={{ fontSize: 'clamp(64px,8vw,96px)', color: 'var(--or)', margin: '10px 0 4px' }}>{plan.left > 0 ? fmt(plan.monthly) : 'Prêt !'}</div>
        <p style={{ margin: '0 0 14px', fontWeight: 700 }}>{plan.left > 0 ? 'par mois' : 'Vous avez tout mis de côté.'}</p>
        <div className="bar"><i style={{ width: `${plan.pct}%` }} /></div>
        <div className="row" style={{ marginTop: 10 }}><span>Déjà de côté</span><span className="num">{fmt(savedNum)} ({plan.pct} %)</span></div>
        <div className="row"><span>Reste à épargner</span><span className="num">{fmt(plan.left)}</span></div>
        <div className="row"><span>Prêt pour le</span><span className="num">{deadlineLabel}</span></div>
        <p style={{ margin: '16px 0 0', fontSize: 14, color: 'rgba(255,255,255,.7)' }}>Avec les relances activées, Wayfarer vous le rappelle par e-mail le jour de la paie.</p>
      </div>
    </div>
  )
}
