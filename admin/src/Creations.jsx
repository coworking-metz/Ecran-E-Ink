import { useEffect, useState } from 'react'
import { api } from './api.js'
import AuthImage from './AuthImage.jsx'
import { useTemplatePreviews } from './templatePreviews.js'

function Card({ c, locked = false, children }) {
  const Thumb = locked ? 'div' : 'a'
  const Title = locked ? 'strong' : 'a'
  const link = locked ? {} : { href: `#/editor/${c.id}` }
  return (
    <div className="card">
      <Thumb {...link} className="thumb">
        {c.png_hash ? <AuthImage src={`/api/creations/${c.id}/image?v=${c.png_hash}`} /> : <span className="muted">aperçu…</span>}
      </Thumb>
      <div className="row between">
        <Title {...link}>{c.name}</Title>
        <span className="row" style={{ gap: 6 }}>{children}</span>
      </div>
    </div>
  )
}

export default function Creations() {
  const [items, setItems] = useState(null)
  const load = () => api.creations().then(setItems)
  useEffect(() => { load() }, [])

  const rendering = useTemplatePreviews(items, setItems)

  // Création immédiate : le nom se saisit ensuite dans l'éditeur.
  const create = async () => {
    const c = await api.createCreation({ name: 'Nouveau slide' })
    location.hash = `#/editor/${c.id}`
  }
  const useTemplate = async (t) => {
    const c = await api.duplicateCreation(t.id)
    location.hash = `#/editor/${c.id}`
  }
  const duplicate = async (c) => { await api.duplicateCreation(c.id); load() }
  const remove = async (c) => {
    if (!confirm(`Supprimer « ${c.name} » ?`)) return
    await api.deleteCreation(c.id)
    load()
  }

  const mine = items?.filter((c) => !c.is_template) ?? []
  const templates = items?.filter((c) => c.is_template) ?? []

  return (
    <>
      <div className="row between">
        <h2>Slides</h2>
        <button className="primary" onClick={create}>+ Nouveau slide</button>
      </div>
      {!items ? <p>Chargement…</p> : mine.length === 0 ? <p className="muted">Aucun slide pour l'instant. Pars d'un template ci-dessous ou d'une page vierge.</p> : (
        <div className="grid">
          {mine.map((c) => (
            <Card key={c.id} c={c}>
              <button onClick={() => duplicate(c)}>Dupliquer</button>
              <button className="danger" onClick={() => remove(c)}>Supprimer</button>
            </Card>
          ))}
        </div>
      )}

      {templates.length > 0 && (
        <>
          <div className="row between section-title">
            <h2>Templates {rendering && <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>— génération des aperçus…</span>}</h2>
          </div>
          <p className="muted">Les templates servent de point de départ : « Utiliser » en crée une copie modifiable. Pour les modifier eux-mêmes : <a href="#/templates">Options → Templates</a>.</p>
          <div className="grid">
            {templates.map((t) => (
              <Card key={t.id} c={t} locked>
                <button className="primary" onClick={() => useTemplate(t)}>Utiliser</button>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  )
}
