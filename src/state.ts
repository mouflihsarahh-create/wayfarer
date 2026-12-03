import { useCallback, useEffect, useRef, useState } from 'react'
import { sb } from './cloud'

/* ---------- Types ---------- */

export type Avail = 'dispo' | 'peut' | 'non'
export type Level = 'serre' | 'confort' | 'plaisir'

/** How a traveller likes to be paid back. Visible only to the trip's members. */
export interface PayInfo { paypal?: string; iban?: string; holder?: string }
export interface Person { id: string; name: string; pay?: PayInfo }

/** A repayment between friends: declared by the payer, confirmed by the receiver. */
export interface Transfer { id: string; from: string; to: string; amount: number; at: number; status: 'declared' | 'confirmed' }

export interface DateOption {
  id: string
  from: string // ISO yyyy-mm-dd
  to: string
  by: string
  votes: Record<string, Avail>
}

export interface Step { id: string; title: string; note: string; by: string; likes: string[] }

export interface BagItem {
  id: string
  cat: string
  name: string
  note?: string
  who: string // person id, or 'all' (= chacun)
  done: string[] // ids of people who checked it
}

export type ExpenseCat = 'logement' | 'repas' | 'transport' | 'activites' | 'autre'
export const EXPENSE_CATS: { k: ExpenseCat; label: string; part: number }[] = [
  { k: 'logement', label: 'Hébergement', part: 0 },
  { k: 'repas', label: 'Repas', part: 1 },
  { k: 'transport', label: 'Transports', part: 2 },
  { k: 'activites', label: 'Activités', part: 3 },
  { k: 'autre', label: 'Autre', part: -1 },
]
/** amount is always in euros; orig/cur keep what was paid on the spot. */
export interface Expense {
  id: string; by: string; label: string; amount: number
  cat?: ExpenseCat; day?: string; cur?: string; orig?: number; receipt?: string
}

export interface FeedItem { id: string; who: string; text: string; at: number }

export interface Trip {
  name: string
  me: string
  people: Person[]
  dates: {
    options: DateOption[]
    chosen: string | null
    window?: { from: string; to: string } // the range the group is looking at
    length?: number // trip length in days
    avail?: Record<string, Record<string, Avail>> // person id → ISO day → answer (unmarked = no answer)
  }
  budget: { max: Record<string, number>; level: Level; agree: string[] }
  itin: { steps: Step[]; agree: string[] }
  bags: BagItem[]
  formalites: boolean[]
  jetlag: { offset: number; bedtime: number; read: boolean } // bedtime in minutes after midnight
  expenses: Expense[]
  fx: { amount: number; rate: number; reverse?: boolean; cur?: string; rateDate?: string }
  feed: FeedItem[]
  transfers?: Transfer[]
  settings?: { reminders?: boolean }
  savings?: { extra?: number } // shared: transport bought before the trip, per person
}

/* ---------- Constants ---------- */

export const LEVELS: Record<Level, { label: string; perDay: number; desc: string; split: [number, number, number, number] }> = {
  serre: { label: 'Serré', perDay: 55, desc: 'Auberges, cuisine maison', split: [25, 20, 5, 5] },
  confort: { label: 'Confortable', perDay: 90, desc: 'Le bon équilibre', split: [40, 30, 10, 10] },
  plaisir: { label: 'On se fait plaisir', perDay: 150, desc: 'Hôtel et bonnes tables', split: [70, 50, 15, 15] },
}

export const FORMALITES = [
  { title: 'Passeport ou carte d’identité', desc: 'Le document accepté et sa date de validité minimale.' },
  { title: 'Visa ou autorisation de voyage', desc: 'S’il en faut un, et le délai pour l’obtenir.' },
  { title: 'Santé', desc: 'Vaccins recommandés ou obligatoires, assurance voyage.' },
  { title: 'Douane', desc: 'Ce que vous pouvez emporter et les sommes à déclarer.' },
]

export const DIPLOMATIE_URL = 'https://www.diplomatie.gouv.fr/fr/conseils-aux-voyageurs/'

/* ---------- Helpers ---------- */

export const uid = () => Math.random().toString(36).slice(2, 9)

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

export function parseISO(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDaysISO(days: number, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days)
  return toISO(d)
}

export function toISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function rangeLabel(from: string, to: string) {
  const a = parseISO(from), b = parseISO(to)
  if (a.getMonth() === b.getMonth()) return `${a.getDate()} – ${b.getDate()} ${MOIS[b.getMonth()]}`
  return `${a.getDate()} ${MOIS_COURT[a.getMonth()]} – ${b.getDate()} ${MOIS_COURT[b.getMonth()]}`
}

