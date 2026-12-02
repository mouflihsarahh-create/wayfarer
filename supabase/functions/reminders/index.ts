// Wayfarer reminds people so the organiser does not have to.
//  - mode "daily": called by the scheduler (x-cron-token), e-mails every member of every Plus trip
//    that still has something to do, at most once every 2 days per trip (payday savings reminders excepted).
//  - mode "nudge": called by a member ("Relancer"), e-mails one friend now, at most once a day.
// Deployed without JWT check: it authenticates the cron token or the caller's session itself.
import { admin, asCaller, cors, json } from '../_shared/common.ts'

type Avail = 'dispo' | 'peut' | 'non'
interface Trip {
  name: string
  people: { id: string; name: string }[]
  dates: {
    options: { id: string; from: string; to: string; votes: Record<string, Avail> }[]
    chosen: string | null
    window?: { from: string; to: string }
    avail?: Record<string, Record<string, Avail>>
  }
  budget: { max: Record<string, number>; level: string; agree: string[] }
  itin: { steps: unknown[]; agree: string[] }
  bags: { who: string; done: string[] }[]
  expenses: { by: string; amount: number }[]
  transfers?: { from: string; to: string; amount: number; status: string }[]
  settings?: { reminders?: boolean }
}

const DAY = 86_400_000
const cents = (n: number) => Math.round(n * 100)
const eur = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2 }).format(n)
const name = (t: Trip, id: string) => t.people.find((p) => p.id === id)?.name ?? '?'

/* ---- Same rules as the app (src/state.ts: balances, settle, stillOwed, todoFor) ---- */

function settle(t: Trip) {
  const n = t.people.length
  const total = t.expenses.reduce((s, e) => s + cents(e.amount), 0)
  const base = n ? Math.floor(total / n) : 0
  const extra = n ? total - base * n : 0
  const moved = (id: string) => (t.transfers ?? []).filter((x) => x.status === 'confirmed')
    .reduce((s, x) => s + (x.from === id ? cents(x.amount) : 0) - (x.to === id ? cents(x.amount) : 0), 0)
  const rows = t.people.map((p, i) => ({ id: p.id, c: t.expenses.filter((e) => e.by === p.id).reduce((s, e) => s + cents(e.amount), 0) - (base + (i < extra ? 1 : 0)) + moved(p.id) }))
  const debt = rows.filter((r) => r.c < 0).map((r) => ({ id: r.id, c: -r.c })).sort((a, b) => b.c - a.c)
  const cred = rows.filter((r) => r.c > 0).sort((a, b) => b.c - a.c)
  const out: { from: string; to: string; amount: number }[] = []
  let i = 0, j = 0
  while (i < debt.length && j < cred.length) {
    const x = Math.min(debt[i].c, cred[j].c)
    out.push({ from: debt[i].id, to: cred[j].id, amount: x / 100 })
    debt[i].c -= x; cred[j].c -= x
    if (debt[i].c === 0) i++
    if (cred[j].c === 0) j++
  }
  return out
}

function todoFor(t: Trip, pid: string): string[] {
  const out: string[] = []
  if (!t.dates?.chosen) {
    const w = t.dates?.window
    const answered = !!w && Object.keys(t.dates?.avail?.[pid] ?? {}).some((d) => d >= w.from && d <= w.to)
    if (w && !answered) out.push('Indiquer vos disponibilités sur le calendrier (30 secondes)')
    else if (!w && t.dates?.options?.some((o) => !o.votes?.[pid])) out.push('Donner vos disponibilités pour les dates')
  }
  if (!(t.budget?.max?.[pid] > 0)) out.push('Indiquer votre budget maximum (il reste privé)')
  else if (!t.budget?.agree?.includes(pid)) out.push('Valider le budget')
  if (t.itin?.steps?.length && !t.itin.agree?.includes(pid)) out.push('Valider l’itinéraire')
  const opt = t.dates?.options?.find((o) => o.id === t.dates.chosen) ?? t.dates?.options?.[0]
  if (opt) {
    const until = Math.round((Date.parse(opt.from) - Date.now()) / DAY)
    if (until <= 7 && until >= -1) {
      const n = (t.bags ?? []).filter((b) => (b.who === pid || b.who === 'all') && !b.done?.includes(pid)).length
      if (n) out.push(`Préparer ${n} affaire${n > 1 ? 's' : ''} pour le départ (départ ${until <= 0 ? 'aujourd’hui' : `dans ${until} jour${until > 1 ? 's' : ''}`})`)
    }
  }
  const declared = (t.transfers ?? []).filter((x) => x.from === pid && x.status === 'declared')
  for (const x of settle(t).filter((x) => x.from === pid)) {
    const left = x.amount - declared.filter((d) => d.to === x.to).reduce((s, d) => s + d.amount, 0)
    if (left > 0.009) out.push(`Rembourser ${eur(left)} à ${name(t, x.to)}`)
  }
  for (const x of (t.transfers ?? []).filter((x) => x.to === pid && x.status === 'declared')) out.push(`Confirmer que ${name(t, x.from)} vous a remboursé ${eur(x.amount)}`)
  return out
}

