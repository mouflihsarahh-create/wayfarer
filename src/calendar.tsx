import { useEffect, useMemo, useRef, useState } from 'react'
import {
  type Trip, type Update, type Avail, type Suggestion,
  daysBetween, dayHeat, hasAnswered, suggestPeriods, optionFromSuggestion, rangeLabel, parseISO, toISO, personName,
} from './state'
import { Av, names, plural } from './ui'

const WEEK = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
type Brush = Avail | 'clear'
const BRUSH: { k: Brush; label: string }[] = [
  { k: 'dispo', label: 'Dispo' },
  { k: 'peut', label: 'Peut-être' },
  { k: 'non', label: 'Pas dispo' },
  { k: 'clear', label: 'Effacer' },
]

/* =========================================================
   Settings: the range the group looks at, and the trip length
   ========================================================= */

export function DateSettings({ trip, update }: { trip: Trip; update: Update }) {
  const w = trip.dates.window
  const today = toISO(new Date())
  const setWindow = (from: string, to: string) => {
    if (!from || !to || to < from) return
    // Keep it to one year at most so the calendar stays readable.
    const max = toISO(new Date(parseISO(from).getTime() + 365 * 864e5))
    update((t) => ({ ...t, dates: { ...t.dates, window: { from, to: to > max ? max : to } } }))
  }
  const start = () => {
    const d = new Date()
    const from = toISO(new Date(d.getFullYear(), d.getMonth() + 1, 1))
    const to = toISO(new Date(d.getFullYear(), d.getMonth() + 4, 0))
    update((t) => ({ ...t, dates: { ...t.dates, window: { from, to }, length: t.dates.length ?? 5 } }), 'a ouvert le calendrier des disponibilités')
  }
  if (!w) {
    return (
      <div className="panel col" style={{ alignItems: 'flex-start' }}>
        <h2 style={{ fontSize: 22 }}>Trouver la date ensemble</h2>
        <p style={{ margin: 0 }}>Chacun coche ses jours libres sur un calendrier, Wayfarer trouve les périodes où le plus d’amis peuvent partir.</p>
        <button className="btn b-dark" onClick={start}>Ouvrir le calendrier</button>
      </div>
    )
  }
  return (
    <div className="panel">
      <div className="f3">
        <div><label className="lab" htmlFor="w-from">On cherche entre le</label><input id="w-from" type="date" className="in" min={today} value={w.from} onChange={(e) => setWindow(e.target.value, w.to)} /></div>
        <div><label className="lab" htmlFor="w-to">et le</label><input id="w-to" type="date" className="in" min={w.from} value={w.to} onChange={(e) => setWindow(w.from, e.target.value)} /></div>
        <div>
          <label className="lab" htmlFor="w-len">Durée du voyage</label>
          <select id="w-len" className="in" value={trip.dates.length ?? 5} onChange={(e) => update((t) => ({ ...t, dates: { ...t.dates, length: Number(e.target.value) } }))}>
            {Array.from({ length: 21 }, (_, i) => i + 2).map((n) => <option key={n} value={n}>{n} jours</option>)}
          </select>
        </div>
      </div>
    </div>
  )
}

/* =========================================================
   The calendar: my availability (tap or drag), or the group heat map
   ========================================================= */