export const monthName = (m: number) => MOIS[m]

export function nightsBetween(from: string, to: string) {
  return Math.round((parseISO(to).getTime() - parseISO(from).getTime()) / 86400000) + 1
}

export function daysUntil(iso: string) {
  const t = new Date()
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate())
  return Math.round((parseISO(iso).getTime() - today.getTime()) / 86400000)
}

export const eur = (n: number, dec = false) =>
  (dec ? n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.round(n).toLocaleString('fr-FR')) + ' €'

export function hhmm(min: number) {
  const m = ((min % 1440) + 1440) % 1440
  const h = Math.floor(m / 60), r = m % 60
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`
}

export function ago(ts: number) {
  const s = Math.max(0, (Date.now() - ts) / 1000)
  if (s < 60) return "à l'instant"
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`
  if (s < 172800) return 'hier'
  return `il y a ${Math.floor(s / 86400)} jours`
}

/* ---------- Derived values ---------- */

export const tripName = (t: Trip) => t.name.trim() || 'Notre voyage'

export const personName =(t: Trip, id: string) => t.people.find((p) => p.id === id)?.name ?? '?'

export function dateScore(o: DateOption, t: Trip) {
  let dispo = 0, peut = 0
  for (const p of t.people) {
    const v = o.votes[p.id]
    if (v === 'dispo') dispo++
    else if (v === 'peut') peut++
  }
  return { dispo, peut, score: dispo + peut / 2 }
}

export function bestDate(t: Trip) {
  let best: DateOption | null = null, bs = -1
  for (const o of t.dates.options) {
    const s = dateScore(o, t).score
    if (s > bs) { bs = s; best = o }
  }
  return best
}

export function tripDates(t: Trip) {
  const chosen = t.dates.options.find((o) => o.id === t.dates.chosen)
  return chosen ?? bestDate(t)
}

export function tripDays(t: Trip) {
  const d = tripDates(t)
  return d ? nightsBetween(d.from, d.to) : 5
}

export function groupCap(t: Trip) {
  const vals = t.people.map((p) => t.budget.max[p.id]).filter((v): v is number => typeof v === 'number' && v > 0)
  return vals.length ? Math.min(...vals) : null
}

export const everyone = (t: Trip, ids: string[]) => t.people.length > 0 && t.people.every((p) => ids.includes(p.id))

export function bagDone(item: BagItem, t: Trip) {
  return item.who === 'all' ? everyone(t, item.done) : item.done.includes(item.who)
}

export function bagsProgress(t: Trip) {
  return { done: t.bags.filter((b) => bagDone(b, t)).length, total: t.bags.length }
}

const cents = (n: number) => Math.round(n * 100)

/** Works in whole cents so balances always sum to exactly zero. */
export function balances(t: Trip) {
  const n = t.people.length
  const totalC = t.expenses.reduce((s, e) => s + cents(e.amount), 0)
  const base = n ? Math.floor(totalC / n) : 0
  const extra = n ? totalC - base * n : 0 // leftover cents, one each to the first travellers
  // A confirmed repayment from A to B moves A's balance up and B's down by the same cents.
  const moved = (id: string) => (t.transfers ?? []).filter((x) => x.status === 'confirmed')
    .reduce((s, x) => s + (x.from === id ? cents(x.amount) : 0) - (x.to === id ? cents(x.amount) : 0), 0)
  const rows = t.people.map((p, i) => {
    const paidC = t.expenses.filter((e) => e.by === p.id).reduce((s, e) => s + cents(e.amount), 0)
    const shareC = base + (i < extra ? 1 : 0)
    return { id: p.id, paid: paidC / 100, bal: (paidC - shareC + moved(p.id)) / 100 }
  })
  return { total: totalC / 100, share: n ? totalC / 100 / n : 0, rows }
}

/* ---------- Finding the dates (calendar availability) ---------- */

