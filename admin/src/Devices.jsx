import { useEffect, useState } from 'react'
import { api } from './api.js'
import Menu from './Menu.jsx'
import Playlist from './Playlist.jsx'
import GenerateDialog from './GenerateDialog.jsx'

// Page d'accueil : les écrans et leur playlist. Les réglages d'un écran (nom, token, suppression, création) sont dans Options → Écrans.
export default function Devices() {
  const [devices, setDevices] = useState(null)
  const [creations, setCreations] = useState([])
  const [settings, setSettings] = useState({ default_slide_seconds: 120 })
  const load = () => Promise.all([api.devices(), api.creations(), api.settings()]).then(([d, c, s]) => { setDevices(d); setCreations(c); setSettings(s) })
  useEffect(() => { load() }, [])
  // Rafraîchit l'état des écrans (en ligne, ce qu'ils affichent, accusés de réception) sans recharger la page.
  useEffect(() => { const t = setInterval(load, 5000); return () => clearInterval(t) }, [])
  const [features, setFeatures] = useState({ mariepoule: false })
  useEffect(() => { api.features().then(setFeatures).catch(() => {}) }, [])
  const [generateFor, setGenerateFor] = useState(null) // écran pour lequel la fenêtre « Créer avec des consignes » est ouverte
  const [notice, setNotice] = useState({})
  const say = (id, message) => setNotice((n) => ({ ...n, [id]: message }))

  const forceRefresh = async (d) => {
    try { await api.refreshDevice(d.id); say(d.id, '') } catch (e) { say(d.id, e.message) }
    load()
  }
  const addExisting = async (d, c) => {
    try { await api.addSlide(d.id, { creation_id: c.id }); say(d.id, '') } catch (e) { say(d.id, e.message) }
    load()
  }
  // Nouveau slide vierge : créé, ajouté à la playlist (inactif tant qu'il n'est pas enregistré) puis ouvert dans l'éditeur.
  const addNew = async (d) => {
    try {
      const c = await api.createCreation({ name: 'Nouveau slide' })
      await api.addSlide(d.id, { creation_id: c.id })
      location.hash = `#/editor/${c.id}`
    } catch (e) { say(d.id, e.message) }
  }

  const seen = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString() : 'jamais')

  return (
    <>
      <h2>Écrans</h2>
      {!devices ? <p>Chargement…</p> : devices.length === 0 ? (
        <p className="muted">Aucun écran. <a href="#/settings">Ajoute-en un dans Options → Écrans</a> pour obtenir son token à mettre dans la config du Pi.</p>
      ) : (
        <div className="list">
          {devices.map((d) => {
            const usable = creations.filter((c) => !c.is_template && !d.slides.some((s) => s.creation_id === c.id))
            return (
              <div className="card" key={d.id}>
                <div className="row between device-head">
                  <div className="device-title">
                    <strong className="device-name">{d.name}</strong>
                    <span className={`status ${d.online ? 'on' : ''}`}>
                      {d.online ? '● en ligne' : '○ hors ligne'}
                      {d.shown_name ? ` · affiche : ${d.shown_name}` : d.shown_hash ? ' · affiche une image inconnue' : ''}
                      {d.refresh_pending && ' · rafraîchissement en attente…'}
                    </span>
                    {notice[d.id] && <span className="error">{notice[d.id]}</span>}
                  </div>
                  <div className="device-actions">
                    <div className="split">
                      <Menu label="+ Ajouter un slide" ariaLabel="Ajouter un slide à la playlist de cet écran" buttonClassName="primary">
                        {(close) => (
                          <>
                            <div className="menu-label">Slides existants</div>
                            {usable.length === 0 && <div className="menu-empty muted">Tous les slides sont déjà dans la playlist.</div>}
                            {usable.map((c) => (
                              <button key={c.id} role="menuitem" onClick={() => { close(); addExisting(d, c) }}>
                                {c.name}{c.png_hash ? '' : <span className="muted"> (pas encore enregistré)</span>}
                              </button>
                            ))}
                            <div className="menu-sep" role="separator" />
                            <button role="menuitem" onClick={() => { close(); addNew(d) }}>＋ Nouveau slide vierge</button>
                            <button role="menuitem" onClick={() => { close(); location.hash = '#/creations' }}>Choisir parmi les templates…</button>
                          </>
                        )}
                      </Menu>
                      <Menu label="▾" ariaLabel="Autres façons de créer un slide" buttonClassName="primary split-chevron">
                        {(close) => (
                          <button role="menuitem" disabled={!features.mariepoule}
                            title={features.mariepoule ? 'Marie-Poule rédige le slide à partir de tes consignes' : "Marie-Poule n'est pas configurée sur ce serveur"}
                            onClick={() => { close(); setGenerateFor(d) }}>
                            ✨ Créer avec des consignes{!features.mariepoule && <span className="muted"> (non configuré)</span>}
                          </button>
                        )}
                      </Menu>
                    </div>
                    <Menu label="⋯" ariaLabel="Plus d'actions" buttonClassName="menu-button">
                      {(close) => (
                        <>
                          <button role="menuitem" onClick={() => { close(); location.hash = `#/settings/${d.id}` }}>Éditer l'écran</button>
                          <button role="menuitem" disabled={d.refresh_pending} onClick={() => { close(); forceRefresh(d) }}
                            title="Efface puis redessine l'écran en entier (élimine les rémanences), même si l'image n'a pas changé">
                            ↻ Forcer le rafraîchissement
                          </button>
                          <div className="menu-empty muted">Dernier passage : {seen(d.last_seen)}</div>
                        </>
                      )}
                    </Menu>
                  </div>
                </div>
                <Playlist device={d} defaultSeconds={settings.default_slide_seconds} onChange={load} />
              </div>
            )
          })}
        </div>
      )}
      {generateFor && <GenerateDialog device={generateFor} onClose={() => setGenerateFor(null)} />}
    </>
  )
}
