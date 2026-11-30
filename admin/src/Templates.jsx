import { useEffect, useState } from 'react'
import { api } from './api.js'
import AuthImage from './AuthImage.jsx'
import { useTemplatePreviews } from './templatePreviews.js'

// Liste dédiée aux templates (accessible depuis Options → Templates) : c'est le seul endroit où on les modifie.
export default function Templates() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const load = () => api.creations().then(setItems)
  useEffect(() => { load() }, [])
  const rendering = useTemplatePreviews(items, setItems)

  const templates = items?.filter((c) => c.is_template) ?? []
  const slides = items?.filter((c) => !c.is_template) ?? []
  const run = async (fn) => { setError(''); try { await fn() } catch (e) { setError(e.message) } load() }
  const open = (c) => { location.hash = `#/editor/${c.id}/template` }

  // Création immédiate : le nom se saisit ensuite dans l'éditeur.
  const create = () => run(async () => { open(await api.createCreation({ name: 'Nouveau template', is_template: 1 })) })
  // Copie d'un slide existant, marquée comme template (l'original reste un slide).
  const fromSlide = (id) => run(async () => {
    const src = slides.find((c) => c.id === Number(id))
    const copy = await api.duplicateCreation(src.id, { name: `${src.name} (template)` })
    await api.saveCreation(copy.id, { is_template: true })
  })
  const demote = (c) => { if (confirm(`Retirer « ${c.name} » des templates ? Il redevient un slide ordinaire.`)) run(() => api.saveCreation(c.id, { is_template: false })) }
  const remove = (c) => { if (confirm(`Supprimer le template « ${c.name} » ?`)) run(() => api.deleteCreation(c.id)) }

  return (
    <>
      <p><a href="#/settings/templates">← Options</a></p>
      <div className="row between">
        <h2>Templates {rendering && <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>— génération des aperçus…</span>}</h2>
        <span className="row" style={{ gap: 8 }}>
          {slides.length > 0 && (
            <select value="" onChange={(e) => e.target.value && fromSlide(e.target.value)} aria-label="Créer un template à partir d'un slide">
              <option value="">+ Depuis un slide…</option>
              {slides.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <button className="primary" onClick={create}>+ Nouveau template</button>
        </span>
      </div>
      <p className="muted">Les templates sont proposés dans la page Slides (« Utiliser » crée une copie modifiable). Les modifier ici change ce que proposent les prochaines copies, pas les slides déjà créés.</p>
      {error && <p className="error">{error}</p>}
      {!items ? <p>Chargement…</p> : templates.length === 0 ? <p className="muted">Aucun template.</p> : (
        <div className="grid">
          {templates.map((t) => (
            <div className="card" key={t.id}>
              <a href={`#/editor/${t.id}/template`} className="thumb">
                {t.png_hash ? <AuthImage src={`/api/creations/${t.id}/image?v=${t.png_hash}`} /> : <span className="muted">aperçu…</span>}
              </a>
              <div className="row between">
                <a href={`#/editor/${t.id}/template`}>{t.name}</a>
                {t.template_key && <span className="badge" title="Template livré avec l'application : une fois modifié, il n'est plus remplacé par les mises à jour">Fourni</span>}
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="primary" onClick={() => open(t)}>Modifier</button>
                {/* Les templates fournis sont recréés au démarrage s'ils disparaissent : on ne peut ni les retirer ni les supprimer. */}
                {!t.template_key && <button onClick={() => demote(t)} title="Le template redevient un slide ordinaire">Retirer des templates</button>}
                {!t.template_key && <button className="danger" onClick={() => remove(t)}>Supprimer</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
