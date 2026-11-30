import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import { renderScenePng } from './renderScene.js'

// Les templates livrés n'ont pas encore d'aperçu : on les rend ici, une seule fois, avec le même moteur que l'éditeur.
// `items` : liste des slides (avec is_template / png_hash), `setItems` met à jour l'aperçu dès qu'il est prêt.
export function useTemplatePreviews(items, setItems) {
  const busy = useRef(false)
  const [rendering, setRendering] = useState(false)
  useEffect(() => {
    if (!items || busy.current) return
    const todo = items.filter((c) => c.is_template && !c.png_hash)
    if (!todo.length) return
    busy.current = true
    setRendering(true)
    ;(async () => {
      for (const t of todo) {
        try {
          const full = await api.creation(t.id)
          const saved = await api.saveCreation(t.id, { png: await renderScenePng(full.scene) })
          setItems((cur) => cur.map((c) => (c.id === t.id ? { ...c, png_hash: saved.png_hash } : c)))
        } catch (e) { console.error('aperçu template', t.id, e) }
      }
      busy.current = false
      setRendering(false)
    })()
  }, [items]) // eslint-disable-line react-hooks/exhaustive-deps
  return rendering
}