/** Every ISO day from a to b, inclusive. */
export function daysBetween(a: string, b: string) {
  const out: string[] = []
  for (let d = parseISO(a); d <= parseISO(b) && out.length < 400; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out.push(toISO(d))
  return out
}

/** Has this person marked at least one day of the window? */
export function hasAnswered(t: Trip, pid: string) {
  const w = t.dates.window, a = t.dates.avail?.[pid]
  if (!w || !a) return false
  return Object.keys(a).some((d) => d >= w.from && d <= w.to)
}

export interface Suggestion { from: string; to: string; yes: string[]; maybe: string[]; no: string[]; unknown: string[] }

/** One person's answer for a whole period: any "no" day blocks it; every day "yes" makes it a yes. */
export function personForPeriod(t: Trip, pid: string, days: string[]): 'yes' | 'maybe' | 'no' | 'unknown' {
  const a = t.dates.avail?.[pid] ?? {}
  const marks = days.map((d) => a[d])
  if (marks.some((m) => m === 'non')) return 'no'
  if (marks.every((m) => m === 'dispo')) return 'yes'
  if (marks.some((m) => !m)) return 'unknown'
  return 'maybe'
}

/** The best periods of the chosen length, best first, never overlapping each other. */
export function suggestPeriods(t: Trip, max = 5): Suggestion[] {
  const w = t.dates.window
  const len = t.dates.length ?? 5
  if (!w || len < 1) return []
  const days = daysBetween(w.from, w.to)
  const all: Suggestion[] = []
  for (let i = 0; i + len <= days.length; i++) {
    const span = days.slice(i, i + len)
    const s: Suggestion = { from: span[0], to: span[span.length - 1], yes: [], maybe: [], no: [], unknown: [] }
    for (const p of t.people) s[personForPeriod(t, p.id, span)].push(p.id)
    all.push(s)
  }
  // Fewest people blocked, then most fully free, then most "maybe", then fewest unknown, then earliest.
  all.sort((a, b) => a.no.length - b.no.length || b.yes.length - a.yes.length || b.maybe.length - a.maybe.length || a.unknown.length - b.unknown.length || (a.from < b.from ? -1 : 1))
  const picked: Suggestion[] = []
  for (const s of all) {
    if (picked.length >= max) break
    if (picked.some((p) => !(s.to < p.from || s.from > p.to))) continue
    picked.push(s)
  }
  return picked
}

/** How many people are free on a given day (maybe counts half), for the group heat map. */
export function dayHeat(t: Trip, day: string) {
  let n = 0
  for (const p of t.people) {
    const v = t.dates.avail?.[p.id]?.[day]
    if (v === 'dispo') n += 1
    else if (v === 'peut') n += 0.5
  }
  return n
}

/** Turns a calendar suggestion into a retained date option with votes derived from the calendar. */
export function optionFromSuggestion(t: Trip, s: Suggestion): DateOption {
  const votes: Record<string, Avail> = {}
  for (const id of s.yes) votes[id] = 'dispo'
  for (const id of s.maybe) votes[id] = 'peut'
  for (const id of s.no) votes[id] = 'non'
  return { id: uid(), from: s.from, to: s.to, by: t.me, votes }
}

/** Greedy settle-up: minimal-ish set of transfers. */
export function settle(t: Trip) {
  const { rows } = balances(t)
  const debt = rows.filter((r) => r.bal < 0).map((r) => ({ id: r.id, c: -cents(r.bal) })).sort((a, b) => b.c - a.c)
  const cred = rows.filter((r) => r.bal > 0).map((r) => ({ id: r.id, c: cents(r.bal) })).sort((a, b) => b.c - a.c)
  const out: { from: string; to: string; amount: number }[] = []
  let i = 0, j = 0
  while (i < debt.length && j < cred.length) {
    const x = Math.min(debt[i].c, cred[j].c)
    out.push({ from: debt[i].id, to: cred[j].id, amount: x / 100 })
    debt[i].c -= x
    cred[j].c -= x
    if (debt[i].c === 0) i++
    if (cred[j].c === 0) j++
  }
  return out
}

/** Money as the mockups show it: "450 €", "12,50 €", "110,00 $US". */
export function fmt(n: number, cur: string = 'EUR', dec?: number) {
  const whole = Math.abs(n - Math.round(n)) < 0.005
  const d = dec ?? (whole ? 0 : 2)
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }).format(n)
}

export function countdown(t: Trip) {
  const d = tripDates(t)
  if (!d) return 'Dates à choisir'
  const u = daysUntil(d.from)
  return u > 1 ? `Dans ${u} jours` : u === 1 ? 'Demain' : u === 0 ? 'Aujourd’hui' : 'En cours'
}

/** Sleep plan for the 3 nights before departure (30 min per night, capped by the offset). */
export function nights(t: Trip) {
  const off = t.jetlag.offset
  if (off === 0) return []
  const east = off > 0
  return [1, 2, 3].map((k) => {
    const sh = Math.min(k * 30, Math.abs(off) * 60)
    const b = t.jetlag.bedtime + (east ? -sh : sh)
    return { label: ['3 nuits avant', '2 nuits avant', 'La veille du départ'][k - 1], bed: hhmm(b), wake: hhmm(b + 480) }
  })
}

export type StatusKey = 'dates' | 'budget' | 'itineraire' | 'bagages' | 'formalites' | 'decalage' | 'frais' | 'devises'

