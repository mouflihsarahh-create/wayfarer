// Opens Stripe's customer portal: change plan, update card, cancel, download invoices.
import { admin, asCaller, cors, json, paymentsClosed, paymentsReady, safeReturn, stripe } from '../_shared/common.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (!paymentsReady()) return paymentsClosed()
  try {
    const { data: { user } } = await asCaller(req).auth.getUser()
    if (!user) return json({ error: 'Connectez-vous pour continuer.' }, 401)
    const body = await req.json().catch(() => ({}))
    const { data: sub } = await admin().from('subscriptions').select('stripe_customer_id').eq('user_id', user.id).maybeSingle()
    if (!sub?.stripe_customer_id) return json({ error: 'Aucun abonnement à gérer.' }, 404)
    const portal = await stripe().billingPortal.sessions.create({
      customer: sub.stripe_customer_id,
      return_url: safeReturn(body.returnUrl).toString(),
      locale: 'fr',
    })
    return json({ url: portal.url })
  } catch (e) {
    console.error('billing-portal', e)
    return json({ error: 'Impossible d’ouvrir la gestion de l’abonnement.' }, 500)
  }
})
