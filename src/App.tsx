import { useEffect, useMemo, useState } from 'react'
import { useTrip, sharedLinkStatus, tripName, countdown, status, type Trip, type Update, type StatusKey } from './state'
import { Av, ConfirmHost, GROUPS, LogoMark, PageHeader, Pager, PathIcon, StepIcon, TOOLS, confirmBox, tool, type ToolKey } from './ui'
import Landing from './Landing'
import { Dashboard, Groupe, Dates, Budget, Itineraire, Bagages, Formalites, Decalage, Frais, Devises } from './pages'
import { useSession, usePlus, joinWithCode, fr } from './cloud'
import { Cloud, Compte, PlusPage, Suivi, SyncBadge, type CloudCtx } from './plus'
import { Epargne } from './savings'

const isTool = (h: string): h is ToolKey => TOOLS.some((t) => t.k === h)

function useRoute() {
  const get = () => location.hash.replace(/^#\/?/, '') || 'accueil'
  const [r, setR] = useState(get)
  useEffect(() => {
    const on = () => {
      const h = get()
      setR((prev) => {
        if (isTool(h)) { if (prev !== h) window.scrollTo({ top: 0, behavior: 'instant' }) }
        else if (h !== 'accueil') setTimeout(() => document.getElementById(h)?.scrollIntoView({ behavior: 'smooth' }), 30)
        else window.scrollTo({ top: 0, behavior: 'instant' })
        return h
      })
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return r
}

/** Reads and clears a one-shot query parameter (?rejoindre=…, ?paiement=…). */
function takeParam(name: string) {
  const q = new URLSearchParams(location.search)
  const v = q.get(name)
  if (v) {
    q.delete(name)
    const rest = q.toString()
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash)
  }
  return v
}

const JOIN_KEY = 'wayfarer:join'

export default function App() {
  const route = useRoute()
  const { user, ready } = useSession()
  const [plusTick, setPlusTick] = useState(0)
  const plus = usePlus(user?.id ?? null, plusTick)
  const { trip, update, reset, version, source, sync, plus: tripPlus, openLocal, openCloud } = useTrip(user?.id ?? null)
  const page = isTool(route) ? route : null
  const [notice, setNotice] = useState('')
  const ask = async () => {
    if (source.kind === 'cloud') {
      if (!(await confirmBox('Fermer ce voyage partagé et revenir au voyage de cet appareil ? Il reste enregistré dans Mon compte.', 'Fermer le voyage'))) return
      openLocal()
      setNotice('Voyage partagé fermé : vous êtes sur le voyage de cet appareil.')
    } else {
      if (!(await confirmBox('Revenir au voyage d’exemple ? Vos modifications seront remplacées.', 'Revenir à l’exemple'))) return
      reset()
      setNotice('Le voyage d’exemple est rechargé.')
    }
    location.hash = 'tableau'
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Deep links to #outils / #amis on first load.
  useEffect(() => {
    if (!page && route !== 'accueil') setTimeout(() => document.getElementById(route)?.scrollIntoView(), 50)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Back from Stripe: the webhook may take a few seconds, so refresh the status a few times.
  useEffect(() => {
    const p = takeParam('paiement')
    if (p === 'ok') {
      setNotice('Paiement reçu, merci ! Wayfarer Plus s’active dans quelques secondes.')
      let n = 0
      const id = setInterval(() => { setPlusTick((x) => x + 1); if (++n >= 5) clearInterval(id) }, 2500)
      return () => clearInterval(id)
    }
    if (p === 'annule') setNotice('Paiement annulé : rien n’a été débité.')
  }, [])

  // Opened from a friend's share link.
  useEffect(() => {
    if (sharedLinkStatus === 'ok') setNotice('Voici le voyage partagé par votre ami. Choisissez qui vous êtes dans le menu.')
    if (sharedLinkStatus === 'bad') setNotice('Ce lien de voyage est incomplet. Demandez à votre ami de le copier à nouveau.')
  }, [])

  // Invitation link: join once signed in.
  useEffect(() => {
    const code = takeParam('rejoindre')
    if (code) sessionStorage.setItem(JOIN_KEY, code)
  }, [])
  useEffect(() => {
    if (!ready) return
    const code = sessionStorage.getItem(JOIN_KEY)
    if (!code) return
    if (!user) { setNotice('Connectez-vous ou créez un compte pour rejoindre le voyage.'); location.hash = 'compte'; return }
    sessionStorage.removeItem(JOIN_KEY)
    joinWithCode(code)
      .then((id) => { openCloud(id); setNotice('Bienvenue dans le voyage ! Choisissez qui vous êtes dans le menu.'); location.hash = 'tableau' })
      .catch((e) => setNotice(fr(e)))
  }, [ready, user, openCloud])

  const ctx: CloudCtx = useMemo(() => ({
    user, ready, plus, source, sync, tripPlus, openLocal, openCloud, refresh: () => setPlusTick((x) => x + 1),
  }), [user, ready, plus, source, sync, tripPlus, openLocal, openCloud])

  return (
    <Cloud.Provider value={ctx}>
      <ConfirmHost />
      <header className="top g">
        <a className="logo" href="#accueil" aria-label="Wayfarer, accueil"><LogoMark />Wayfarer</a>
        <nav className="tnav" aria-label="Navigation principale">
          <a href="#accueil" aria-current={route === 'accueil' ? 'page' : undefined}>Accueil</a>
          <a href="#outils" aria-current={route === 'outils' ? 'page' : undefined}>Les outils</a>
          <a href="#amis" aria-current={route === 'amis' ? 'page' : undefined}>À plusieurs</a>
          <a href="#plus" aria-current={route === 'plus' ? 'page' : undefined}>Plus</a>
        </nav>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <a className="acct" href="#compte" aria-current={route === 'compte' ? 'page' : undefined}>{user ? 'Mon compte' : 'Se connecter'}</a>
          <a className="btn b-or" href="#tableau" style={{ minHeight: 42 }}>Ouvrir mon voyage</a>
        </div>
      </header>
      {notice && (
        <div className="notice g" role="status">
          <span>{notice}</span>
          <button className="ib sm" aria-label="Fermer" onClick={() => setNotice('')} style={{ color: 'inherit', opacity: 1 }}>×</button>
        </div>
      )}
      <main id="view">
        {page ? (
          <div className="shell">
            <Side trip={trip} update={update} page={page} onReset={ask} cloud={source.kind === 'cloud'} />
            <div>
              <PageHeader trip={trip} k={page} title={page === 'tableau' ? tripName(trip) : undefined} />
              <div className="pb g">
                <Page key={`${page}-${version}`} page={page} trip={trip} update={update} />
                <Pager k={page} />
              </div>
              <MobileTrip trip={trip} update={update} onReset={ask} cloud={source.kind === 'cloud'} />
            </div>
          </div>
        ) : (
          <Landing trip={trip} />
        )}
      </main>
    </Cloud.Provider>
  )
}

function Page({ page, trip, update }: { page: ToolKey; trip: Trip; update: Update }) {
  const p = { trip, update }
  switch (page) {
    case 'tableau': return <Dashboard {...p} />
    case 'groupe': return <Groupe {...p} />
    case 'dates': return <Dates {...p} />
    case 'budget': return <Budget {...p} />
    case 'itineraire': return <Itineraire {...p} />
    case 'bagages': return <Bagages {...p} />
    case 'formalites': return <Formalites {...p} />
    case 'decalage': return <Decalage {...p} />
    case 'frais': return <Frais {...p} />
    case 'suivi': return <Suivi {...p} />
    case 'epargne': return <Epargne {...p} />
    case 'devises': return <Devises {...p} />
    case 'compte': return <Compte {...p} />
    case 'plus': return <PlusPage />
  }
}

function TripCard({ trip, update, id }: { trip: Trip; update: Update; id: string }) {
  return (
    <div className="trip">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: 'rgba(255,255,255,.65)' }}>
        Voyage en cours<a href="#groupe" style={{ color: '#fff', fontWeight: 700 }}>Modifier</a>
      </div>
      <div style={{ fontFamily: '"Inter Tight"', fontWeight: 800, fontSize: 19, margin: '2px 0 8px' }}>{tripName(trip)}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span style={{ display: 'flex' }}>{trip.people.map((p) => <span key={p.id} style={{ marginRight: -8 }}><Av trip={trip} id={p.id} /></span>)}</span>
        <span className="pill" style={{ background: 'var(--or)', color: 'var(--ink)' }}>{countdown(trip)}</span>
      </div>
      <div style={{ marginTop: 8 }}><SyncBadge /></div>
      <label htmlFor={id} style={{ display: 'block', fontSize: 13, color: 'rgba(255,255,255,.65)', margin: '12px 0 4px' }}>Vous êtes</label>
      <select id={id} className="mesel" value={trip.me} onChange={(e) => update((t) => ({ ...t, me: e.target.value }))}>
        {trip.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  )
}

function Side({ trip, update, page, onReset, cloud }: { trip: Trip; update: Update; page: ToolKey; onReset: () => void; cloud: boolean }) {
  useEffect(() => {
    // On phones the rail is a horizontal strip: keep the current tool in view.
    document.querySelector('.side [aria-current="page"]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [page])
  const link = (k: ToolKey, n = 0) => {
    const t = tool(k)
    const st = k === 'suivi' || k === 'epargne' ? (['Plus', true] as [string, boolean])
      : k === 'tableau' || k === 'groupe' || k === 'compte' || k === 'plus' ? (['', true] as [string, boolean]) : status(trip, k as StatusKey)
    return (
      <a key={k} className="navl" href={`#${k}`} aria-current={k === page ? 'page' : undefined}>
        {n ? <span className={`sn${st[1] ? ' ok' : ''}`}><StepIcon n={n} ok={st[1]} /></span> : <PathIcon d={t.icon} />}
        <span>{t.label}</span>
        {st[0] && <span className="st">{st[0]}</span>}
      </a>
    )
  }
  return (
    <nav className="side" aria-label="Outils">
      <TripCard trip={trip} update={update} id="f-me" />
      {link('tableau')}
      {GROUPS.map((g) => (
        <div key={g[0]} style={{ display: 'contents' }}>
          <div className="sg">{g[1]}</div>
          {TOOLS.filter((t) => t.group === g[0]).map((t, i) => link(t.k, g[0] === 'plan' ? i + 1 : 0))}
        </div>
      ))}
      <div className="sg">Mon espace</div>
      {link('compte')}
      {link('plus')}
      <button className="reset" onClick={onReset}>{cloud ? 'Fermer le voyage partagé' : 'Revenir à l’exemple'}</button>
    </nav>
  )
}

function MobileTrip({ trip, update, onReset, cloud }: { trip: Trip; update: Update; onReset: () => void; cloud: boolean }) {
  return (
    <section className="mtrip g" aria-label="Voyage en cours">
      <TripCard trip={trip} update={update} id="f-me-m" />
      <button className="reset" onClick={onReset}>{cloud ? 'Fermer le voyage partagé' : 'Revenir à l’exemple'}</button>
    </section>
  )
}