/** [label shown in the menu, done?] for each tool. */
export function status(t: Trip, k: StatusKey): [string, boolean] {
  const n = t.people.length
  switch (k) {
    case 'dates': {
      const o = t.dates.options.find((x) => x.id === t.dates.chosen)
      if (!o) return ['À faire', false]
      const y = t.people.filter((p) => o.votes[p.id] === 'dispo').length
      return y === n ? ['Validé', true] : [`${y}/${n} dispo`, false]
    }
    case 'budget':
    case 'itineraire': {
      const ids = k === 'budget' ? t.budget.agree : t.itin.agree
      const a = t.people.filter((p) => ids.includes(p.id)).length
      return a === n ? ['Validé', true] : [`${a}/${n} d’accord`, false]
    }
    case 'bagages': { const b = bagsProgress(t); return [`${b.done}/${b.total}`, b.done === b.total] }
    case 'formalites': { const f = t.formalites.filter(Boolean).length; return [`${f}/4`, f === 4] }
    case 'decalage': return t.jetlag.offset === 0 || t.jetlag.read ? ['Noté', true] : ['À lire', false]
    case 'frais': { const s = settle(t).length; return [s ? `${s} virement${s > 1 ? 's' : ''}` : 'Quitte', s === 0] }
    default: return ['', true]
  }
}

export const TASKS: StatusKey[] = ['dates', 'budget', 'itineraire', 'bagages', 'formalites', 'decalage']

export interface Task { key: StatusKey; done: boolean }

export function tasks(t: Trip): Task[] {
  return TASKS.map((k) => ({ key: k, done: status(t, k)[1] }))
}

/** The first unfinished task, or "frais" once everything is ready. */
export function nextStep(t: Trip): StatusKey {
  return TASKS.find((k) => !status(t, k)[1]) ?? 'frais'
}

export interface Todo { kind: 'dates' | 'budget-max' | 'budget-ok' | 'itin-ok' | 'bags' | 'pay' | 'confirm'; text: string; href: string; amount?: number; to?: string; from?: string }

/** Euros this person still owes each friend, after repayments they already declared. */
export function stillOwed(t: Trip, pid: string) {
  const declared = (t.transfers ?? []).filter((x) => x.from === pid && x.status === 'declared')
  return settle(t).filter((x) => x.from === pid).map((x) => {
    const sent = declared.filter((d) => d.to === x.to).reduce((s, d) => s + d.amount, 0)
    return { to: x.to, amount: Math.round((x.amount - sent) * 100) / 100 }
  }).filter((x) => x.amount > 0.009)
}

/** The concrete list of things one traveller should do now (used by the app and by e-mail reminders). */
export function todoFor(t: Trip, pid: string): Todo[] {
  const out: Todo[] = []
  if (!t.dates.chosen) {
    if (t.dates.window && !hasAnswered(t, pid)) out.push({ kind: 'dates', text: 'Indiquer vos disponibilités sur le calendrier', href: '#dates' })
    else if (!t.dates.window && t.dates.options.some((o) => !o.votes[pid])) out.push({ kind: 'dates', text: 'Donner vos disponibilités pour les dates', href: '#dates' })
  }
  if (!(t.budget.max[pid] > 0)) out.push({ kind: 'budget-max', text: 'Indiquer votre budget maximum (il reste privé)', href: '#budget' })
  else if (!t.budget.agree.includes(pid)) out.push({ kind: 'budget-ok', text: 'Valider le budget', href: '#budget' })
  if (t.itin.steps.length && !t.itin.agree.includes(pid)) out.push({ kind: 'itin-ok', text: 'Valider l’itinéraire', href: '#itineraire' })
  const d = tripDates(t)
  const soon = d ? daysUntil(d.from) : 99
  if (soon <= 7 && soon >= -1) {
    const n = t.bags.filter((b) => (b.who === pid || b.who === 'all') && !b.done.includes(pid)).length
    if (n) out.push({ kind: 'bags', text: `Préparer ${n} affaire${n > 1 ? 's' : ''} pour le départ`, href: '#bagages' })
  }
  for (const o of stillOwed(t, pid)) out.push({ kind: 'pay', text: `Rembourser ${fmt(o.amount)} à ${personName(t, o.to)}`, href: '#frais', amount: o.amount, to: o.to })
  for (const x of (t.transfers ?? []).filter((x) => x.to === pid && x.status === 'declared')) {
    out.push({ kind: 'confirm', text: `Confirmer que ${personName(t, x.from)} vous a remboursé ${fmt(x.amount)}`, href: '#frais', amount: x.amount, from: x.from })
  }
  return out
}

