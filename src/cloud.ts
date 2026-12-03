import { createClient, type Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'

/* ---------- Client ---------- */

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

/** null when the app runs without a backend (everything stays local). */
export const sb = url && key ? createClient(url, key, { auth: { persistSession: true, detectSessionInUrl: true } }) : null

export type Kind = 'monthly' | 'yearly' | 'pass'
export const OFFERS: Record<Kind, { price: string; label: string; per: string }> = {
  monthly: { price: '3,99 €', label: 'Plus mensuel', per: 'par mois' },
  yearly: { price: '29 €', label: 'Plus annuel', per: 'par an, soit 2,42 € par mois' },
  pass: { price: '6,99 €', label: 'Pass voyage', per: 'une fois, pour un voyage' },
}

/* ---------- Session ---------- */

export function useSession() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(!sb)
  useEffect(() => {
    if (!sb) return
    sb.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  return { session, user: session?.user ?? null, ready }
}

const frErrors: [RegExp, string][] = [
  [/invalid login credentials/i, 'E-mail ou mot de passe incorrect.'],
  [/email not confirmed/i, 'Confirmez d’abord votre adresse e-mail (lien reçu par e-mail).'],
  [/already registered|already exists/i, 'Un compte existe déjà avec cet e-mail. Connectez-vous.'],
  [/password should be at least/i, 'Le mot de passe doit contenir au moins 6 caractères.'],
  [/email rate limit/i, 'Trop d’e-mails envoyés par Wayfarer en ce moment. Votre compte n’est pas encore créé : réessayez dans une heure.'],
  [/rate limit|too many/i, 'Trop de tentatives. Réessayez dans quelques minutes.'],
  [/free plan: one unpaid trip/i, 'Sans abonnement, un seul voyage en attente de paiement à la fois.'],
  [/invalid or expired invite/i, 'Ce lien d’invitation n’est plus valable. Demandez-en un nouveau.'],
  [/sign in first/i, 'Connectez-vous pour continuer.'],
]
export function fr(e: unknown) {
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  return frErrors.find(([r]) => r.test(m))?.[1] ?? 'Une erreur est survenue. Réessayez.'
}

const need = () => { if (!sb) throw new Error('backend not configured'); return sb }
const back = () => `${location.origin}${location.pathname}`

export async function signUp(email: string, password: string, name: string) {
  const { data, error } = await need().auth.signUp({ email, password, options: { data: { display_name: name }, emailRedirectTo: back() } })
  if (error) throw error
  return { needsConfirm: !data.session }
}
export async function signIn(email: string, password: string) {
  const { error } = await need().auth.signInWithPassword({ email, password })
  if (error) throw error
}
export async function sendMagicLink(email: string) {
  const { error } = await need().auth.signInWithOtp({ email, options: { emailRedirectTo: back() } })
  if (error) throw error
}
export const signOut = () => need().auth.signOut()

/* ---------- Plus status ---------- */

export interface PlusStatus { subscribed: boolean; plan: 'monthly' | 'yearly' | null; until: string | null }

export function usePlus(userId: string | null, refreshKey = 0) {
  const [st, setSt] = useState<PlusStatus>({ subscribed: false, plan: null, until: null })
  useEffect(() => {
    if (!sb || !userId) { setSt({ subscribed: false, plan: null, until: null }); return }
    let live = true
    sb.rpc('my_plus_status').single<{ subscribed: boolean; plan: 'monthly' | 'yearly' | null; current_period_end: string | null }>()
      .then(({ data }) => { if (live && data) setSt({ subscribed: data.subscribed, plan: data.plan, until: data.current_period_end }) })
    return () => { live = false }
  }, [userId, refreshKey])
  return st
}

/* ---------- Payments ---------- */

async function callFn(name: string, body: object) {
  const { data, error } = await need().functions.invoke(name, { body })
  if (error) {
    let msg = 'Le service de paiement ne répond pas. Réessayez.'
    try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg } catch { /* keep */ }
    throw new Error(msg)
  }
  return data as { url?: string; error?: string }
}

/** Sends the browser to Stripe Checkout. */
export async function startCheckout(kind: Kind, tripId?: string, beforeRedirect?: () => void) {
  const r = await callFn('checkout', { kind, tripId, returnUrl: location.href.split('?')[0] })
  if (!r.url) throw new Error(r.error ?? 'Paiement indisponible.')
  beforeRedirect?.()
  location.assign(r.url)
}
export async function openBillingPortal() {
  const r = await callFn('billing-portal', { returnUrl: location.href.split('?')[0] })
  if (!r.url) throw new Error(r.error ?? 'Portail indisponible.')
  location.assign(r.url)
}

/* ---------- Trips in the cloud ---------- */

export interface CloudTripRow { id: string; name: string; owner_id: string; plus_until: string | null; updated_at: string; version: number }

export async function listMyTrips(): Promise<CloudTripRow[]> {
  const { data, error } = await need().from('trips').select('id, name, owner_id, plus_until, updated_at, version').order('updated_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

export async function createCloudTrip(name: string, data: unknown): Promise<string> {
  const { data: id, error } = await need().rpc('create_trip', { trip_name: name, trip_data: data })
  if (error) throw error
  return id as string
}

export async function deleteCloudTrip(id: string) {
  const { error } = await need().from('trips').delete().eq('id', id)
  if (error) throw error
}

export async function makeInvite(tripId: string) {
  const { data, error } = await need().rpc('create_invite', { t: tripId })
  if (error) throw error
  return `${back()}?rejoindre=${data}`
}

export async function joinWithCode(code: string): Promise<string> {
  const { data, error } = await need().rpc('join_trip', { invite_code: code })
  if (error) throw error
  return data as string
}

export async function tripIsPlus(tripId: string) {
  const { data } = await need().rpc('trip_plus', { t: tripId })
  return !!data
}

/* ---------- Receipts ---------- */

export async function uploadReceipt(tripId: string, file: File) {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
  const path = `${tripId}/${crypto.randomUUID()}.${ext}`
  const { error } = await need().storage.from('receipts').upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw error
  return path
}
export async function receiptUrl(path: string) {
  const { data, error } = await need().storage.from('receipts').createSignedUrl(path, 300)
  if (error) throw error
  return data.signedUrl
}

/* ---------- Live exchange rates (ECB, via Frankfurter, no key) ---------- */

export async function liveRates(base = 'EUR'): Promise<{ date: string; rates: Record<string, number> }> {
  const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}`)
  if (!r.ok) throw new Error('rates')
  return r.json()
}

/* ---------- Reminders ---------- */

/** Asks Wayfarer to e-mail one traveller their to-do list now. Returns a short status for the button. */
export async function nudge(tripId: string, personId: string): Promise<string> {
  const r = (await callFn('reminders', { mode: 'nudge', tripId, personId })) as { sent?: number; reason?: string }
  if (r.sent) return 'Relancé ✓'
  if (r.reason === 'no-account') return 'Pas de compte'
  if (r.reason === 'recent') return 'Déjà relancé'
  if (r.reason === 'nothing') return 'Rien à faire'
  if (r.reason === 'opted-out') return 'Relances désactivées'
  return 'E-mail pas encore activé'
}

export async function setEmailReminders(on: boolean) {
  const { data: { user } } = await need().auth.getUser()
  if (!user) throw new Error('sign in first')
  const { error } = await need().from('profiles').update({ email_reminders: on }).eq('id', user.id)
  if (error) throw error
}
export async function getEmailReminders(): Promise<boolean> {
  const { data: { user } } = await need().auth.getUser()
  if (!user) return true
  const { data } = await need().from('profiles').select('email_reminders').eq('id', user.id).maybeSingle()
  return data?.email_reminders ?? true
}

/* ---------- Savings plan (amounts private to each person) ---------- */

export interface MySavings { target: number; saved: number; payday: number; deadline: string; started_at: string }
export type SavingState = 'none' | 'ready' | 'ontrack' | 'behind'

export async function getMySavings(tripId: string): Promise<MySavings | null> {
  const { data, error } = await need().from('savings').select('target, saved, payday, deadline, started_at').eq('trip_id', tripId).maybeSingle()
  if (error) throw error
  return data ? { ...data, target: Number(data.target), saved: Number(data.saved) } : null
}

export async function saveMySavings(tripId: string, v: { target: number; saved: number; payday: number; deadline: string }, exists: boolean) {
  const row = { ...v, updated_at: new Date().toISOString() }
  const q = exists
    ? need().from('savings').update(row).eq('trip_id', tripId).select('started_at').single()
    : need().from('savings').insert({ trip_id: tripId, ...v }).select('started_at').single()
  const { error } = await q
  if (error) throw error
}

export async function groupSavings(tripId: string): Promise<Record<string, SavingState>> {
  const { data, error } = await need().rpc('savings_progress', { t: tripId })
  if (error) throw error
  return Object.fromEntries(((data ?? []) as { person_id: string; state: SavingState }[]).map((r) => [r.person_id, r.state]))
}
