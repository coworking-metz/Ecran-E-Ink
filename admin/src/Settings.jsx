import { useEffect, useState } from 'react'
import { api } from './api.js'
import Calibration from './Calibration.jsx'
import ScreensAdmin from './ScreensAdmin.jsx'
import { humanDuration } from './dates.js'

export const SETTINGS_TABS = [
  ['screens', 'Écrans'],
  ['broadcast', 'Diffusion'],
  ['templates', 'Templates'],
  ['calibration', "Calibrage de l'écran"],
]

// Diffusion : durée par défaut des slides et slide de repli.
function Broadcast() {
  const [settings, setSettings] = useState(null)
  const [creations, setCreations] = useState([])
  const [status, setStatus] = useState('')
  useEffect(() => { Promise.all([api.settings(), api.creations()]).then(([s, c]) => { setSettings(s); setCreations(c) }) }, [])

  const save = async (patch) => {
    setStatus('')
    try { setSettings(await api.saveSettings(patch)); setStatus('Enregistré ✓') } catch (e) { setStatus(`Erreur : ${e.message}`) }
  }
  if (!settings) return <p>Chargement…</p>

  return (
    <div className="card settings">
      <label>Durée d'affichage par défaut d'un slide (secondes)
        <input type="number" min="30" step="10" defaultValue={settings.default_slide_seconds} key={settings.default_slide_seconds}
          onBlur={(e) => Number(e.target.value) !== settings.default_slide_seconds && save({ default_slide_seconds: Number(e.target.value) })} />
        <span className="muted">= {humanDuration(settings.default_slide_seconds)} par slide. Modifiable slide par slide dans la playlist de chaque écran. Minimum 30 s.</span>
      </label>
      <label>Slide de repli
        <select value={settings.fallback_creation_id ?? ''} onChange={(e) => save({ fallback_creation_id: e.target.value ? Number(e.target.value) : null })}>
          <option value="">— aucun : l'écran garde sa dernière image —</option>
          {creations.filter((c) => c.png_hash).map((c) => <option key={c.id} value={c.id}>{c.name}{c.is_template ? ' (template)' : ''}</option>)}
        </select>
        <span className="muted">Affiché quand aucun slide n'est actif (périodes terminées, playlist vide). Conseillé : le logo plein écran.</span>
      </label>
      <p className="muted">Chaque changement de slide rafraîchit l'écran e-ink (≈ 2 s avec un flash). Des durées longues (≥ 1 min) ménagent la dalle.</p>
      {status && <p className={status.startsWith('Erreur') ? 'error' : 'muted'}>{status}</p>}
    </div>
  )
}

// Templates : accès à la liste dédiée, seul endroit où on les modifie.
function TemplatesAccess() {
  const [count, setCount] = useState(null)
  useEffect(() => { api.creations().then((c) => setCount(c.filter((x) => x.is_template).length)) }, [])
  return (
    <div className="card settings">
      <p className="muted" style={{ margin: 0 }}>
        Les templates sont des modèles de slides proposés dans la page Slides ; ils ne se modifient pas ailleurs.
        {count !== null && ` ${count} template(s).`}
      </p>
      <div className="row"><a className="button primary" href="#/templates">Gérer les templates →</a></div>
    </div>
  )
}

// Page Options : un onglet par thème (adresse `#/settings/<onglet>`) ; `#/settings/<n°>` ouvre les écrans en mettant l'écran n° en évidence.
export default function Settings({ tab = 'screens', focusId = null }) {
  const current = SETTINGS_TABS.some(([key]) => key === tab) ? tab : 'screens'
  return (
    <>
      <h2>Options</h2>
      <nav className="tabs" role="tablist" aria-label="Sections des options">
        {SETTINGS_TABS.map(([key, label]) => (
          <a key={key} href={`#/settings/${key}`} role="tab" id={`tab-${key}`} aria-selected={current === key} aria-controls={`panel-${key}`} className={current === key ? 'active' : ''}>{label}</a>
        ))}
      </nav>
      <section className="tab-panel" role="tabpanel" id={`panel-${current}`} aria-labelledby={`tab-${current}`}>
        {current === 'screens' && <ScreensAdmin focusId={focusId} />}
        {current === 'broadcast' && <Broadcast />}
        {current === 'templates' && <TemplatesAccess />}
        {current === 'calibration' && <Calibration />}
      </section>
    </>
  )
}