/** What a given traveller still has to do. */
export function personTodo(t: Trip, pid: string) {
  return (
    (t.budget.agree.includes(pid) ? 0 : 1) +
    (t.itin.agree.includes(pid) ? 0 : 1) +
    t.bags.filter((b) => b.who === pid && !b.done.includes(pid)).length +
    t.dates.options.filter((o) => !o.votes[pid]).length +
    (t.budget.max[pid] > 0 ? 0 : 1)
  )
}

/* ---------- Example trip ---------- */

export function exampleTrip(): Trip {
  const now = Date.now()
  const start = addDaysISO(193)
  const s = parseISO(start)
  const end = addDaysISO(4, s)
  const jul = addDaysISO(21, s), julEnd = addDaysISO(4, parseISO(jul))
  const aug = addDaysISO(70, s), augEnd = addDaysISO(4, parseISO(aug))
  const A = 'ana', M = 'malik', S = 'sofia', J = 'jonas'
  // Calendar availability over the summer window (the 1st of the start month → end of the last option's month).
  const wFrom = toISO(new Date(s.getFullYear(), s.getMonth(), 1))
  const lastOpt = parseISO(augEnd)
  const wTo = toISO(new Date(lastOpt.getFullYear(), lastOpt.getMonth() + 1, 0))
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => addDaysISO(a + i, s))
  const fill = (base: Avail | null, rules: [number, number, Avail][]) => {
    const out: Record<string, Avail> = {}
    if (base) for (let d = parseISO(wFrom); d <= parseISO(wTo); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out[toISO(d)] = base
    for (const [a, b, v] of rules) for (const day of range(a, b)) out[day] = v
    return out
  }
  const avail: Record<string, Record<string, Avail>> = {
    [A]: fill('dispo', [[30, 40, 'non'], [70, 74, 'peut']]),
    [M]: fill('dispo', [[45, 55, 'non'], [70, 74, 'non']]),
    [S]: fill('dispo', [[21, 25, 'non'], [60, 63, 'non']]),
    [J]: fill(null, [[0, 4, 'peut'], [10, 20, 'dispo'], [21, 25, 'dispo'], [70, 74, 'dispo']]),
  }
  const bag = (cat: string, name: string, who: string, done: string[], note?: string): BagItem => ({ id: uid(), cat, name, who, done, note })
  const all = [A, M, S, J]
  return {
    name: 'Notre voyage',
    me: A,
    people: [{ id: A, name: 'Ana' }, { id: M, name: 'Malik' }, { id: S, name: 'Sofia' }, { id: J, name: 'Jonas' }],
    dates: {
      chosen: null,
      window: { from: wFrom, to: wTo },
      length: 5,
      avail,
      options: [
        { id: 'd1', from: start, to: end, by: A, votes: { [A]: 'dispo', [M]: 'dispo', [S]: 'dispo', [J]: 'peut' } },
        { id: 'd2', from: jul, to: julEnd, by: M, votes: { [A]: 'dispo', [M]: 'dispo', [S]: 'non', [J]: 'dispo' } },
        { id: 'd3', from: aug, to: augEnd, by: J, votes: { [A]: 'peut', [M]: 'non', [S]: 'dispo', [J]: 'dispo' } },
      ],
    },
    budget: { max: { [A]: 120, [M]: 100, [S]: 95, [J]: 110 }, level: 'confort', agree: [...all] },
    itin: {
      agree: [A, S],
      steps: [
        { id: uid(), title: 'Arrivée', note: 'Installation et dîner tous ensemble', by: A, likes: [A, M, S, J] },
        { id: uid(), title: 'Excursion à la journée', note: 'Départ à 9 h', by: M, likes: [M, S] },
        { id: uid(), title: 'Randonnée', note: 'Prévoir des chaussures de marche', by: S, likes: [S, A, J] },
        { id: uid(), title: 'Journée libre', note: 'Chacun fait ce qu’il veut', by: J, likes: [J] },
        { id: uid(), title: 'Départ', note: 'Libérer les chambres avant 11 h', by: A, likes: [A] },
      ],
    },
    bags: [
      bag('Documents', 'Passeports', A, [A]),
      bag('Documents', 'Cartes d’identité', 'all', [...all]),
      bag('Documents', 'Cartes bancaires', 'all', [...all]),
      bag('Documents', 'Billets et réservations', S, [S]),
      bag('Vêtements', 'Veste de pluie', 'all', [A, S], 'Pluie prévue le jour 2'),
      bag('Vêtements', 'Chaussures de marche', 'all', [A, S, J], 'Randonnée le jour 3'),
      bag('Vêtements', 'Casquette', 'all', [M, J]),
      bag('Vêtements', 'Maillot de bain', 'all', [...all]),
      bag('Vêtements', 'Pull pour le soir', 'all', [...all]),
      bag('Électronique', 'Adaptateurs de prise', M, [M]),
      bag('Électronique', 'Chargeurs', 'all', [...all]),
      bag('Électronique', 'Écouteurs', 'all', [...all]),
      bag('Électronique', 'Batterie externe', S, []),
      bag('En commun', 'Trousse de secours', J, []),
      bag('En commun', 'Sacs pour le linge sale', A, []),
      bag('En commun', 'Crème solaire', M, [M]),
      bag('En commun', 'Gel douche', S, [S]),
      bag('En commun', 'Jeu de cartes', J, [J]),
    ],
    formalites: [false, false, false, false],
    jetlag: { offset: 6, bedtime: 23 * 60, read: false },
    expenses: [
      { id: uid(), by: M, label: 'Location de voiture', amount: 150 },
      { id: uid(), by: S, label: 'Restaurant', amount: 58 },
      { id: uid(), by: J, label: 'Essence', amount: 45 },
      { id: uid(), by: J, label: 'Parking', amount: 35 },
      { id: uid(), by: A, label: 'Courses', amount: 32 },
    ],
    fx: { amount: 100, rate: 1.1, reverse: false },
    feed: [
      { id: uid(), who: S, text: 'a proposé « Randonnée » pour le jour 3', at: now - 20 * 60e3 },
      { id: uid(), who: M, text: 'a ajouté la dépense « Location de voiture » (150 €)', at: now - 3600e3 },
      { id: uid(), who: J, text: 'est d’accord avec le budget', at: now - 2 * 3600e3 },
      { id: uid(), who: A, text: 'a invité Malik, Sofia et Jonas', at: now - 30 * 3600e3 },
    ],
  }
}

