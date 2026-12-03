import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { liveRates, receiptUrl, uploadReceipt } from './cloud'
import { SharePanel, exportCsv, exportPdf, useCloud, usePlusOn } from './plus'
import { PayInfoForm, Repayments } from './pay'
import { AvailabilityCalendar, BestPeriods, DateSettings } from './calendar'
import { nudge } from './cloud'
import {
  type Trip, type Update, type Avail, type Level, type DateOption, type StatusKey, type Expense, type ExpenseCat, EXPENSE_CATS,
  LEVELS, FORMALITES, DIPLOMATIE_URL,
  uid, toISO, tripName, rangeLabel, parseISO, hhmm, ago, personName, fmt, countdown, nights,
  dateScore, bestDate, tripDates, tripDays, groupCap, bagDone, bagsProgress,
  balances, settle, status, nextStep, personTodo, todoFor, TASKS,
} from './state'
import { Arrow, Av, Check, confirmBox, Heart, PathIcon, Ring, StepIcon, VoteBox, VoteRow, X, GROUPS, TOOLS, names, plural, tool, type ToolKey } from './ui'

type P = { trip: Trip; update: Update }

const ST: Record<Avail, [string, string]> = { dispo: ['Dispo', 'yes'], peut: ['Peut-être', 'maybe'], non: ['Pas dispo', 'no'] }
const num = (s: string) => Number(String(s).replace(/\s/g, '').replace(',', '.'))
const onEnter = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); fn() } }

/* =========================================================
   Tableau de bord — the trip as one road
   ========================================================= */

