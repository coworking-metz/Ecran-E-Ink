import { useEffect, useRef, useState } from 'react'

// Bouton + liste déroulante (menu) : se ferme au clic ailleurs et avec Échap.
// `children` peut être une fonction recevant `close` pour fermer le menu après une action.
export default function Menu({ label, ariaLabel, buttonClassName = '', children }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className="menu" ref={ref}>
      <button type="button" className={buttonClassName} aria-haspopup="menu" aria-expanded={open} aria-label={ariaLabel} title={ariaLabel} onClick={() => setOpen(!open)}>{label}</button>
      {open && <div className="menu-list" role="menu">{typeof children === 'function' ? children(() => setOpen(false)) : children}</div>}
    </div>
  )
}
