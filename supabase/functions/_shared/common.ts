import Stripe from 'npm:stripe@17.7.0'
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'

/** Wayfarer Plus prices, in euro cents. One place to change them. */
export const PRICES = {
  monthly: { amount: 399, label: 'Wayfarer Plus, mensuel', interval: 'month' as const },
  yearly: { amount: 2900, label: 'Wayfarer Plus, annuel', interval: 'year' as const },
  pass: { amount: 699, label: 'Pass voyage Wayfarer Plus' },
}
export type Kind = keyof typeof PRICES

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/** False until the owner adds the Stripe secret key to the function secrets. */
export const paymentsReady = () => Boolean(Deno.env.get('STRIPE_SECRET_KEY'))
export const paymentsClosed = () =>
  json({ error: 'Le paiement en ligne n’est pas encore ouvert. Toutes les fonctions gratuites restent disponibles.' }, 503)

export function stripe() {
  const key = Deno.env.get('STRIPE_SECRET_KEY')
  if (!key) throw new Error('STRIPE_SECRET_KEY is not set')
  return new Stripe(key, { httpClient: Stripe.createFetchHttpClient() })
}

/** Service-role client: bypasses RLS, used only on the server for money-related writes. */
export const admin = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

/** Client acting as the signed-in caller, so RLS applies to what it reads. */
export const asCaller = (req: Request) =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })

/** Only send people back to our own site. */
export function safeReturn(url: unknown) {
  const allowed = (Deno.env.get('APP_ORIGINS') ?? 'http://localhost:5173').split(',').map((s) => s.trim())
  try {
    const u = new URL(String(url))
    if (allowed.includes(u.origin)) return u
  } catch { /* fall through */ }
  return new URL(allowed[0])
}
