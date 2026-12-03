import { useEffect, useState } from 'react'
import { api } from './api.js'

const REFRESH_CHOICES = [[60, '1 min'], [300, '5 min'], [900, '15 min'], [1800, '30 min'], [3600, '1 h']]
const seen = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString() : 'jamais')

// Gestion des écrans (CRUD) : création, nom, fréquence de vérification, token à mettre dans la config du Pi, suppression.
export default function ScreensAdmin({ focusId = null }) {
  const [devices, setDevices] = useState(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(null)
  const load = () => api.devices().then(setDevices)
  useEffect(() => { load() }, [])

  // Arrivée depuis « ⋯ → Éditer l'écran » de la page d'accueil : on amène l'écran à l'écran.
  useEffect(() => {
    if (!devices || !focusId) return
    document.getElementById(`device-${focusId}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [devices === null, focusId]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn) => { setError(''); try { await fn() } catch (e) { setError(e.message) } load() }
  // Création immédiate : le nom se modifie ensuite directement dans la carte.
  const add = () => run(() => api.createDevice({ name: `Écran ${(devices?.length ?? 0) + 1}` }))
  const rename = (d, name) => { if (name.trim() && name.trim() !== d.name) run(() => api.patchDevice(d.id, { name: name.trim() })) }
  const setRefresh = (d, v) => run(() => api.patchDevice(d.id, { refresh_seconds: Number(v) }))
  const remove = (d) => { if (confirm(`Supprimer l'écran « ${d.name} » et sa playlist ?`)) run(() => api.deleteDevice(d.id)) }
  const copy = async (d) => {
    try { await navigator.clipboard.writeText(d.token); setCopied(d.id); setTimeout(() => setCopied(null), 1500) } catch { /* sélection manuelle possible */ }
  }

  return (
    <>
      <div className="row between">
        <span className="muted">Chaque écran a sa playlist (page d'accueil) et son token.</span>
        <button className="primary" onClick={add}>+ Ajouter un écran</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!devices ? <p>Chargement…</p> : devices.length === 0 ? (
        <p className="muted">Aucun écran. Ajoute-en un pour obtenir son token à mettre dans la config du Pi.</p>
      ) : (
        <div className="list">
          {devices.map((d) => (
            <div className={`card device-card ${String(d.id) === String(focusId) ? 'flash' : ''}`} id={`device-${d.id}`} key={d.id}>
              <div className="row between">
                <input className="title" aria-label="Nom de l'écran" defaultValue={d.name} key={d.name} onBlur={(e) => rename(d, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} />
                <button className="danger" onClick={() => remove(d)}>Supprimer</button>
              </div>
              <span className={`status ${d.online ? 'on' : ''}`}>{d.online ? '● en ligne' : '○ hors ligne'} · dernier passage : {seen(d.last_seen)}</span>
              <div className="row">
                <button disabled={d.status_pending || !d.online} onClick={() => run(() => api.statusScreen(d.id))}
                  title="L'écran affiche son récapitulatif (réseau, IP, disque, alimentation…) 30 s, puis reprend les slides">
                  {d.status_pending ? 'Récapitulatif en attente…' : 'Afficher le récapitulatif de la situation'}
                </button>
              </div>
              <div className="form">
                <label>Vérifie les modifications toutes les
                  <select value={d.refresh_seconds} onChange={(e) => setRefresh(d, e.target.value)}>
                    {REFRESH_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                <label>Résolution<input value={`${d.width} × ${d.height}`} readOnly /></label>
                <label className="wide">Token (à mettre dans la config du Pi)
                  <span className="token-row">
                    <input value={d.token} readOnly onFocus={(e) => e.target.select()} />
                    <button onClick={() => copy(d)}>{copied === d.id ? 'Copié ✓' : 'Copier'}</button>
                  </span>
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