export function AvailabilityCalendar({ trip, update }: { trip: Trip; update: Update }) {
  const w = trip.dates.window
  const [view, setView] = useState<'me' | 'group'>(hasAnswered(trip, trip.me) ? 'group' : 'me')
  const [brush, setBrush] = useState<Brush>('dispo')
  const [painting, setPainting] = useState<Set<string> | null>(null)
  const paintRef = useRef<Set<string> | null>(null)
  const mine = trip.dates.avail?.[trip.me] ?? {}
  const n = trip.people.length

  const months = useMemo(() => {
    if (!w) return []
    const out: { key: string; label: string; cells: (string | null)[] }[] = []
    const days = daysBetween(w.from, w.to)
    const first = parseISO(days[0])
    for (let m = new Date(first.getFullYear(), first.getMonth(), 1); toISO(m) <= w.to; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const lead = (m.getDay() + 6) % 7
      const last = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()
      const cells: (string | null)[] = Array(lead).fill(null)
      for (let d = 1; d <= last; d++) cells.push(toISO(new Date(m.getFullYear(), m.getMonth(), d)))
      out.push({ key: toISO(m), label: m.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }), cells })
    }
    return out
  }, [w])

  const apply = (days: Iterable<string>, b: Brush) => {
    const list = [...days].filter((d) => w && d >= w.from && d <= w.to)
    if (!list.length) return
    update((t) => {
      const cur = { ...(t.dates.avail?.[t.me] ?? {}) }
      for (const d of list) { if (b === 'clear') delete cur[d]; else cur[d] = b }
      return { ...t, dates: { ...t.dates, avail: { ...(t.dates.avail ?? {}), [t.me]: cur } } }
    }, !hasAnswered(trip, trip.me) ? 'a indiqué ses disponibilités' : undefined)
  }

  // Pointer painting works with mouse and touch: start on a day, slide across others, release to save.
  const dayAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-day]')?.dataset.day
  const onDown = (e: React.PointerEvent, day: string) => {
    if (view !== 'me') return
    e.preventDefault()
    // Touch captures the pointer on the first day; release it so sliding reaches the other days.
    try { (e.target as HTMLElement).releasePointerCapture?.(e.pointerId) } catch { /* not captured */ }
    const set = new Set([day]); paintRef.current = set; setPainting(new Set(set))
  }
  const onMove = (e: React.PointerEvent) => {
    if (!paintRef.current) return
    const d = dayAt(e.clientX, e.clientY)
    if (d && !paintRef.current.has(d)) { paintRef.current.add(d); setPainting(new Set(paintRef.current)) }
  }
  useEffect(() => {
    const up = () => { if (paintRef.current) { apply(paintRef.current, brush); paintRef.current = null; setPainting(null) } }
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
  })

  if (!w) return null
  const inWin = (d: string) => d >= w.from && d <= w.to
  const shown = (d: string): Avail | undefined => (painting?.has(d) ? (brush === 'clear' ? undefined : brush) : mine[d])
  const quick = (kind: 'all' | 'weekends' | 'clear') => {
    const days = daysBetween(w.from, w.to)
    if (kind === 'clear') return apply(days, 'clear')
    if (kind === 'all') return apply(days, 'dispo')
    apply(days.filter((d) => [0, 6].includes(parseISO(d).getDay())), 'dispo')
  }

  return (
    <div className="panel col">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="seg" role="group" aria-label="Affichage du calendrier">
          <button aria-pressed={view === 'me'} onClick={() => setView('me')}>Mes disponibilités</button>
          <button aria-pressed={view === 'group'} onClick={() => setView('group')}>Le groupe</button>
        </div>
        {view === 'me' && (
          <div className="seg" role="group" aria-label="Pinceau">
            {BRUSH.map((b) => <button key={b.k} aria-pressed={brush === b.k} onClick={() => setBrush(b.k)}>{b.label}</button>)}
          </div>
        )}
      </div>
      <p className="note" style={{ margin: 0 }}>
        {view === 'me'
          ? <>Choisissez « {BRUSH.find((b) => b.k === brush)!.label} », puis touchez les jours ou glissez dessus. Enregistré tout seul, visible par le groupe.</>
          : <>Plus la case est foncée, plus il y a d’amis libres ce jour-là ({n} au maximum).</>}
      </p>
      <div className="cal" onPointerMove={onMove} style={{ touchAction: view === 'me' ? 'none' : 'auto' }}>
        {months.map((m) => (
          <div key={m.key} className="cal-month">
            <div className="cal-title">{m.label}</div>
            <div className="cal-grid" role="grid" aria-label={m.label}>
              {WEEK.map((d, i) => <span key={i} className="cal-wd" aria-hidden="true">{d}</span>)}
              {m.cells.map((d, i) => {
                if (!d) return <span key={i} />
                const active = inWin(d)
                const num = Number(d.slice(8))
                if (view === 'group') {
                  const h = dayHeat(trip, d)
                  const pct = n ? h / n : 0
                  return (
                    <span key={d} data-day={d} className={`cal-day heat ${active ? '' : 'off'}`} title={active ? `${h} / ${n} libres` : ''}
                      style={active ? { background: `color-mix(in srgb, var(--or) ${Math.round(pct * 100)}%, #fff)`, color: pct > 0.6 ? 'var(--ink)' : undefined } : undefined}>
                      {num}{active && h === n && n > 0 ? <i aria-hidden="true">★</i> : null}
                    </span>
                  )
                }
                const v = active ? shown(d) : undefined
                return (
                  <button key={d} type="button" data-day={d} disabled={!active} className={`cal-day ${v ?? ''} ${active ? '' : 'off'}`}
                    aria-label={`${parseISO(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} : ${v === 'dispo' ? 'dispo' : v === 'peut' ? 'peut-être' : v === 'non' ? 'pas dispo' : 'sans réponse'}`}
                    onPointerDown={(e) => onDown(e, d)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); apply([d], brush) } }}>
                    {num}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      {view === 'me' ? (
        <>
          <div className="cal-legend"><span><i className="sw dispo" />Dispo</span><span><i className="sw peut" />Peut-être</span><span><i className="sw non" />Pas dispo</span><span><i className="sw" style={{ borderColor: 'var(--line)' }} />Sans réponse</span></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn b-line" style={{ minHeight: 38 }} onClick={() => quick('all')}>Tout dispo</button>
            <button className="btn b-line" style={{ minHeight: 38 }} onClick={() => quick('weekends')}>Les week-ends</button>
            <button className="btn b-line" style={{ minHeight: 38 }} onClick={() => quick('clear')}>Tout effacer</button>
          </div>
        </>
      ) : (
        <div className="cal-legend">
          <span><i className="sw" style={{ background: '#fff', borderColor: 'var(--line)' }} />Personne</span>
          <span><i className="sw" style={{ background: 'color-mix(in srgb, var(--or) 50%, #fff)', borderColor: 'transparent' }} />La moitié</span>
          <span><i className="sw" style={{ background: 'var(--or)', borderColor: 'transparent' }} />Tout le monde ★</span>
        </div>
      )}
    </div>
  )
}

/* =========================================================
   Best periods, and who is still missing
   ========================================================= */

function blockLine(trip: Trip, s: Suggestion) {
  const nm = (ids: string[]) => names(ids.map((id) => personName(trip, id)))
  const parts: string[] = []
  if (s.no.length) parts.push(`${nm(s.no)} ${s.no.length > 1 ? 'ne sont' : 'n’est'} pas dispo`)
  if (s.unknown.length) parts.push(`${nm(s.unknown)} n’${s.unknown.length > 1 ? 'ont' : 'a'} pas encore répondu`)
  if (s.maybe.length) parts.push(`${nm(s.maybe)} : peut-être`)
  return parts.join(' · ')
}

export function BestPeriods({ trip, update }: { trip: Trip; update: Update }) {
  const sugg = suggestPeriods(trip)
  const n = trip.people.length
  const waiting = trip.people.filter((p) => !hasAnswered(trip, p.id))
  const chosen = trip.dates.options.find((o) => o.id === trip.dates.chosen)
  const retain = (s: Suggestion) => {
    update((t) => {
      const existing = t.dates.options.find((o) => o.from === s.from && o.to === s.to)
      const opt = existing ? { ...existing, votes: optionFromSuggestion(t, s).votes } : optionFromSuggestion(t, s)
      const options = existing ? t.dates.options.map((o) => (o.id === existing.id ? opt : o)) : [...t.dates.options, opt]
      return { ...t, dates: { ...t.dates, options, chosen: opt.id } }
    }, `a retenu les dates du ${rangeLabel(s.from, s.to)}`)
  }
  if (!trip.dates.window) return null
  return (
    <div className="panel dark lift" aria-live="polite">
      <p style={{ margin: 0, color: 'var(--or)', fontWeight: 700 }}>Les meilleures périodes de {plural(trip.dates.length ?? 5, 'jour')}</p>
      {waiting.length > 0 && <p style={{ margin: '8px 0 0', color: 'rgba(255,255,255,.8)' }}>En attente du calendrier de {names(waiting.map((p) => p.name))}.</p>}
      {sugg.length === 0 && <p style={{ margin: '12px 0 0' }}>Aucune période ne tient dans la fenêtre choisie : élargissez-la ou réduisez la durée.</p>}
      {sugg.map((s, i) => {
        const isChosen = chosen && chosen.from === s.from && chosen.to === s.to
        return (
          <div key={s.from} className="best">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <strong className="big" style={{ fontSize: i === 0 ? 40 : 28, color: i === 0 ? 'var(--or)' : '#fff' }}>{rangeLabel(s.from, s.to)}</strong>
              <span className="pill" style={{ background: s.yes.length === n ? 'var(--or)' : 'rgba(255,255,255,.14)', color: s.yes.length === n ? 'var(--ink)' : '#fff' }}>
                {s.yes.length === n ? 'Tout le monde' : `${s.yes.length}/${n} dispo`}
              </span>
            </div>
            <span className="vrow">{trip.people.map((p) => <span key={p.id} className={`vav ${s.yes.includes(p.id) ? 'yes' : ''}`} title={p.name}><Av trip={trip} id={p.id} /></span>)}</span>
            {blockLine(trip, s) && <p style={{ margin: '6px 0 0', fontSize: 14, color: 'rgba(255,255,255,.8)' }}>{blockLine(trip, s)}</p>}
            {isChosen
              ? <span className="pill" style={{ background: '#fff', color: 'var(--ink)', marginTop: 10, alignSelf: 'flex-start' }}>Dates retenues</span>
              : <button className={`btn ${i === 0 ? 'b-or' : 'b-line'}`} style={{ marginTop: 10, minHeight: 40, alignSelf: 'flex-start', ...(i === 0 ? {} : { color: '#fff', borderColor: 'rgba(255,255,255,.5)' }) }} onClick={() => retain(s)}>Retenir ces dates</button>}
          </div>
        )
      })}
    </div>
  )
}
