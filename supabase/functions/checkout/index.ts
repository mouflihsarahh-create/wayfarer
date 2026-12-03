// Starts a Stripe Checkout: a Plus subscription (monthly / yearly) or a one-off trip pass.
import { PRICES, admin, asCaller, cors, json, paymentsClosed, paymentsReady, safeReturn, stripe, type Kind } from '../_shared/common.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  if (!paymentsReady()) return paymentsClosed()
  try {
    const caller = asCaller(req)
    const { data: { user } } = await caller.auth.getUser()
    if (!user) return json({ error: 'Connectez-vous pour continuer.' }, 401)

    const body = await req.json().catch(() => ({}))
    const kind = body.kind as Kind
    if (!(kind in PRICES)) return json({ error: 'Offre inconnue.' }, 400)
    const back = safeReturn(body.returnUrl)

    // A pass is bought for one trip the caller belongs to (RLS checks membership).
    let tripId: string | null = null
    if (kind === 'pass') {
      tripId = String(body.tripId ?? '')
      const { data: trip } = await caller.from('trips').select('id').eq('id', tripId).maybeSingle()
      if (!trip) return json({ error: 'Voyage introuvable.' }, 404)
    }

    const s = stripe()
    const db = admin()
    // Reuse the Stripe customer so subscriptions and the billing portal line up.
    const { data: sub } = await db.from('subscriptions').select('stripe_customer_id, status').eq('user_id', user.id).maybeSingle()
    if (kind !== 'pass' && sub && ['active', 'trialing'].includes(sub.status)) {
      return json({ error: 'Vous êtes déjà abonné à Wayfarer Plus.' }, 409)
    }

    const success = new URL(back); success.searchParams.set('paiement', 'ok')
    const cancel = new URL(back); cancel.searchParams.set('paiement', 'annule')
    const p = PRICES[kind]
    const session = await s.checkout.sessions.create({
      mode: kind === 'pass' ? 'payment' : 'subscription',
      ...(sub?.stripe_customer_id ? { customer: sub.stripe_customer_id } : { customer_email: user.email }),
      client_reference_id: user.id,
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'eur',
          unit_amount: p.amount,
          product_data: { name: p.label },
          ...('interval' in p ? { recurring: { interval: p.interval } } : {}),
        },
      }],
      metadata: { user_id: user.id, kind, trip_id: tripId ?? '' },
      ...(kind === 'pass' ? {} : { subscription_data: { metadata: { user_id: user.id, kind } } }),
      allow_promotion_codes: true,
      locale: 'fr',
      success_url: success.toString(),
      cancel_url: cancel.toString(),
    })
    return json({ url: session.url })
  } catch (e) {
    console.error('checkout', e)
    return json({ error: 'Le paiement n’a pas pu démarrer. Réessayez.' }, 500)
  }
})
