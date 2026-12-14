import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'

// « Créer avec des consignes » : l'administrateur décrit le slide voulu, Marie-Poule le compose (template rempli ou slide
// libre), puis on ouvre le résultat dans l'éditeur pour relecture. Rien n'est diffusé tant qu'il n'est pas enregistré.
export default function GenerateDialog({ device, onClose }) {
  const [instructions, setInstructions] = useState('')
  const [deep, setDeep] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const box = useRef(null)
  useEffect(() => { box.current?.focus() }, [])
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [busy, onClose])

  const submit = async (e) => {
    e?.preventDefault()
    if (busy || !instructions.trim()) return
    setBusy(true)
    setError('')
    try {
      const r = await api.generateSlide({ instructions, device_id: device.id, depth: deep ? 'auto' : 'base' })
      location.hash = `#/editor/${r.creation_id}`
    } catch (err) {
      setError(err.message) // les consignes restent saisies
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="generate-title" onSubmit={submit}>
        <h2 id="generate-title">✨ Créer avec des consignes</h2>
        <p className="muted">Décris le slide pour l’écran « {device.name} ». Marie-Poule choisit un template adapté, ou compose un slide libre si aucun ne convient. Tu le relis dans l’éditeur avant de l’enregistrer.</p>
        <textarea
          ref={box}
          rows={6}
          value={instructions}
          disabled={busy}
          maxLength={5000}
          placeholder="Ex. : annonce la fermeture du coworking le 24 décembre à midi, réouverture le lundi 4 janvier"
          onChange={(e) => setInstructions(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(e) }}
        />
        <label className="check">
          <input type="checkbox" checked={deep} disabled={busy} onChange={(e) => setDeep(e.target.checked)} />
          <span>Chercher dans les fiches du coworking <span className="muted">(comptes rendus, historique… plus lent et plus coûteux)</span></span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row end">
          <button type="button" disabled={busy} onClick={onClose}>Annuler</button>
          <button type="submit" className="primary" disabled={busy || !instructions.trim()}>
            {busy ? 'Marie-Poule rédige…' : 'Créer le slide'}
          </button>
        </div>
        {busy && <p className="muted" aria-live="polite">Cela peut prendre une dizaine de secondes.</p>}
      </form>
    </div>
  )
}
