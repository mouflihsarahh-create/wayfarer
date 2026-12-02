// Stripe → Wayfarer. The only place that grants or removes Plus.
// Deployed without JWT check: Stripe authenticates with its signature instead.
import Stripe from 'npm:stripe@17.7.0'
import { admin, stripe } from '../_shared/common.ts'

const crypto = Stripe.createSubtleCryptoProvider()
const DAY = 86_400_000

/** A pass covers the trip until 30 days after its last day, and at least 60 days from today. */
function passUntil(data: unknown): Date {
  const min = Date.now() + 60 * DAY
  try {
    // deno-lint-ignore no-explicit-any
    const d = (data as any)?.dates
    const opt = d?.options?.find((o: { id: string }) => o.id === d.chosen) ?? d?.options?.[0]
    const end = opt?.to ? Date.parse(opt.to) + 30 * DAY : 0
    return new Date(Math.max(min, end))
  } catch {
    return new Date(min)
  }
}

// deno-lint-ignore no-explicit-any
function periodEnd(sub: any): string | null {
  const ts = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end
  return ts ? new Date(ts * 1000).toISOString() : null
}

async function saveSubscription(sub: Stripe.Subscription, userId?: string) {
  const db = admin()
  const uid = userId ?? sub.metadata?.user_id
  if (!uid) return
  const interval = sub.items.data[0]?.price?.recurring?.interval
  await db.from('subscriptions').upsert({
    user_id: uid,
    plan: interval === 'year' ? 'yearly' : 'monthly',
    status: sub.status,
    stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    stripe_subscription_id: sub.id,
    current_period_end: periodEnd(sub),
    updated_at: new Date().toISOString(),
  })
}

Deno.serve(async (req) => {
  const sig = req.headers.get('Stripe-Signature')
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET')
  if (!sig || !secret) return new Response('missing signature', { status: 400 })
  const raw = await req.text()
  let event: Stripe.Event
  try {
    event = await stripe().webhooks.constructEventAsync(raw, sig, secret, undefined, crypto)
  } catch (e) {
    console.error('bad signature', e)
    return new Response('bad signature', { status: 400 })
  }

  const db = admin()
  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const s = event.data.object as Stripe.Checkout.Session
        if (s.payment_status !== 'paid' && s.mode === 'payment') break
        const uid = s.metadata?.user_id || s.client_reference_id || null
        const kind = (s.metadata?.kind ?? 'pass') as 'pass' | 'monthly' | 'yearly'
        const tripId = s.metadata?.trip_id || null
        // Log once (the session id is unique, so a retried webhook is a no-op).
        await db.from('payments').upsert({
          user_id: uid, trip_id: tripId, kind,
          amount_cents: s.amount_total ?? 0, currency: s.currency ?? 'eur', stripe_session_id: s.id,
        }, { onConflict: 'stripe_session_id', ignoreDuplicates: true })

        if (kind === 'pass' && tripId) {
          const { data: trip } = await db.from('trips').select('data, plus_until').eq('id', tripId).maybeSingle()
          if (trip) {
            const until = passUntil(trip.data)
            const current = trip.plus_until ? Date.parse(trip.plus_until) : 0
            if (until.getTime() > current) await db.from('trips').update({ plus_until: until.toISOString() }).eq('id', tripId)
          }
        } else if (s.subscription) {
          const sub = await stripe().subscriptions.retrieve(String(s.subscription))
          await saveSubscription(sub, uid ?? undefined)
        }
        break
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription
        let uid = sub.metadata?.user_id
        if (!uid) {
          const { data } = await db.from('subscriptions').select('user_id').eq('stripe_subscription_id', sub.id).maybeSingle()
          uid = data?.user_id
        }
        if (uid) await saveSubscription(sub, uid)
        break
      }
    }
  } catch (e) {
    console.error('webhook handling', event.type, e)
    return new Response('error', { status: 500 }) // Stripe retries
  }
  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } })
})