/* ---------- Store (localStorage + share link) ---------- */

/** Fills any missing part of a trip (old saves, partial data) so the screens never break. */
export function normalizeTrip(raw: unknown): Trip {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<Trip>
  const base = exampleTrip()
  const people = Array.isArray(d.people) && d.people.length ? d.people : base.people
  const arr = <T,>(v: unknown, fallback: T[]): T[] => (Array.isArray(v) ? (v as T[]) : fallback)
  return {
    name: typeof d.name === 'string' ? d.name : 'Notre voyage',
    me: people.some((p) => p.id === d.me) ? (d.me as string) : people[0].id,
    people,
    dates: {
      options: arr(d.dates?.options, []),
      chosen: d.dates?.chosen ?? null,
      ...(d.dates?.window?.from && d.dates.window.to ? { window: { from: d.dates.window.from, to: d.dates.window.to } } : {}),
      ...(typeof d.dates?.length === 'number' ? { length: Math.min(30, Math.max(1, Math.round(d.dates.length))) } : {}),
      ...(d.dates?.avail && typeof d.dates.avail === 'object' ? { avail: d.dates.avail } : {}),
    },
    budget: { max: d.budget?.max ?? {}, level: d.budget?.level && d.budget.level in LEVELS ? d.budget.level : 'confort', agree: arr(d.budget?.agree, []) },
    itin: { steps: arr(d.itin?.steps, []), agree: arr(d.itin?.agree, []) },
    bags: arr(d.bags, []),
    formalites: Array.isArray(d.formalites) && d.formalites.length === 4 ? d.formalites : [false, false, false, false],
    jetlag: { ...base.jetlag, read: false, ...(d.jetlag ?? {}) },
    expenses: arr<Expense>(d.expenses, []).filter((e) => e && typeof e.amount === 'number' && typeof e.by === 'string'),
    fx: { ...base.fx, ...(d.fx ?? {}) },
    transfers: arr<Transfer>(d.transfers, []).filter((x) => x && typeof x.amount === 'number' && typeof x.from === 'string' && typeof x.to === 'string'),
    settings: d.settings && typeof d.settings === 'object' ? d.settings : {},
    savings: d.savings && typeof d.savings === 'object' ? d.savings : {},
    feed: arr<FeedItem>(d.feed, []).filter((f) => f && typeof f.text === 'string' && typeof f.at === 'number' && typeof f.who === 'string'),
  }
}

const KEY = 'wayfarer:trip:v1'

function encode(t: Trip) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(t))))
}
function decode(s: string): Trip | null {
  try {
    const t = JSON.parse(decodeURIComponent(escape(atob(s))))
    return t && Array.isArray(t.people) ? normalizeTrip(t) : null
  } catch {
    return null
  }
}