/* ---- E-mail ---- */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

function emailHtml(trip: Trip, who: string, items: string[], from: string | null, app: string) {
  const intro = from ? `${esc(from)} vous fait signe : il reste quelques petites choses pour <b>${esc(trip.name || 'votre voyage')}</b>.` : `Il reste quelques petites choses pour <b>${esc(trip.name || 'votre voyage')}</b>.`
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#fff;font-family:Inter,Arial,sans-serif;color:#111">
<div style="background:#F03C24;padding:28px 24px"><div style="font:900 34px/1 Arial,sans-serif;letter-spacing:-1px">${esc(trip.name || 'Notre voyage')}.</div><div style="margin-top:8px;font-weight:600">Bonjour ${esc(who)},</div></div>
<div style="padding:24px;max-width:560px"><p style="margin:0 0 16px">${intro}</p>
<ul style="padding-left:18px;margin:0 0 22px">${items.map((i) => `<li style="margin:6px 0">${esc(i)}</li>`).join('')}</ul>
<a href="${app}#tableau" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:999px">Ouvrir le voyage</a>
<p style="margin:28px 0 0;font-size:12px;color:#555">Vous recevez ce rappel car vous participez à ce voyage sur Wayfarer. <a href="${app}#compte" style="color:#555">Ne plus recevoir de relances</a>.</p></div></body></html>`
}

async function send(to: string, subject: string, html: string) {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) return 'not-configured'
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('REMINDER_FROM') ?? 'Wayfarer <onboarding@resend.dev>', to: [to], subject, html }),
  })
  if (!r.ok) { console.error('resend', r.status, await r.text()); return 'failed' }
  return 'sent'
}

const appUrl = () => (Deno.env.get('APP_URL') ?? (Deno.env.get('APP_ORIGINS') ?? 'http://localhost:5173').split(',')[0].trim()).replace(/\/$/, '') + '/'

/** Paydays left before the savings deadline (same rule as the app's paydaysLeft). */
function paydaysLeft(deadline: string, payday: number, now: Date) {
  const end = new Date(deadline + 'T00:00:00')
  let n = 0
  let d = new Date(now.getFullYear(), now.getMonth(), payday)
  if (d < new Date(now.getFullYear(), now.getMonth(), now.getDate())) d = new Date(now.getFullYear(), now.getMonth() + 1, payday)
  while (d <= end && n < 240) { n++; d = new Date(d.getFullYear(), d.getMonth() + 1, payday) }
  return Math.max(1, n)
}

/** On the person's payday: "put X € aside this month" (amount stays private: it goes only to them). */
async function savingsItem(db: ReturnType<typeof admin>, tripId: string, userId: string) {
  const { data: s } = await db.from('savings').select('target, saved, payday, deadline').eq('trip_id', tripId).eq('user_id', userId).maybeSingle()
  if (!s) return null
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }))
  const left = Number(s.target) - Number(s.saved)
  if (left <= 0 || now.getDate() !== s.payday || now > new Date(s.deadline + 'T23:59:59')) return null
  const monthly = Math.ceil(left / paydaysLeft(s.deadline, s.payday, now))
  return `C’est le jour de paie : mettre ${eur(monthly)} de côté pour le voyage (puis mettre à jour votre plan d’épargne)`
}

/** Sends one person's reminder for one trip if allowed. */
async function remindOne(db: ReturnType<typeof admin>, tripId: string, trip: Trip, userId: string, personId: string, kind: 'daily' | 'nudge', by: { id: string; name: string } | null) {
  const { data: prof } = await db.from('profiles').select('email_reminders').eq('id', userId).maybeSingle()
  if (prof && prof.email_reminders === false) return 'opted-out'
  const saving = kind === 'daily' ? await savingsItem(db, tripId, userId) : null
  // A payday reminder may go out even if another reminder was sent yesterday, but never twice the same day.
  const since = new Date(Date.now() - (saving ? 0.75 : kind === 'daily' ? 2 : 1) * DAY).toISOString()
  const { count } = await db.from('reminder_log').select('id', { count: 'exact', head: true })
    .eq('trip_id', tripId).eq('user_id', userId).gte('sent_at', since)
  if ((count ?? 0) > 0) return 'recent'
  const items = [...(saving ? [saving] : []), ...todoFor(trip, personId)]
  if (!items.length) return 'nothing'
  const { data: u } = await db.auth.admin.getUserById(userId)
  const email = u?.user?.email
  if (!email) return 'no-account'
  const who = name(trip, personId)
  const subject = by ? `${by.name} vous fait signe pour ${trip.name || 'le voyage'}` : `${items.length} chose${items.length > 1 ? 's' : ''} à faire pour ${trip.name || 'le voyage'}`
  const res = await send(email, subject, emailHtml(trip, who, items, by?.name ?? null, appUrl()))
  if (res === 'sent') await db.from('reminder_log').insert({ trip_id: tripId, user_id: userId, kind, sent_by: by?.id ?? null })
  return res
}

async function isPlus(db: ReturnType<typeof admin>, row: { plus_until: string | null; owner_id: string }) {
  if (row.plus_until && Date.parse(row.plus_until) > Date.now()) return true
  const { data } = await db.from('subscriptions').select('status, current_period_end').eq('user_id', row.owner_id).maybeSingle()
  return !!data && ['active', 'trialing'].includes(data.status) && (!data.current_period_end || Date.parse(data.current_period_end) > Date.now())
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const db = admin()
  const body = await req.json().catch(() => ({}))
  try {
    /* ---- Daily run (scheduler) ---- */
    if (body.mode === 'daily') {
      const token = req.headers.get('x-cron-token') ?? ''
      const { data: ok } = await db.rpc('verify_cron_token', { t: token })
      if (!ok) return json({ error: 'forbidden' }, 403)
      const { data: trips } = await db.from('trips').select('id, data, plus_until, owner_id')
      let sent = 0, skipped = 0
      for (const t of trips ?? []) {
        const trip = t.data as Trip
        if (trip?.settings?.reminders === false || !(await isPlus(db, t))) continue
        const { data: members } = await db.from('trip_members').select('user_id, person_id').eq('trip_id', t.id)
        for (const m of members ?? []) {
          if (!m.person_id) continue
          const r = await remindOne(db, t.id, trip, m.user_id, m.person_id, 'daily', null)
          if (r === 'sent') sent++; else skipped++
        }
      }
      return json({ sent, skipped })
    }

    /* ---- Nudge one friend (a member pressed "Relancer") ---- */
    if (body.mode === 'nudge') {
      const { data: { user } } = await asCaller(req).auth.getUser()
      if (!user) return json({ error: 'Connectez-vous pour continuer.' }, 401)
      const tripId = String(body.tripId ?? ''), personId = String(body.personId ?? '')
      const { data: me } = await db.from('trip_members').select('person_id').eq('trip_id', tripId).eq('user_id', user.id).maybeSingle()
      if (!me) return json({ error: 'Vous ne participez pas à ce voyage.' }, 403)
      const { data: t } = await db.from('trips').select('id, data, plus_until, owner_id').eq('id', tripId).maybeSingle()
      if (!t || !(await isPlus(db, t))) return json({ error: 'Les relances font partie de Wayfarer Plus.' }, 402)
      const trip = t.data as Trip
      const { data: target } = await db.from('trip_members').select('user_id').eq('trip_id', tripId).eq('person_id', personId).maybeSingle()
      if (!target) return json({ sent: 0, reason: 'no-account' })
      if (target.user_id === user.id) return json({ sent: 0, reason: 'nothing' })
      const r = await remindOne(db, tripId, trip, target.user_id, personId, 'nudge', { id: user.id, name: name(trip, me.person_id ?? '') !== '?' ? name(trip, me.person_id!) : 'Un ami' })
      return json(r === 'sent' ? { sent: 1 } : { sent: 0, reason: r })
    }
    return json({ error: 'mode' }, 400)
  } catch (e) {
    console.error('reminders', e)
    return json({ error: 'Le rappel n’a pas pu être envoyé.' }, 500)
  }
})