export function Dashboard({ trip }: P) {
  const plusOn = usePlusOn()
  const nx = nextStep(trip)
  const doneN = TASKS.filter((k) => status(trip, k)[1]).length
  const shown = tripDates(trip)
  const lv = LEVELS[trip.budget.level]
  const days = tripDays(trip)
  const b = bagsProgress(trip)
  const bal = balances(trip)
  const tr = settle(trip)
  const nt = nights(trip)
  const fx = trip.fx
  const fxCur = plusOn ? fx.cur ?? 'USD' : 'USD'
  const from = fx.reverse ? fxCur : 'EUR', to = fx.reverse ? 'EUR' : fxCur
  const conv = (a: number) => (fx.reverse ? (fx.rate ? a / fx.rate : 0) : a * fx.rate)

  const body: Record<string, ReactNode> = {
    dates: (
      <>
        <span className="big" style={{ fontSize: 36 }}>{shown ? rangeLabel(shown.from, shown.to) : '—'}</span>
        <span>{trip.dates.chosen ? 'dates retenues' : 'la période la plus pratique, à confirmer'}</span>
        <VoteRow trip={trip} yes={(id) => shown?.votes[id] === 'dispo'} />
      </>
    ),
    budget: (
      <>
        <span className="big" style={{ fontSize: 40 }}>{fmt(lv.perDay * days)}</span>
        <span>par personne, niveau {lv.label}</span>
        <VoteRow trip={trip} yes={(id) => trip.budget.agree.includes(id)} />
      </>
    ),
    itineraire: (
      <>
        <span className="big" style={{ fontSize: 40 }}>{plural(trip.itin.steps.length, 'étape')}</span>
        <span>{trip.itin.steps.slice(0, 3).map((s, i) => `J${i + 1} ${s.title}`).join(', ')}{trip.itin.steps.length > 3 ? '…' : ''}</span>
        <VoteRow trip={trip} yes={(id) => trip.itin.agree.includes(id)} />
      </>
    ),
    bagages: (
      <>
        <span className="big" style={{ fontSize: 40 }}>{b.done}/{b.total}</span>
        <span>affaires prêtes</span>
        <span className="bar" style={{ marginTop: 4 }}><i style={{ width: `${b.total ? Math.round((b.done / b.total) * 100) : 0}%` }} /></span>
        <VoteRow trip={trip} yes={(id) => !trip.bags.some((x) => x.who === id && !x.done.includes(id))} />
      </>
    ),
    formalites: (
      <>
        <span className="big" style={{ fontSize: 40 }}>{trip.formalites.filter(Boolean).length}/4</span>
        <span>points vérifiés : passeport, visa, santé, douane</span>
      </>
    ),
    decalage: (
      <>
        <span className="big" style={{ fontSize: 40 }}>{nt.length ? nt[0].bed : 'Aucun'}</span>
        <span>{nt.length ? 'coucher 3 nuits avant le départ' : 'même fuseau horaire'}</span>
      </>
    ),
    frais: (
      <>
        <span className="big" style={{ fontSize: 40 }}>{fmt(bal.total)}</span>
        <span>dépensés, {tr.length ? `${plural(tr.length, 'virement')} pour être quittes` : 'tout le monde est quitte'}</span>
      </>
    ),
    epargne: (
      <>
        <span className="big" style={{ fontSize: 40 }}>{plusOn ? 'Épargne' : 'Plus'}</span>
        <span>{plusOn ? 'ce que chacun met de côté chaque mois pour être prêt' : 'un plan d’épargne mensuel pour chacun, avec Wayfarer Plus'}</span>
      </>
    ),
    suivi: (
      <>
        <span className="big" style={{ fontSize: 40 }}>{plusOn ? `${Math.round((bal.total / Math.max(1, lv.perDay * days * trip.people.length)) * 100)} %` : 'Plus'}</span>
        <span>{plusOn ? `du budget du groupe dépensé (${fmt(bal.total)} sur ${fmt(lv.perDay * days * trip.people.length)})` : 'dépenses réelles face au budget prévu, avec Wayfarer Plus'}</span>
      </>
    ),
    devises: (
      <>
        <span className="big" style={{ fontSize: 40 }}>{fmt(conv(100), to, 0)}</span>
        <span>pour {fmt(100, from)}, à votre taux</span>
      </>
    ),
  }

  let side = 0, n = 0
  const stop = (k: ToolKey) => {
    const sk = k as StatusKey
    const s = status(trip, sk), task = TASKS.includes(sk), now = sk === nx
    const cls = now ? 'now' : task && s[1] ? 'ok' : ''
    if (task) n++
    const rt = side++ % 2 ? 'rt' : ''
    const pillStyle = now ? { background: 'var(--or)', color: 'var(--ink)' } : s[1] && task ? { background: 'var(--ink)', color: '#fff' } : { border: '2px solid currentColor' }
    return (
      <li key={k} className={`stop2 ${rt} ${cls}`}>
        <a className="jcard" href={`#${k}`}>
          <span className="tt"><span>{tool(k).label}</span><span className="pill" style={pillStyle}>{now ? 'Vous êtes ici' : task ? s[0] : 'Sur place'}</span></span>
          {body[k]}
          <span className="open">{now ? 'Continuer' : 'Ouvrir'} <Arrow /></span>
        </a>
        <span className="node" aria-hidden="true">{task ? <StepIcon n={n} ok={s[1] && !now} /> : <PathIcon d={tool(k).icon} size={18} sw={2.2} />}</span>
      </li>
    )
  }

  return (
    <>
      <div className="jhead">
        <div>
          <p style={{ margin: 0, fontWeight: 700 }}>{doneN} tâche{doneN > 1 ? 's' : ''} sur {TASKS.length} terminée{doneN > 1 ? 's' : ''}</p>
          <div className="bar" style={{ width: 'min(360px,70vw)', marginTop: 8 }}><i style={{ width: `${Math.round((doneN / TASKS.length) * 100)}%` }} /></div>
        </div>
        <a className="btn b-dark" href={`#${nx}`}>Continuer : {tool(nx as ToolKey).label} <Arrow /></a>
      </div>

      <MyTodos trip={trip} />
      <div className="crew">
        <section className="panel" aria-labelledby="crew-h">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 id="crew-h" style={{ fontSize: 24 }}>Le groupe</h2>
            <a className="btn b-line" href="#groupe" style={{ minHeight: 40 }}>Inviter un ami</a>
          </div>
          <ul className="members">
            {trip.people.map((p) => {
              const todo = personTodo(trip, p.id)
              const owes = tr.filter((t) => t.from === p.id).reduce((s, t) => s + t.amount, 0)
              const gets = tr.filter((t) => t.to === p.id).reduce((s, t) => s + t.amount, 0)
              return (
                <li key={p.id}>
                  <Av trip={trip} id={p.id} />
                  <span><strong>{p.name}{p.id === trip.me ? ' (vous)' : ''}</strong>
                    <small>{todo ? `${plural(todo, 'chose')} à faire` : 'À jour'}{owes ? `, doit ${fmt(owes)}` : gets ? `, reçoit ${fmt(gets)}` : ''}</small>
                  </span>
                  {p.id !== trip.me && todoFor(trip, p.id).length > 0 && <NudgeButton personId={p.id} />}
                </li>
              )
            })}
          </ul>
        </section>
        <section className="panel dark" aria-labelledby="feed-h">
          <h2 id="feed-h" style={{ fontSize: 24, marginBottom: 6 }}>Dans le groupe</h2>
          <ul className="feed" aria-live="polite">
            {trip.feed.slice(0, 5).map((x) => (
              <li key={x.id}>
                <Av trip={trip} id={x.who} />
                <span><strong>{personName(trip, x.who)}{x.who === trip.me ? ' (vous)' : ''}</strong> {x.text}<small>{ago(x.at)}</small></span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="journey">
        <div className="road" aria-hidden="true" />
        <ol className="stops" aria-label="Les étapes du voyage, dans l’ordre">
          <li className="flag"><span>Départ</span><strong>{tripName(trip)}</strong><small>{plural(trip.people.length, 'voyageur')}, {plural(days, 'jour')}</small></li>
          {GROUPS.map((g, i) => [
            <li key={g[0]} className="phase"><span className="pn">{i + 1}</span><span><strong>{g[1]}</strong><small>{g[2]}</small></span></li>,
            ...TOOLS.filter((t) => t.group === g[0]).map((t) => stop(t.k)),
          ])}
          <li className="flag end"><span>Arrivée</span><strong>Bon voyage !</strong><small>{countdown(trip)}</small></li>
        </ol>
      </div>
    </>
  )
}

/** The signed-in traveller's own to-do list, with direct links. */
function MyTodos({ trip }: { trip: Trip }) {
  const items = todoFor(trip, trip.me)
  if (!items.length) return null
  return (
    <section className="panel" aria-labelledby="todo-h" style={{ marginBottom: 16, borderColor: 'var(--or)', boxShadow: '6px 6px 0 var(--or)' }}>
      <h2 id="todo-h" style={{ fontSize: 22, marginBottom: 6 }}>À faire pour vous, {personName(trip, trip.me)}</h2>
      <div className="todo">
        {items.map((x, i) => <a key={i} href={x.href}><span>{x.text}</span><Arrow /></a>)}
      </div>
    </section>
  )
}

function NudgeButton({ personId }: { personId: string }) {
  const cloud = useCloud()
  const on = usePlusOn()
  const [label, setLabel] = useState('')
  if (!on || cloud.source.kind !== 'cloud') return null
  const id = cloud.source.id
  return (
    <button className="btn b-line" style={{ minHeight: 34, padding: '0 12px', fontSize: 13, marginLeft: 'auto' }} disabled={!!label}
      onClick={async () => { setLabel('Envoi…'); try { setLabel(await nudge(id, personId)) } catch (e) { setLabel(e instanceof Error ? e.message : 'Échec') } }}>
      {label || 'Relancer'}
    </button>
  )
}

/* =========================================================
   Le groupe
   ========================================================= */

export function Groupe({ trip, update }: P) {
  const [name, setName] = useState('')
  const d = tripDates(trip)
  const add = () => {
    const n = name.trim()
    if (!n || trip.people.some((p) => p.name.toLowerCase() === n.toLowerCase())) return
    update((t) => ({ ...t, people: [...t.people, { id: uid(), name: n }] }), `a invité ${n}`)
    setName('')
  }
  const remove = async (id: string) => {
    if (trip.people.length <= 1) return
    const n = personName(trip, id)
    if (!(await confirmBox(`Retirer ${n} du voyage ? Ses dépenses seront aussi supprimées.`, 'Retirer'))) return
    update((t) => {
      const people = t.people.filter((p) => p.id !== id)
      return {
        ...t, people,
        me: t.me === id ? people[0].id : t.me,
        expenses: t.expenses.filter((x) => x.by !== id),
        budget: { ...t.budget, agree: t.budget.agree.filter((x) => x !== id) },
        itin: { ...t.itin, agree: t.itin.agree.filter((x) => x !== id) },
        bags: t.bags.map((b) => ({ ...b, who: b.who === id ? 'all' : b.who, done: b.done.filter((x) => x !== id) })),
      }
    }, `a retiré ${n} du groupe`)
  }
  const lv = LEVELS[trip.budget.level]
  const days = tripDays(trip)

  return (
    <div className="two">
      <div className="panel col">
        <div>
          <label className="lab" htmlFor="f-name">Nom du voyage</label>
          <input id="f-name" className="in" value={trip.name} maxLength={40} placeholder="Notre voyage" onChange={(e) => update((t) => ({ ...t, name: e.target.value }))} />
        </div>
        <div>
          <span className="lab">Dates</span>
          <p style={{ margin: 0 }}>
            {trip.dates.chosen && d ? `Du ${rangeLabel(d.from, d.to)}, retenues par le groupe.` : 'Pas encore choisies.'}{' '}
            <a href="#dates" style={{ fontWeight: 700 }}>{trip.dates.chosen ? 'Changer' : 'Trouver une date'}</a>
          </p>
        </div>
        <div>
          <span className="lab">Voyageurs</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {trip.people.map((p) => (
              <span key={p.id} className="chip">
                <Av trip={trip} id={p.id} />{p.name}
                {trip.people.length > 1 && <button onClick={() => remove(p.id)} aria-label={`Retirer ${p.name}`}><X /></button>}
              </span>
            ))}
          </div>
          <div className="inline">
            <div style={{ flex: 1 }}>
              <label className="sr" htmlFor="f-new">Prénom à ajouter</label>
              <input id="f-new" className="in" placeholder="Prénom" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={onEnter(add)} />
            </div>
            <button className="btn b-dark" onClick={add}>Ajouter</button>
          </div>
        </div>
      </div>
      <div className="panel dark lift col" aria-live="polite">
        <h2 style={{ fontSize: 26 }}>Le voyage en bref</h2>
        <div>
          <div className="row"><span>Durée</span><span className="num">{plural(days, 'jour')}</span></div>
          <div className="row"><span>Voyageurs</span><span className="num">{trip.people.length}</span></div>
          <div className="row"><span>Départ</span><span className="num">{countdown(trip)}</span></div>
          <div className="row"><span>Budget prévu</span><span className="num">{fmt(lv.perDay * days)} / pers.</span></div>
        </div>
        <a className="btn b-or" href="#dates" style={{ alignSelf: 'flex-start' }}>{trip.dates.chosen ? 'Voir les dates' : 'Commencer par les dates'}</a>
      </div>
      <SharePanel trip={trip} update={update} />
    </div>
  )
}

/* =========================================================
   Dates
   ========================================================= */

export function Dates({ trip, update }: P) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [err, setErr] = useState('')
  const opts = useMemo(() => trip.dates.options.slice().sort((a, b) => (a.from < b.from ? -1 : 1)), [trip.dates.options])
  const best = bestDate(trip)
  const n = trip.people.length
  const chosen = trip.dates.options.find((o) => o.id === trip.dates.chosen)

  const frise = useMemo(() => {
    if (!opts.length) return null
    const all = opts.flatMap((o) => [parseISO(o.from), parseISO(o.to)])
    const start = new Date(Math.min(...all.map((d) => d.getTime()))); start.setDate(1)
    const end = new Date(Math.max(...all.map((d) => d.getTime()))); end.setMonth(end.getMonth() + 1, 0)
    const span = (end.getTime() - start.getTime()) / 864e5 + 1
    const pos = (iso: string) => ((parseISO(iso).getTime() - start.getTime()) / 864e5 / span) * 100
    const months: string[] = []
    for (const m = new Date(start); m <= end; m.setMonth(m.getMonth() + 1)) months.push(m.toLocaleDateString('fr-FR', { month: 'long' }))
    return { span, pos, months }
  }, [opts])

  const vote = (o: DateOption, v: Avail) =>
    update((t) => ({ ...t, dates: { ...t.dates, options: t.dates.options.map((x) => (x.id === o.id ? { ...x, votes: { ...x.votes, [t.me]: v } } : x)) } }),
      `${v === 'dispo' ? 'est disponible' : v === 'peut' ? 'est peut-être disponible' : 'n’est pas disponible'} du ${rangeLabel(o.from, o.to)}`)
  const choose = (o: DateOption) =>
    update((t) => ({ ...t, dates: { ...t.dates, chosen: o.id } }), `a retenu les dates du ${rangeLabel(o.from, o.to)}`)
  const remove = (o: DateOption) =>
    update((t) => ({ ...t, dates: { chosen: t.dates.chosen === o.id ? null : t.dates.chosen, options: t.dates.options.filter((x) => x.id !== o.id) } }))
  const propose = (e?: FormEvent) => {
    e?.preventDefault()
    if (!from || !to || to < from) return setErr('Choisissez une date de début et une date de fin après le début.')
    setErr('')
    update((t) => ({ ...t, dates: { ...t.dates, options: [...t.dates.options, { id: uid(), from, to, by: t.me, votes: { [t.me]: 'dispo' } }] } }), `propose de partir du ${rangeLabel(from, to)}`)
    setFrom(''); setTo('')
  }
  const missing = trip.people.filter((p) => !opts.every((o) => o.votes[p.id]))
  const shownBest = chosen ?? best

  const cal = !!trip.dates.window
  return (
    <div className="col" style={{ gap: 24 }}>
      <DateSettings trip={trip} update={update} />
      {cal && (
        <div className="two">
          <AvailabilityCalendar trip={trip} update={update} />
          <BestPeriods trip={trip} update={update} />
        </div>
      )}
      {cal && <h2 style={{ fontSize: 'clamp(26px,3vw,36px)', marginTop: 12 }}>Périodes proposées au vote</h2>}
    <div className="two">
      <div className="col">
        {!cal && frise && (
          <div className="panel">
            <h2 style={{ fontSize: 22, marginBottom: 4 }}>La frise des disponibilités</h2>
            <p className="note" style={{ margin: '0 0 14px' }}>Plus la barre est foncée, plus il y a d’amis disponibles.</p>
            <div className="tl" role="img" aria-label={`Frise de ${opts.length} périodes proposées`}>
              <div className="tlm" style={{ gridTemplateColumns: `repeat(${frise.months.length},minmax(0,1fr))` }}>{frise.months.map((m, i) => <span key={i}>{m}</span>)}</div>
              {opts.map((o) => {
                const y = trip.people.filter((p) => o.votes[p.id] === 'dispo').length
                return (
                  <div key={o.id} className="tlr">
                    <span className={`tlb ${o.id === trip.dates.chosen ? 'ch' : ''}`}
                      style={{ left: `${frise.pos(o.from).toFixed(2)}%`, width: `${Math.max(7, frise.pos(o.to) - frise.pos(o.from) + 100 / frise.span).toFixed(2)}%`, background: `color-mix(in srgb,var(--or) ${25 + (75 * y) / n}%,#fff)` }} />
                    <span className="tll" style={{ left: `${Math.min(frise.pos(o.from), 55).toFixed(2)}%` }}>{rangeLabel(o.from, o.to)}, {y}/{n}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
        {opts.map((o) => {
          const sc = dateScore(o, trip), mine = o.votes[trip.me]
          return (
            <div key={o.id} className={`panel opt ${o.id === best?.id ? 'best' : ''} ${o.id === trip.dates.chosen ? 'chosen' : ''}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <strong className="big" style={{ fontSize: 30 }}>{rangeLabel(o.from, o.to)}</strong>
                  <span className="by" style={{ marginTop: 4 }}><Av trip={trip} id={o.by} />Proposé par {o.by === trip.me ? 'vous' : personName(trip, o.by)}</span>
                </div>
                <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {o.id === trip.dates.chosen ? <span className="pill" style={{ background: 'var(--ink)', color: '#fff' }}>Retenue</span> : o.id === best?.id ? <span className="pill" style={{ background: 'var(--or)' }}>La plus pratique</span> : null}
                  <span className="pill" style={{ border: '2px solid var(--ink)' }}>{sc.dispo} dispo{sc.peut ? `, ${sc.peut} peut-être` : ''}</span>
                  {o.by === trip.me && <button className="ib sm" onClick={() => remove(o)} aria-label={`Supprimer la période du ${rangeLabel(o.from, o.to)}`}><X /></button>}
                </span>
              </div>
              <div className="avl">
                {trip.people.map((p) => {
                  const v = o.votes[p.id]
                  return <span key={p.id} className={`ap ${v ? ST[v][1] : ''}`}><Av trip={trip} id={p.id} /><span>{p.name}{p.id === trip.me ? ' (vous)' : ''}</span><small>{v ? ST[v][0] : 'Sans réponse'}</small></span>
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                <div className="seg" role="group" aria-label={`Votre disponibilité du ${rangeLabel(o.from, o.to)}`}>
                  {(['dispo', 'peut', 'non'] as Avail[]).map((v) => <button key={v} aria-pressed={mine === v} onClick={() => vote(o, v)}>{ST[v][0]}</button>)}
                </div>
                {o.id !== trip.dates.chosen && <button className="btn b-dark" style={{ minHeight: 42 }} onClick={() => choose(o)}>Retenir ces dates</button>}
              </div>
            </div>
          )
        })}
      </div>
      <div className="col">
        {!cal && shownBest && (
          <div className="panel dark lift" aria-live="polite">
            <p style={{ margin: 0, color: 'var(--or)', fontWeight: 700 }}>{chosen ? 'Dates retenues' : 'La plus pratique pour le groupe'}</p>
            <div className="big" style={{ fontSize: 'clamp(40px,5vw,60px)', margin: '8px 0' }}>{rangeLabel(shownBest.from, shownBest.to)}</div>
            <p style={{ margin: 0, color: 'rgba(255,255,255,.8)' }}>{missing.length === 0 ? 'Tout le monde a répondu.' : `En attente de la réponse de ${names(missing.map((p) => p.name))}.`}</p>
            {chosen ? (
              <p style={{ margin: '10px 0 0' }}>{(() => {
                const no = trip.people.filter((p) => chosen.votes[p.id] !== 'dispo')
                return no.length ? `Il manque la confirmation de ${names(no.map((p) => p.name))}.` : 'Tout le monde est disponible : l’étape est validée.'
              })()}</p>
            ) : (
              <button className="btn b-or" style={{ marginTop: 14 }} onClick={() => choose(shownBest)}>Retenir ces dates</button>
            )}
          </div>
        )}
        <form className="panel col" onSubmit={propose}>
          <h2 style={{ fontSize: 22 }}>Proposer une autre période</h2>
          <div className="f2">
            <div><label className="lab" htmlFor="f-of">Du</label><input id="f-of" type="date" className="in" min={toISO(new Date())} value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div><label className="lab" htmlFor="f-ot">Au</label><input id="f-ot" type="date" className="in" min={from || toISO(new Date())} value={to} onChange={(e) => setTo(e.target.value)} /></div>
          </div>
          {err && <p className="err" aria-live="polite">{err}</p>}
          <button className="btn b-dark" type="submit" style={{ alignSelf: 'flex-start' }}>Proposer au groupe</button>
        </form>
      </div>
    </div>
    </div>
  )
}

/* =========================================================
   Budget
   ========================================================= */

export function Budget({ trip, update }: P) {
  const cap = groupCap(trip)
  const days = tripDays(trip)
  const lv = LEVELS[trip.budget.level]
  const [mine, setMine] = useState(trip.budget.max[trip.me] ? String(trip.budget.max[trip.me]) : '')
  const [meSeen, setMeSeen] = useState(trip.me)
  if (meSeen !== trip.me) { setMeSeen(trip.me); setMine(trip.budget.max[trip.me] ? String(trip.budget.max[trip.me]) : '') }

  const setMax = (v: string) => {
    setMine(v)
    const n = Math.round(num(v))
    update((t) => {
      const max = { ...t.budget.max }
      if (n > 0) max[t.me] = n
      else delete max[t.me]
      return { ...t, budget: { ...t.budget, max } }
    })
  }
  const setLevel = (l: Level) => {
    if (l === trip.budget.level) return
    update((t) => ({ ...t, budget: { ...t.budget, level: l, agree: [t.me] } }), `propose le niveau « ${LEVELS[l].label} » pour le budget`)
  }
  const toggle = () => {
    const on = trip.budget.agree.includes(trip.me)
    update((t) => ({ ...t, budget: { ...t.budget, agree: on ? t.budget.agree.filter((x) => x !== t.me) : [...t.budget.agree, t.me] } }),
      on ? 'a retiré son accord sur le budget' : 'est d’accord avec le budget')
  }
  const parts = ['Hébergement', 'Repas', 'Transports sur place', 'Activités']

  return (
    <div className="two">
      <div className="col">
        <div className="panel">
          <h2 style={{ fontSize: 22 }}>Ce que vous pouvez mettre</h2>
          <p className="note" style={{ margin: '4px 0 12px' }}>Votre montant reste privé. Le groupe ne voit que le plafond commun, sans savoir qui l’a fixé.</p>
          <label className="lab" htmlFor="f-max">Votre maximum par jour (€)</label>
          <input id="f-max" className="in" inputMode="decimal" value={mine} placeholder="Ex. : 90" onChange={(e) => setMax(e.target.value)} />
          <div className="ceil">
            <div><span className="note" style={{ margin: 0 }}>Plafond du groupe</span><strong className="big" style={{ display: 'block', fontSize: 44 }}>{cap ? `${fmt(cap)} / jour` : 'En attente'}</strong></div>
            <div><span className="note" style={{ margin: 0 }}>Ont répondu</span><VoteRow trip={trip} yes={(id) => trip.budget.max[id] > 0} /></div>
          </div>
        </div>
        <div className="panel">
          <h2 style={{ fontSize: 22, marginBottom: 12 }}>Niveau de dépenses, par personne et par jour</h2>
          <div className="lvl" role="group" aria-label="Niveau de dépenses">
            {(Object.keys(LEVELS) as Level[]).map((k) => {
              const ok = !cap || LEVELS[k].perDay <= cap
              return (
                <button key={k} aria-pressed={trip.budget.level === k} onClick={() => setLevel(k)}>
                  <strong>{LEVELS[k].label}</strong>
                  <span className="big" style={{ fontSize: 36 }}>{fmt(LEVELS[k].perDay)}</span>
                  <span style={{ fontSize: 13 }}>{LEVELS[k].desc}</span>
                  <span className={`fit ${ok ? 'ok' : 'ko'}`}>{ok ? 'Possible pour tout le monde' : 'Trop cher pour au moins un ami'}</span>
                </button>
              )
            })}
          </div>
        </div>
        <VoteBox trip={trip} agree={trip.budget.agree} what="le budget" onToggle={toggle} />
        <div className="panel">
          <h2 style={{ fontSize: 22, marginBottom: 6 }}>Une journée en {lv.label}</h2>
          {lv.split.map((v, i) => (
            <div key={i} style={{ padding: '11px 0', borderTop: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{parts[i]}</span><strong>{fmt(v)}</strong></div>
              <div className="bar" style={{ marginTop: 8 }}><i style={{ width: `${Math.round((v / lv.perDay) * 100)}%` }} /></div>
            </div>
          ))}
        </div>
      </div>
      <div className="panel dark lift" aria-live="polite">
        <p style={{ margin: 0, color: 'rgba(255,255,255,.7)' }}>Niveau {lv.label}, {plural(days, 'jour')}, {plural(trip.people.length, 'voyageur')}</p>
        <div className="big" style={{ fontSize: 'clamp(64px,8vw,96px)', color: 'var(--or)', margin: '10px 0 4px' }}>{fmt(lv.perDay * days)}</div>
        <p style={{ margin: '0 0 14px', fontWeight: 700 }}>par personne</p>
        <div className="row"><span>Par jour et par personne</span><span className="num">{fmt(lv.perDay)}</span></div>
        <div className="row"><span>Pour tout le groupe</span><span className="num">{fmt(lv.perDay * days * trip.people.length)}</span></div>
        <p style={{ margin: '16px 0 0', fontSize: 14, color: 'rgba(255,255,255,.7)' }}>Changer de niveau remet les accords à zéro : chacun doit revalider.</p>
      </div>
    </div>
  )
}

/* =========================================================
   Itinéraire
   ========================================================= */

const Up = () => <PathIcon d="M12 19V5M6 11l6-6 6 6" size={16} sw={2.4} />
const Down = () => <PathIcon d="M12 5v14M6 13l6 6 6-6" size={16} sw={2.4} />

export function Itineraire({ trip, update }: P) {
  const [label, setLabel] = useState('')
  const steps = trip.itin.steps

  const add = () => {
    const v = label.trim()
    if (!v) return
    update((t) => ({ ...t, itin: { agree: [t.me], steps: [...t.itin.steps, { id: uid(), title: v, note: 'Proposé au groupe', by: t.me, likes: [t.me] }] } }), `a proposé « ${v} » pour le jour ${steps.length + 1}`)
    setLabel('')
  }
  const like = (id: string) => {
    const s = steps.find((x) => x.id === id)!
    const on = s.likes.includes(trip.me)
    update((t) => ({ ...t, itin: { ...t.itin, steps: t.itin.steps.map((x) => (x.id === id ? { ...x, likes: on ? x.likes.filter((y) => y !== t.me) : [...x.likes, t.me] } : x)) } }), on ? undefined : `aime « ${s.title} »`)
  }
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= steps.length) return
    update((t) => {
      const s = [...t.itin.steps]
      ;[s[i], s[j]] = [s[j], s[i]]
      return { ...t, itin: { agree: [t.me], steps: s } }
    }, `a ${dir < 0 ? 'avancé' : 'reculé'} « ${steps[i].title} » au jour ${j + 1}`)
  }
  const remove = (i: number) =>
    update((t) => ({ ...t, itin: { agree: [t.me], steps: t.itin.steps.filter((_, k) => k !== i) } }), `a retiré « ${steps[i].title} » du programme`)
  const toggle = () => {
    const on = trip.itin.agree.includes(trip.me)
    update((t) => ({ ...t, itin: { ...t.itin, agree: on ? t.itin.agree.filter((x) => x !== t.me) : [...t.itin.agree, t.me] } }),
      on ? 'a retiré son accord sur l’itinéraire' : 'est d’accord avec l’itinéraire')
  }

  return (
    <div className="two">
      <div className="panel">
        <h2 style={{ fontSize: 24, marginBottom: 10 }}>{plural(steps.length, 'étape')}</h2>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, borderBottom: '2px solid var(--ink)' }}>
          {steps.map((s, i) => {
            const liked = s.likes.includes(trip.me)
            return (
              <li key={s.id} className="stop">
                <span className="dn">J{i + 1}</span>
                <span>
                  <strong style={{ display: 'block', fontSize: 17 }}>{s.title}</strong>
                  {s.note && <span style={{ color: 'var(--muted)', fontSize: 14 }}>{s.note}</span>}
                  <span className="by"><Av trip={trip} id={s.by} />Proposé par {s.by === trip.me ? 'vous' : personName(trip, s.by)}
                    <button className={`like ${liked ? 'on' : ''}`} aria-pressed={liked} onClick={() => like(s.id)}
                      aria-label={`J’aime ${s.title}, ${plural(s.likes.length, 'personne')}`} title={names(s.likes.map((id) => personName(trip, id)))}>
                      <Heart />{s.likes.length}
                    </button>
                  </span>
                </span>
                <span style={{ display: 'flex', gap: 6 }}>
                  <button className="ib" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Monter ${s.title}`}><Up /></button>
                  <button className="ib" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label={`Descendre ${s.title}`}><Down /></button>
                  <button className="ib" onClick={() => remove(i)} aria-label={`Supprimer ${s.title}`}><X /></button>
                </span>
              </li>
            )
          })}
        </ol>
        <div className="inline" style={{ marginTop: 16 }}>
          <div style={{ flex: 1 }}>
            <label className="sr" htmlFor="f-stop">Nouvelle étape</label>
            <input id="f-stop" className="in" placeholder="Nouvelle étape, ex. : visite du marché" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={onEnter(add)} />
          </div>
          <button className="btn b-dark" onClick={add}>Ajouter</button>
        </div>
        <p className="note" style={{ margin: '12px 0 0' }}>Chacun peut proposer une étape et aimer celles des autres. Modifier le programme remet les accords à zéro.</p>
      </div>
      <div className="col">
        <div className="panel dark lift">
          <h2 style={{ fontSize: 24, marginBottom: 12 }}>Le trajet</h2>
          <div style={{ position: 'relative', paddingLeft: 34 }}>
            <span aria-hidden="true" style={{ position: 'absolute', left: 13, top: 14, bottom: 14, borderLeft: '3px dashed rgba(255,255,255,.4)' }} />
            {steps.map((s, i) => (
              <div key={s.id} style={{ position: 'relative', padding: '11px 0' }}>
                <span aria-hidden="true" style={{ position: 'absolute', left: -30, top: 13, width: 22, height: 22, borderRadius: '50%', background: 'var(--or)', border: '3px solid var(--ink)' }} />
                <strong>Jour {i + 1}</strong>, {s.title}
              </div>
            ))}
          </div>
        </div>
        <VoteBox trip={trip} agree={trip.itin.agree} what="l’itinéraire" onToggle={toggle} />
      </div>
    </div>
  )
}

/* =========================================================
   Bagages
   ========================================================= */

const CATS = ['Documents', 'Vêtements', 'Électronique', 'En commun']

export function Bagages({ trip, update }: P) {
  const [f, setF] = useState('tous') // 'tous' | person id | 'all' (= Affaires perso, "chacun")
  const [label, setLabel] = useState('')
  const [who, setWho] = useState('all')
  const prog = bagsProgress(trip)
  // Whose box a click changes: the person filtered on, else you.
  const actor = f !== 'tous' && f !== 'all' ? f : trip.me
  const shown = trip.bags.filter((x) => f === 'tous' || x.who === f || (f !== 'all' && x.who === 'all'))
  const cats = Array.from(new Set([...CATS, ...trip.bags.map((b) => b.cat)]))

  const toggle = (id: string) => {
    const it = trip.bags.find((b) => b.id === id)!
    const target = it.who === 'all' ? actor : it.who
    const on = it.done.includes(target)
    update((t) => ({ ...t, bags: t.bags.map((b) => (b.id === id ? { ...b, done: on ? b.done.filter((x) => x !== target) : [...b.done, target] } : b)) }), on ? undefined : `a coché « ${it.name} »`)
  }
  const add = () => {
    const v = label.trim()
    if (!v) return
    update((t) => ({ ...t, bags: [...t.bags, { id: uid(), cat: 'En commun', name: v, who, done: [] }] }), `a ajouté « ${v} » aux bagages${who !== 'all' ? `, pour ${personName(trip, who)}` : ''}`)
    setLabel('')
  }
  const remove = (id: string) => update((t) => ({ ...t, bags: t.bags.filter((b) => b.id !== id) }))
  const filters: [string, string][] = [['tous', 'Tout le monde'], ...trip.people.map((p) => [p.id, p.name] as [string, string]), ['all', 'Affaires perso']]

  return (
    <div className="two">
      <div className="panel">
        <div className="seg" role="group" aria-label="Afficher les affaires de">
          {filters.map(([v, l]) => <button key={v} aria-pressed={f === v} onClick={() => setF(v)}>{l}</button>)}
        </div>
        {cats.map((c) => {
          const it = shown.filter((x) => x.cat === c)
          if (!it.length) return null
          return (
            <div key={c}>
              <h3 style={{ fontSize: 19, margin: '20px 0 4px', display: 'flex', justifyContent: 'space-between' }}>{c}<span style={{ fontSize: 14, fontWeight: 600 }}>{it.filter((x) => bagDone(x, trip)).length} sur {it.length}</span></h3>
              {it.map((x) => {
                const checked = x.done.includes(x.who === 'all' ? actor : x.who)
                const ready = x.done.length
                return (
                  <label key={x.id} className={`ck ${bagDone(x, trip) ? 'done' : ''}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggle(x.id)} />
                    <span className="t">
                      <span className="lb">{x.name}</span>
                      {x.note && <span className="why">{x.note}</span>}
                      {x.who === 'all' && <span className="cnt">{ready}/{trip.people.length} prêts</span>}
                    </span>
                    <span className="pill" style={{ background: '#F1EFEC' }}>{x.who === 'all' ? 'Chacun' : personName(trip, x.who)}</span>
                    <button className="ib sm" onClick={(e) => { e.preventDefault(); remove(x.id) }} aria-label={`Supprimer ${x.name}`}><X /></button>
                  </label>
                )
              })}
            </div>
          )
        })}
        {shown.length === 0 && <p className="note" style={{ marginTop: 16 }}>Rien pour cette personne pour l’instant.</p>}
      </div>
      <div className="col">
        <div className="panel dark lift" aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <Ring done={prog.done} total={prog.total} size={116} track="rgba(255,255,255,.14)" />
          <div><div className="big" style={{ fontSize: 52 }}>{prog.done}/{prog.total}</div><div style={{ fontWeight: 600 }}>affaires prêtes dans le groupe</div></div>
        </div>
        <div className="panel col">
          <h2 style={{ fontSize: 22 }}>Ajouter une affaire</h2>
          <div><label className="lab" htmlFor="f-item">Affaire</label><input id="f-item" className="in" placeholder="Ex. : lunettes de soleil" maxLength={50} value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={onEnter(add)} /></div>
          <div>
            <label className="lab" htmlFor="f-who">Qui l’apporte ?</label>
            <select id="f-who" className="in" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="all">Chacun</option>
              {trip.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <button className="btn b-dark" style={{ alignSelf: 'flex-start' }} onClick={add}>Ajouter à la liste</button>
        </div>
      </div>
    </div>
  )
}

/* =========================================================
   Formalités d'entrée
   ========================================================= */

export function Formalites({ trip, update }: P) {
  const n = trip.formalites.filter(Boolean).length
  const toggle = (i: number) =>
    update((t) => ({ ...t, formalites: t.formalites.map((v, j) => (j === i ? !v : v)) }), trip.formalites[i] ? undefined : `a vérifié « ${FORMALITES[i].title} »`)
  return (
    <div className="two">
      <div className="panel">
        <h2 style={{ fontSize: 22, marginBottom: 6 }}>À vérifier avant le départ</h2>
        {FORMALITES.map((e, i) => (
          <label key={e.title} className={`ck ${trip.formalites[i] ? 'done' : ''}`} style={{ padding: '15px 6px' }}>
            <input type="checkbox" checked={trip.formalites[i]} onChange={() => toggle(i)} />
            <span className="t"><strong className="lb" style={{ display: 'block' }}>{e.title}</strong><span style={{ fontSize: 14, color: 'var(--muted)' }}>{e.desc}</span></span>
          </label>
        ))}
      </div>
      <div className="panel dark lift" aria-live="polite">
        <div className="big" style={{ fontSize: 72, color: 'var(--or)' }}>{n}/4</div>
        <p style={{ margin: '4px 0 14px', fontWeight: 700 }}>points vérifiés</p>
        <a className="row" href={DIPLOMATIE_URL} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', fontWeight: 600 }}>
          Conseils aux voyageurs, France Diplomatie<PathIcon d="M7 17L17 7M9 7h8v8" size={18} sw={2.2} />
        </a>
        <p style={{ margin: '14px 0 0', fontSize: 13, color: 'rgba(255,255,255,.6)' }}>Les règles changent souvent. Wayfarer ne remplace pas les sources officielles.</p>
      </div>
    </div>
  )
}

/* =========================================================
   Décalage horaire
   ========================================================= */

export function Decalage({ trip, update }: P) {
  const { offset: off, bedtime, read } = trip.jetlag
  const east = off > 0
  const nt = nights(trip)
  const set = (p: Partial<Trip['jetlag']>) => update((t) => ({ ...t, jetlag: { ...t.jetlag, ...p } }))
  const offs = Array.from({ length: 25 }, (_, i) => i - 12)
  const beds = [21, 21.5, 22, 22.5, 23, 23.5, 24, 24.5, 25].map((h) => h * 60)
  return (
    <div className="two">
      <div className="panel col">
        <div>
          <label className="lab" htmlFor="f-off">Décalage à l’arrivée</label>
          <select id="f-off" className="in" value={off} onChange={(e) => set({ offset: Number(e.target.value) })}>
            {offs.map((o) => <option key={o} value={o}>{o === 0 ? 'Aucun décalage' : `${o > 0 ? '+' : '−'}${Math.abs(o)} h ${o > 0 ? '(vers l’est)' : '(vers l’ouest)'}`}</option>)}
          </select>
        </div>
        <div>
          <label className="lab" htmlFor="f-bed">Heure de coucher habituelle</label>
          <select id="f-bed" className="in" value={bedtime} onChange={(e) => set({ bedtime: Number(e.target.value) })}>
            {beds.map((b) => <option key={b} value={b}>{hhmm(b)}</option>)}
          </select>
        </div>
        <p className="note" style={{ margin: 0 }}>Le plan décale votre coucher de 30 minutes par nuit, pendant les trois nuits avant le départ.</p>
      </div>
      <div className="panel dark lift" aria-live="polite">
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'baseline' }}>
          <h2 style={{ fontSize: 24 }}>Votre plan</h2>
          <span style={{ fontWeight: 700, color: 'var(--or)' }}>{off === 0 ? 'Pas de décalage' : `${off > 0 ? '+' : '−'}${Math.abs(off)} h à l’arrivée`}</span>
        </div>
        <p style={{ color: 'rgba(255,255,255,.75)' }}>{off === 0 ? 'Même fuseau horaire : rien à préparer.' : east ? 'Vous allez vers l’est : couchez-vous un peu plus tôt chaque soir.' : 'Vous allez vers l’ouest : couchez-vous un peu plus tard chaque soir.'}</p>
        {nt.map((x, i) => <div key={x.label} className="row"><span>{x.label}</span><span className="num" style={{ color: i === 2 ? 'var(--or)' : '#fff' }}>{x.bed} → {x.wake}</span></div>)}
        <h3 style={{ fontSize: 19, margin: '18px 0 6px' }}>À l’arrivée</h3>
        <p style={{ margin: 0 }}>{off === 0 ? 'Profitez du voyage.' : east ? 'Lumière du jour le matin, pas de sieste après 15 h, coucher à l’heure locale dès le premier soir.' : 'Lumière du jour en fin d’après-midi, et tenez jusqu’à l’heure locale du coucher.'}</p>
        <p style={{ margin: '14px 0 0', fontSize: 13, color: 'rgba(255,255,255,.6)' }}>Conseils généraux. Demandez l’avis d’un médecin en cas de traitement ou de trouble du sommeil.</p>
        {off !== 0 && (
          <button className={`btn ${read ? 'b-line' : 'b-or'}`} style={{ marginTop: 16, ...(read ? { color: '#fff', borderColor: '#fff' } : {}) }} onClick={() => set({ read: !read })}>
            {read ? <><Check /> C’est noté, revoir</> : 'C’est noté'}
          </button>
        )}
      </div>
    </div>
  )
}

/* =========================================================
   Partage des frais
   ========================================================= */

const today = () => toISO(new Date())

export function Frais({ trip, update }: P) {
  const cloud = useCloud()
  const plusOn = usePlusOn()
  const canReceipt = plusOn && cloud.source.kind === 'cloud'
  const [label, setLabel] = useState('')
  const [amount, setAmount] = useState('')
  const [by, setBy] = useState(trip.me)
  const [cat, setCat] = useState<ExpenseCat>('repas')
  const [day, setDay] = useState(today())
  const [cur, setCur] = useState('EUR')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const { total, share, rows } = balances(trip)
  const tr = settle(trip)
  const curs = Array.from(new Set(['EUR', trip.fx.cur ?? 'USD']))

  const add = async () => {
    const l = label.trim(), paid = Math.round(num(amount) * 100) / 100
    if (!l || !(paid > 0)) return setErr('Indiquez un nom de dépense et un montant supérieur à 0.')
    setErr('')
    setBusy(true)
    try {
      // Amounts are kept in euros; a foreign amount is converted at the trip's rate (1 € = rate).
      let eurAmount = paid
      if (plusOn && cur !== 'EUR') {
        const rate = cur === (trip.fx.cur ?? 'USD') ? trip.fx.rate : (await liveRates('EUR')).rates[cur]
        if (!rate) throw new Error('Taux introuvable pour cette devise.')
        eurAmount = Math.round((paid / rate) * 100) / 100
      }
      let receipt: string | undefined
      if (file && canReceipt && cloud.source.kind === 'cloud') receipt = await uploadReceipt(cloud.source.id, file)
      const payer = trip.people.some((p) => p.id === by) ? by : trip.me
      const e: Expense = {
        id: uid(), by: payer, label: l, amount: eurAmount,
        ...(plusOn ? { cat, day, ...(cur !== 'EUR' ? { cur, orig: paid } : {}) } : {}),
        ...(receipt ? { receipt } : {}),
      }
      update((t) => ({ ...t, expenses: [...t.expenses, e] }), `a ajouté la dépense « ${l} » (${fmt(eurAmount)}, payée par ${personName(trip, payer)})`)
      setLabel(''); setAmount(''); setFile(null)
    } catch (e) {
      setErr(e instanceof Error && /Taux/.test(e.message) ? e.message : 'La dépense n’a pas pu être ajoutée. Réessayez.')
    } finally { setBusy(false) }
  }
  const remove = (id: string) => {
    const e = trip.expenses.find((x) => x.id === id)
    update((t) => ({ ...t, expenses: t.expenses.filter((x) => x.id !== id) }), e ? `a supprimé la dépense « ${e.label} »` : undefined)
  }
  const openReceipt = async (path: string) => {
    try { window.open(await receiptUrl(path), '_blank', 'noopener') } catch { setErr('Reçu indisponible.') }
  }
  const catLabel = (k?: ExpenseCat) => EXPENSE_CATS.find((c) => c.k === (k ?? 'autre'))!.label

  return (
    <div className="two">
      <div className="col">
        <div className="panel">
          <div className="scroll">
            <table className="tbl">
              <caption className="sr">Dépenses partagées</caption>
              <thead><tr><th scope="col">Payé par</th><th scope="col">Dépense</th><th scope="col" className="r">Montant</th><th><span className="sr">Actions</span></th></tr></thead>
              <tbody>
                {trip.expenses.map((e) => (
                  <tr key={e.id}>
                    <td><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Av trip={trip} id={e.by} /><span className="pn">{personName(trip, e.by)}</span></span></td>
                    <td>
                      {e.label}
                      {(e.cat || e.receipt) && (
                        <small style={{ display: 'block', color: 'var(--muted)' }}>
                          {e.cat && catLabel(e.cat)}{e.day ? ` · ${new Date(e.day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}` : ''}
                          {e.receipt && <> · <button className="linkbtn" onClick={() => openReceipt(e.receipt!)}>reçu</button></>}
                        </small>
                      )}
                    </td>
                    <td className="r">
                      <strong style={{ whiteSpace: 'nowrap' }}>{fmt(e.amount)}</strong>
                      {e.orig != null && e.cur && <small style={{ display: 'block', color: 'var(--muted)', whiteSpace: 'nowrap' }}>{fmt(e.orig, e.cur)}</small>}
                    </td>
                    <td className="r"><button className="ib" onClick={() => remove(e.id)} aria-label={`Supprimer ${e.label}`}><X /></button></td>
                  </tr>
                ))}
                {trip.expenses.length === 0 && <tr><td colSpan={4}>Aucune dépense pour l’instant. Ajoutez la première ci-dessous.</td></tr>}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, borderTop: '2px solid var(--ink)', fontWeight: 700, gap: 10 }}>
            <span>Total, soit {fmt(share)} par personne</span><span className="num">{fmt(total)}</span>
          </div>
        </div>
        <div className="panel">
          <h2 style={{ fontSize: 22, marginBottom: 12 }}>Ajouter une dépense</h2>
          <div className="f2">
            <div><label className="lab" htmlFor="f-el">Dépense</label><input id="f-el" className="in" placeholder="Ex. : musée" maxLength={50} value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={onEnter(add)} /></div>
            <div><label className="lab" htmlFor="f-ea">Montant ({plusOn ? cur : '€'})</label><input id="f-ea" className="in" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={onEnter(add)} /></div>
          </div>
          <div className="f2" style={{ marginTop: 12 }}>
            <div>
              <label className="lab" htmlFor="f-ew">Payé par</label>
              <select id="f-ew" className="in" value={by} onChange={(e) => setBy(e.target.value)}>
                {trip.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            {plusOn && (
              <div>
                <label className="lab" htmlFor="f-ec">Catégorie</label>
                <select id="f-ec" className="in" value={cat} onChange={(e) => setCat(e.target.value as ExpenseCat)}>
                  {EXPENSE_CATS.map((c) => <option key={c.k} value={c.k}>{c.label}</option>)}
                </select>
              </div>
            )}
          </div>
          {plusOn ? (
            <div className="f2" style={{ marginTop: 12 }}>
              <div><label className="lab" htmlFor="f-ed">Date</label><input id="f-ed" type="date" className="in" value={day} onChange={(e) => setDay(e.target.value)} /></div>
              <div>
                <label className="lab" htmlFor="f-ecur">Devise payée</label>
                <select id="f-ecur" className="in" value={cur} onChange={(e) => setCur(e.target.value)}>
                  {curs.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>
          ) : (
            <p className="note" style={{ margin: '12px 0 0' }}>Avec <a href="#plus" style={{ fontWeight: 700 }}>Wayfarer Plus</a> : catégorie, date, monnaie locale convertie et photo du reçu.</p>
          )}
          {canReceipt && (
            <div style={{ marginTop: 12 }}>
              <label className="lab" htmlFor="f-er">Reçu (photo ou PDF, 5 Mo max.)</label>
              <input id="f-er" className="in" type="file" accept="image/*,application/pdf" capture="environment" style={{ paddingTop: 12 }}
                onChange={(e) => { const f = e.target.files?.[0] ?? null; if (f && f.size > 5 * 1024 * 1024) { setErr('Le reçu dépasse 5 Mo.'); e.target.value = ''; return } setFile(f) }} />
            </div>
          )}
          {err && <p className="err" style={{ marginTop: 8 }} role="alert">{err}</p>}
          <button className="btn b-dark" style={{ marginTop: 12 }} onClick={add} disabled={busy}>{busy ? 'Ajout…' : 'Ajouter la dépense'}</button>
        </div>
        {plusOn && <PayInfoForm key={trip.me} trip={trip} update={update} />}
      </div>
      <div className="panel dark lift" aria-live="polite">
        <h2 style={{ fontSize: 26 }}>Équilibrer les comptes</h2>
        <p style={{ color: 'rgba(255,255,255,.75)' }}>{tr.length ? `${plural(tr.length, 'virement')} ${tr.length > 1 ? 'suffisent' : 'suffit'} pour que tout le monde soit quitte.` : 'Tout le monde est quitte.'}</p>
        <Repayments trip={trip} update={update} />
        <h3 style={{ fontSize: 19, margin: '20px 0 4px' }}>Qui a payé combien</h3>
        {rows.map((r) => (
          <div key={r.id} className="row">
            <span>{personName(trip, r.id)}</span>
            <span className="num">{fmt(r.paid)} <span style={{ fontSize: 15, color: r.bal > 0 ? 'var(--or)' : 'rgba(255,255,255,.7)' }}>{r.bal === 0 ? 'quitte' : `${r.bal > 0 ? '+' : '−'}${fmt(Math.abs(r.bal))}`}</span></span>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
          {plusOn ? (
            <>
              <button className="btn b-or" onClick={() => exportCsv(trip)}>Exporter (tableur)</button>
              <button className="btn b-line" style={{ color: '#fff', borderColor: '#fff' }} onClick={() => exportPdf(trip)}>Bilan PDF</button>
            </>
          ) : (
            <a className="btn b-line" href="#plus" style={{ color: '#fff', borderColor: '#fff' }}>Exporter le bilan · Plus</a>
          )}
        </div>
      </div>
    </div>
  )
}

/* =========================================================
   Devises
   ========================================================= */

const CUR_NAMES: Record<string, string> = {
  USD: 'dollars américains', GBP: 'livres sterling', CHF: 'francs suisses', JPY: 'yens', CAD: 'dollars canadiens',
  AUD: 'dollars australiens', SEK: 'couronnes suédoises', NOK: 'couronnes norvégiennes', DKK: 'couronnes danoises',
  PLN: 'zlotys', CZK: 'couronnes tchèques', HUF: 'forints', TRY: 'livres turques', MXN: 'pesos mexicains', BRL: 'réals',
  THB: 'bahts', CNY: 'yuans', INR: 'roupies indiennes', KRW: 'wons', ZAR: 'rands', ISK: 'couronnes islandaises',
  RON: 'leus', NZD: 'dollars néo-zélandais', SGD: 'dollars de Singapour', HKD: 'dollars de Hong Kong', IDR: 'roupies indonésiennes',
  ILS: 'shekels', MYR: 'ringgits', PHP: 'pesos philippins',
}

export function Devises({ trip, update }: P) {
  const plusOn = usePlusOn()
  const { amount, rate, reverse } = trip.fx
  const code = plusOn ? trip.fx.cur ?? 'USD' : 'USD'
  const [amtText, setAmtText] = useState(String(amount).replace('.', ','))
  const [rateText, setRateText] = useState(rate.toFixed(2).replace('.', ','))
  const [rates, setRates] = useState<{ date: string; rates: Record<string, number> } | null>(null)
  const [err, setErr] = useState('')
  const from = reverse ? code : 'EUR', to = reverse ? 'EUR' : code
  const lab = (c: string) => (c === 'EUR' ? 'euros (EUR)' : `${CUR_NAMES[c] ?? c} (${c})`)
  const conv = (a: number) => (reverse ? (rate ? a / rate : 0) : a * rate)
  const set = (p: Partial<Trip['fx']>) => update((t) => ({ ...t, fx: { ...t.fx, ...p } }))

  const loadRates = async (c = code) => {
    setErr('')
    try {
      const r = await liveRates('EUR')
      setRates(r)
      const v = r.rates[c]
      if (v) { set({ rate: v, cur: c, rateDate: r.date }); setRateText(String(Math.round(v * 10000) / 10000).replace('.', ',')) }
    } catch { setErr('Taux indisponibles : vérifiez la connexion, ou saisissez votre taux.') }
  }
  useEffect(() => { if (plusOn && !rates) void liveRates('EUR').then(setRates).catch(() => {}) }, [plusOn, rates])

  return (
    <div className="two">
      <div className="panel col">
        <div>
          <label className="lab" htmlFor="f-amt">Montant en {lab(from)}</label>
          <input id="f-amt" className="in xl" inputMode="decimal" value={amtText} placeholder="0"
            onChange={(e) => { setAmtText(e.target.value); const n = num(e.target.value); set({ amount: n > 0 ? n : 0 }) }} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span className="pill" style={{ border: '2px solid var(--ink)', fontSize: 15 }}>{lab(from)}</span>
          <button className="ib" style={{ width: 46, height: 46 }} onClick={() => set({ reverse: !reverse })} aria-label="Inverser les devises"><PathIcon d="M4 8h15l-4-4M20 16H5l4 4" sw={2.2} /></button>
          <span className="pill" style={{ border: '2px solid var(--ink)', fontSize: 15 }}>{lab(to)}</span>
        </div>
        {plusOn && (
          <div>
            <label className="lab" htmlFor="f-cur">Monnaie du pays</label>
            <select id="f-cur" className="in" value={code} onChange={(e) => void loadRates(e.target.value)}>
              {Object.keys(rates?.rates ?? { USD: 1 }).sort().map((c) => <option key={c} value={c}>{c} · {CUR_NAMES[c] ?? c}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="lab" htmlFor="f-rate">Votre taux : 1 € = … {code}</label>
          <div className="inline">
            <input id="f-rate" className="in" inputMode="decimal" value={rateText}
              onChange={(e) => { setRateText(e.target.value); const r = num(e.target.value); if (r > 0) set({ rate: r, rateDate: undefined }) }} />
            {plusOn && <button className="btn b-dark" onClick={() => void loadRates()}>Taux du jour</button>}
          </div>
        </div>
        {err && <p className="err">{err}</p>}
        <p className="note" style={{ margin: 0 }}>
          {plusOn
            ? trip.fx.rateDate ? `Taux de la Banque centrale européenne du ${new Date(trip.fx.rateDate).toLocaleDateString('fr-FR')}. Votre banque applique souvent 1 à 3 % de frais en plus.` : 'Cliquez sur « Taux du jour » pour le taux officiel, ou saisissez celui de votre banque.'
            : <>Pas de taux en direct : indiquez celui de votre banque ou du bureau de change. L’outil marche même hors connexion. Taux du jour et 30 monnaies avec <a href="#plus" style={{ fontWeight: 700 }}>Plus</a>.</>}
        </p>
      </div>
      <div className="panel dark lift" aria-live="polite">
        <p style={{ margin: 0, color: 'rgba(255,255,255,.7)' }}>{fmt(amount, from, 2)} font</p>
        <div className="big" style={{ fontSize: 'clamp(56px,7vw,88px)', color: 'var(--or)', margin: '8px 0 16px' }}>{fmt(conv(amount), to, 2)}</div>
        {[5, 10, 20, 50, 100].map((a) => (
          <div key={a} className="row"><span>{fmt(a, from)}</span><span className="num">{fmt(conv(a), to, 2)}</span></div>
        ))}
      </div>
    </div>
  )
}
