import type { Trip } from './state'
import { bestDate, rangeLabel, LEVELS, tripDays, bagsProgress, settle, balances, fmt, DIPLOMATIE_URL } from './state'
import { Arrow, GROUPS, PathIcon, RoadY, TOOLS, VoteRow, plural, tool, type ToolKey } from './ui'

export default function Landing({ trip }: { trip: Trip }) {
  const bo = bestDate(trip)
  const b = bagsProgress(trip)
  const s = settle(trip)
  const off = trip.jetlag.offset
  const stat: Partial<Record<ToolKey, string>> = {
    dates: bo ? rangeLabel(bo.from, bo.to) : 'À choisir',
    budget: `${fmt(LEVELS[trip.budget.level].perDay * tripDays(trip))} / pers.`,
    itineraire: plural(trip.itin.steps.length, 'étape'),
    bagages: `${b.done}/${b.total} prêtes`,
    formalites: `${trip.formalites.filter(Boolean).length}/4 vérifiés`,
    decalage: `${off > 0 ? '+' : ''}${off} h`,
    frais: s.length ? plural(s.length, 'virement') : 'Quittes',
    suivi: 'Avec Plus',
    epargne: 'Avec Plus',
    devises: `1 € = ${String(trip.fx.rate).replace('.', ',')} $`,
  }
  const tile = (k: ToolKey) => {
    const t = tool(k)
    return (
      <a key={k} className="ttile" href={`#${k}`}>
        <PathIcon d={t.icon} size={26} />
        <span className="tn">{t.label}</span>
        <span className="tv">{stat[k]}</span>
        <span className="ta" aria-hidden="true"><Arrow /></span>
      </a>
    )
  }
  const cols: [string, string, string][] = [['1', 'Planifier', 'plan'], ['2', 'Préparer', 'prep'], ['3', 'Sur place', 'go']]

  return (
    <>
      <section className="hero">
        <RoadY className="roady" />
        <div className="g">
          <h1>Mille<br />routes.<span className="sr"> Un voyage.</span></h1>
          <div className="lead">
            <p style={{ margin: 0 }}>Le voyage entre amis, décidé ensemble.</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <a className="btn b-dark" href="#tableau">Planifier un voyage</a>
              <a className="btn b-line" href="#outils">Voir les outils</a>
            </div>
          </div>
          <p className="tail" aria-hidden="true">Un voyage.</p>
        </div>
      </section>

      <section id="outils" className="band g" aria-labelledby="outils-h">
        <h2 id="outils-h" className="big2">En 3 temps.</h2>
        <div className="cols3">
          {cols.map((c) => (
            <div key={c[0]} className="col3">
              <div className="ch3"><span className="pn">{c[0]}</span>{c[1]}</div>
              {TOOLS.filter((t) => t.group === c[2]).map((t) => tile(t.k))}
            </div>
          ))}
        </div>
      </section>

      <section id="amis" className="band g crewband" aria-labelledby="amis-h">
        <h2 id="amis-h" className="big2" style={{ color: '#fff' }}>À plusieurs.</h2>
        <ul className="perks">
          <li><PathIcon d="M5 12l5 5 9-10" size={30} /><strong>On vote</strong><VoteRow trip={trip} yes={(id) => trip.itin.agree.includes(id)} /></li>
          <li><PathIcon d="M12 3a9 9 0 1 0 9 9h-9z" size={30} /><strong>Chacun sa part</strong><span className="pv">{fmt(balances(trip).share)} / pers.</span></li>
          <li><PathIcon d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6" size={30} /><strong>Tout le monde suit</strong><span className="pv">{plural(Math.min(trip.feed.length, 8), 'mise')} à jour</span></li>
        </ul>
      </section>

      <section className="band g" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: '32px 64px' }}>
        <h2 style={{ fontWeight: 900, fontSize: 'clamp(60px,9vw,140px)', lineHeight: 0.82, letterSpacing: '-.065em' }}>Un lien.<br />Tout le<br />groupe.</h2>
        <a className="btn b-dark" href="#tableau" style={{ minHeight: 60, padding: '0 30px', fontSize: 18 }}>Ouvrir mon voyage <Arrow /></a>
      </section>

      <footer className="foot">
        <div className="g" style={{ paddingBlock: '56px 32px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '28px 56px' }}>
          <p style={{ margin: 0, maxWidth: 320, color: 'rgba(255,255,255,.75)' }}>Gratuit. Sans inscription. Tout ce que vous saisissez reste dans votre navigateur.</p>
          <nav aria-label="Outils, pied de page" style={{ display: 'flex', flexWrap: 'wrap', gap: '28px 48px' }}>
            {GROUPS.map((g) => (
              <div key={g[0]} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <strong style={{ color: '#fff' }}>{g[1]}</strong>
                {TOOLS.filter((t) => t.group === g[0]).map((t) => <a key={t.k} href={`#${t.k}`}>{t.label}</a>)}
              </div>
            ))}
          </nav>
          <a href={DIPLOMATIE_URL} target="_blank" rel="noreferrer">Conseils officiels aux voyageurs</a>
        </div>
        <div className="giant g" aria-hidden="true">Wayfarer</div>
      </footer>
    </>
  )
}