function load(): Trip {
  // Old-style link (?v=…, before compression): still opens.
  const q = new URLSearchParams(location.search).get('v')
  if (q) {
    const t = decode(q)
    history.replaceState(null, '', location.pathname + location.hash)
    if (t) return t
  }
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return normalizeTrip(JSON.parse(raw))
  } catch { /* ignore */ }
  return exampleTrip()
}

/* ---------- Share links: the whole trip, compressed, after the # (never sent to a server) ---------- */

const b64url = (bytes: Uint8Array) => {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const unb64url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}
const pipe = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer())

export async function shareLink(t: Trip, page: string) {
  const base = `${location.origin}${location.pathname}`
  if (typeof CompressionStream === 'undefined') return `${base}?v=${encodeURIComponent(encode(t))}#${page}`
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(t)), new CompressionStream('deflate-raw'))
  return `${base}#z=${b64url(packed)}&p=${encodeURIComponent(page)}`
}

/** 'ok' / 'bad' when this visit came from a share link, read once by the app to show a message. */
export let sharedLinkStatus: 'none' | 'ok' | 'bad' = 'none'

/** Runs before the first render: unpacks a share link into this browser's trip. */
export async function openSharedLink() {
  const fromOld = new URLSearchParams(location.search).has('v')
  const m = location.hash.match(/^#z=([A-Za-z0-9_-]+)(?:&p=([^&]*))?/)
  if (!m && !fromOld) return
  // A shared link always opens the trip it carries, not a cloud trip left open in this browser.
  const openHere = () => localStorage.setItem(SRC_KEY, JSON.stringify({ kind: 'local' }))
  if (!m) { openHere(); sharedLinkStatus = 'ok'; return }
  const page = decodeURIComponent(m[2] || 'tableau')
  try {
    const json = new TextDecoder().decode(await pipe(unb64url(m[1]), new DecompressionStream('deflate-raw')))
    const t = JSON.parse(json)
    if (!t || !Array.isArray(t.people)) throw new Error('bad trip')
    localStorage.setItem(KEY, JSON.stringify(normalizeTrip(t)))
    openHere()
    sharedLinkStatus = 'ok'
    history.replaceState(null, '', `${location.pathname}${location.search}#${page}`)
  } catch {
    sharedLinkStatus = 'bad'
    history.replaceState(null, '', `${location.pathname}${location.search}#accueil`)
  }
}

export type Update = (fn: (t: Trip) => Trip, log?: string) => void

/** Where the open trip lives: this browser only, or the shared database (Plus). */
export type Source = { kind: 'local' } | { kind: 'cloud'; id: string }
export type SyncState = 'local' | 'loading' | 'saved' | 'saving' | 'readonly' | 'offline' | 'error'

const SRC_KEY = 'wayfarer:source:v1'
const loadSource = (): Source => {
  try {
    const s = JSON.parse(localStorage.getItem(SRC_KEY) || 'null')
    if (s?.kind === 'cloud' && s.id) return s
  } catch { /* ignore */ }
  return { kind: 'local' }
}

export function useTrip(userId: string | null) {
  const [source, setSourceState] = useState<Source>(loadSource)
  const [trip, setTrip] = useState<Trip>(load)
  const [sync, setSync] = useState<SyncState>('local')
  const [plus, setPlus] = useState(false)
  // Bumped when the open trip is swapped (reset, switch) so pages drop half-typed form state.
  const [version, setVersion] = useState(0)

  const localRef = useRef<Trip>(trip) // the browser-only trip, kept while a cloud trip is open
  const server = useRef<{ data: Trip; version: number } | null>(null)
  const meRef = useRef<string>('')
  const queue = useRef<((t: Trip) => Trip)[]>([])
  const busy = useRef(false)
  const cloudId = source.kind === 'cloud' ? source.id : null

  const setSource = useCallback((s: Source) => {
    setSourceState(s)
    try { localStorage.setItem(SRC_KEY, JSON.stringify(s)) } catch { /* ignore */ }
  }, [])

  // Persist the local trip.
  useEffect(() => {
    if (source.kind !== 'local') return
    localRef.current = trip
    try { localStorage.setItem(KEY, JSON.stringify(trip)) } catch { /* quota */ }
  }, [trip, source.kind])

  // Open a cloud trip: load it, learn who I am in it, then follow its changes live.
  useEffect(() => {
    if (!cloudId) { setSync('local'); return }
    if (!sb || !userId) { setSync('offline'); return }
    const db = sb
    let live = true
    setSync('loading')
    ;(async () => {
      const [{ data: row, error }, { data: mem }, { data: isPlus }] = await Promise.all([
        db.from('trips').select('data, version').eq('id', cloudId).maybeSingle(),
        db.from('trip_members').select('person_id').eq('trip_id', cloudId).eq('user_id', userId).maybeSingle(),
        db.rpc('trip_plus', { t: cloudId }),
      ])
      if (!live) return
      if (error || !row) {
        setSync('error')
        setSource({ kind: 'local' })
        setTrip(localRef.current)
        setVersion((v) => v + 1)
        return
      }
      const data = normalizeTrip(row.data)
      meRef.current = mem?.person_id && data.people.some((p) => p.id === mem.person_id) ? mem.person_id : data.people[0]?.id ?? ''
      server.current = { data, version: row.version }
      setTrip({ ...data, me: meRef.current })
      setPlus(!!isPlus)
      setSync(isPlus ? 'saved' : 'readonly')
      setVersion((v) => v + 1)
    })()
    const channel = db
      .channel(`trip-${cloudId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'trips', filter: `id=eq.${cloudId}` }, (msg) => {
        const n = msg.new as { data: Trip; version: number }
        if (!server.current || n.version <= server.current.version) return
        server.current = { data: normalizeTrip(n.data), version: n.version }
        if (!busy.current) setTrip({ ...server.current.data, me: meRef.current })
        db.rpc('trip_plus', { t: cloudId }).then(({ data }) => { setPlus(!!data); setSync(data ? 'saved' : 'readonly') })
      })
      .subscribe()
    return () => { live = false; db.removeChannel(channel) }
  }, [cloudId, userId, setSource])

  // Save queued edits with optimistic concurrency: on conflict, re-apply them on the newest version.
  const flush = useCallback(async () => {
    if (busy.current || !sb || !cloudId || !server.current) return
    const db = sb
    busy.current = true
    setSync('saving')
    try {
      while (queue.current.length) {
        const fns = queue.current.splice(0)
        for (let attempt = 0; ; attempt++) {
          const base: { data: Trip; version: number } = server.current!
          const next: Trip = fns.reduce((t: Trip, f) => f(t), { ...base.data, me: meRef.current })
          const { data, error } = await db
            .from('trips')
            .update({ data: next, name: next.name.trim() || 'Notre voyage' })
            .eq('id', cloudId)
            .eq('version', base.version)
            .select('version')
            .maybeSingle()
          if (error) throw error
          if (data) { server.current = { data: next, version: data.version }; break }
          // Someone saved first (or writing is no longer allowed): refetch and try again on top.
          if (attempt === 3) throw new Error('conflict')
          const fresh = await db.from('trips').select('data, version').eq('id', cloudId).single()
          if (fresh.error) throw fresh.error
          server.current = { data: normalizeTrip(fresh.data.data), version: fresh.data.version }
        }
      }
      setTrip({ ...server.current!.data, me: meRef.current })
      setSync('saved')
    } catch {
      // Not Plus any more, or offline: show the server copy and stop writing.
      queue.current = []
      const ok = await db.rpc('trip_plus', { t: cloudId })
      setPlus(!!ok.data)
      setSync(ok.data ? 'error' : 'readonly')
      if (server.current) setTrip({ ...server.current.data, me: meRef.current })
    } finally {
      busy.current = false
    }
  }, [cloudId])

  const update: Update = useCallback((fn, log) => {
    const withLog = (t: Trip) => {
      const n = fn(t)
      return log ? { ...n, feed: [{ id: uid(), who: n.me, text: log, at: Date.now() }, ...n.feed].slice(0, 30) } : n
    }
    if (!cloudId) { setTrip(withLog); return }
    if (sync === 'readonly' || sync === 'loading') return
    setTrip((t) => {
      const n = withLog(t)
      // "Vous êtes" is personal: it is saved on my membership, never imposed on the group.
      if (n.me !== meRef.current && sb && userId) {
        meRef.current = n.me
        sb.from('trip_members').update({ person_id: n.me }).eq('trip_id', cloudId).eq('user_id', userId).then(() => {})
      }
      return n
    })
    queue.current.push(withLog)
    void flush()
  }, [cloudId, sync, userId, flush])

  const reset = useCallback(() => {
    if (cloudId) return
    setTrip(exampleTrip())
    setVersion((v) => v + 1)
  }, [cloudId])

  /** Back to the browser-only trip. */
  const openLocal = useCallback(() => {
    setSource({ kind: 'local' })
    setTrip(localRef.current)
    setVersion((v) => v + 1)
  }, [setSource])

  /** Open a shared trip by id. */
  const openCloud = useCallback((id: string) => setSource({ kind: 'cloud', id }), [setSource])

  return { trip, update, reset, version, source, sync, plus, openLocal, openCloud }
}
