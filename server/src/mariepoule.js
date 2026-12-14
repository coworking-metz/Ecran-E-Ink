// Génération d'un slide par consignes : Marie-Poule (l'IA du coworking, route POST /api/v1/ask) reçoit en texte tout ce
// qui est disponible (templates, visuels, polices, palette, taille du canvas) et répond par un JSON compact. Ce module
// construit la demande, lit la réponse, la VALIDE (rien de ce que renvoie le modèle n'est cru sur parole) et la
// transforme en scène. Les accès à la base et au réseau sont injectés : le module est pur, donc testable sans serveur.
import { BRAND_FONTS, PALETTE } from '../../admin/src/fonts.js'
import { renderTemplate } from '../../admin/src/formats.js'

export const MAX_LAYERS = 20
const MAX_QUESTION = 100_000 // plafond de l'API Marie-Poule
const FONT_NAMES = new Set(BRAND_FONTS.map((f) => f.family))
const DEFAULT_FONT = 'Eveleth Clean Thin'
const LINE_HEIGHT = 1.15
const AVG_CHAR = 0.72 // largeur moyenne d'un caractère / taille de police (polices de la charte : larges, souvent en capitales)

export class GenerateError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.status = status
  }
}

export const mariePouleConfigured = () => Boolean(process.env.MARIEPOULE_TOKEN)
const baseUrl = () => (process.env.MARIEPOULE_URL || 'https://mariepoule.coworking-metz.fr').replace(/\/+$/, '')

// ---------- appel à l'API ----------
// Cloudflare coupe à 100 s : on abandonne avant. Le jeton ne sort jamais dans un message d'erreur.
export async function askMariePoule(question, depth = 'base') {
  if (!mariePouleConfigured()) throw new GenerateError("Marie-Poule n'est pas configurée sur ce serveur (MARIEPOULE_TOKEN).", 503)
  if (question.length > MAX_QUESTION) throw new GenerateError('Le contexte envoyé à Marie-Poule est trop long.', 413)
  let res
  try {
    res = await fetch(`${baseUrl()}/api/v1/ask`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.MARIEPOULE_TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'eink-server/1' },
      body: JSON.stringify({ question, depth }),
      signal: AbortSignal.timeout(90_000),
    })
  } catch (e) {
    throw new GenerateError(e?.name === 'TimeoutError' ? 'Marie-Poule met trop de temps à répondre.' : 'Marie-Poule est injoignable.')
  }
  const body = await res.json().catch(() => null)
  if (!res.ok || !body) {
    const code = body?.code
    if (res.status === 401) throw new GenerateError('Marie-Poule a refusé le jeton de ce serveur.')
    if (code === 'rate_limited' || code === 'budget_exceeded') throw new GenerateError('Marie-Poule est saturée ou a atteint son plafond de dépense, réessaie plus tard.', 503)
    throw new GenerateError(`Marie-Poule a renvoyé une erreur (${res.status}${code ? `, ${code}` : ''}).`)
  }
  if (body.status !== 'ok') {
    const why = { out_of_scope: 'a jugé la consigne sans rapport avec le coworking', refused: 'a refusé la consigne', not_found: "n'a rien trouvé pour cette consigne" }[body.status] ?? `a répondu « ${body.status} »`
    throw new GenerateError(`Marie-Poule ${why}. Reformule la consigne.`, 422)
  }
  return { answer: String(body.answer ?? ''), usage: body.usage ?? null }
}

// ---------- contexte envoyé au modèle ----------
const hexList = PALETTE.map(([n, h]) => `${n} ${h}`).join(', ')
const FONT_HELP = {
  'Eveleth Clean': 'titres',
  'Eveleth Clean Thin': 'texte courant (par défaut)',
  Andalusia: 'script du logo : quelques mots seulement',
  'Blida Heavy': 'titres gras',
  'Blida Medium': 'sous-titres',
  'Blida Light': 'texte fin',
  Track: 'titres d’affiche',
  'Track Italic': 'accroches',
  'Aldo the Apache': 'fantaisie, SANS accents (ils seront supprimés)',
}

export function buildPrompt({ instructions, canvas, assets, templates, today }) {
  const tpl = templates
    .map((t) => `- "${t.key}" — ${t.name}. ${t.about || ''}\n  champs : ${t.fields.map((f) => `${f.key} (${f.type}${f.label ? `, « ${f.label} »` : ''})`).join(' ; ')}`)
    .join('\n')
  const img = assets
    .map((a) => `- "${a.key}" (${a.width}×${a.height}px) : ${a.description || `image importée « ${a.filename} » (sans description)`}`)
    .join('\n')
  const fonts = BRAND_FONTS.map((f) => `"${f.family}" (${FONT_HELP[f.family] ?? f.label})`).join(', ')
  return `Tu composes un slide pour l'écran e-ink du coworking Le Poulailler (Metz). Réponds UNIQUEMENT par un objet JSON valide : pas de Markdown, pas de \`\`\`, aucun texte avant ou après.

# Écran
- Canvas utile : ${canvas.width} × ${canvas.height} px (origine en haut à gauche, x vers la droite, y vers le bas). Tout doit tenir dedans.
- 16 niveaux de gris, pas de couleur : les couleurs sont converties en gris. Texte sombre sur fond clair, ou blanc sur fond sombre. Le jaune (#EAB234) devient un gris clair : en aplat seulement, jamais en texte fin. Texte de 28 px minimum, titres de 56 à 100 px. Écris en français correct, avec les accents, de façon concise.
- Les polices de la charte sont larges et plusieurs sont en capitales : compte environ 0,75 × fontSize de largeur par caractère pour savoir sur combien de lignes un texte passera, et laisse de la place entre deux textes (un titre de 80 px sur 2 lignes occupe ~185 px de haut). Deux textes ne doivent jamais se chevaucher.
- « name » : nom court et lisible du slide, en français avec majuscule initiale (ex. « Fermeture de Noël »), pas un identifiant.
- Aujourd'hui : ${today}. Dates au format AAAA-MM-JJ, heures HH:MM.

# Choix à faire
1. Si un template ci-dessous convient à la demande, utilise-le : tu remplis TOUS ses champs (une chaîne vide "" pour un champ à laisser vide) et tu ne changes rien d'autre.
2. Sinon, compose un slide libre avec des calques.

Réponse « template » :
{"mode":"template","name":"<nom court du slide>","template":"<clé>","fields":{"<champ>":"<valeur>", …}}

Réponse « slide libre » :
{"mode":"scratch","name":"<nom court>","background":"#ffffff","layers":[ … ]}
Calques, du fond vers le dessus (20 au maximum) :
- {"type":"text","text":"…","x":0,"y":0,"width":600,"fontSize":48,"font":"Eveleth Clean","fill":"#2A2C2B","align":"left|center|right","bold":false}  (la hauteur est automatique ; le texte passe à la ligne dans « width »)
- {"type":"rect","x":0,"y":0,"width":400,"height":200,"fill":"#EAB234"}
- {"type":"image","asset":"<clé>","x":0,"y":0,"w":300}  (donne « w » OU « h » : l'autre dimension suit le ratio)
- {"type":"qr","value":"https://…","x":0,"y":0,"size":200}  (noir sur blanc)
Polices autorisées (valeur exacte) : ${fonts}.
Couleurs : codes hexadécimaux ; palette de la charte : ${hexList}.

# Templates disponibles
${tpl || '(aucun)'}

# Images disponibles (clé à utiliser dans « asset »)
${img || '(aucune)'}

# Consignes de l'administrateur
${instructions}`
}

// ---------- lecture de la réponse ----------
export function parseAnswer(answer) {
  let s = answer.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const a = s.indexOf('{')
  const b = s.lastIndexOf('}')
  if (a < 0 || b <= a) throw new Error("la réponse n'est pas un objet JSON")
  s = s.slice(a, b + 1)
  try {
    const v = JSON.parse(s)
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error()
    return v
  } catch {
    throw new Error('JSON invalide')
  }
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const hex = (v, what) => {
  if (typeof v !== 'string' || !HEX.test(v.trim())) throw new Error(`${what} : couleur hexadécimale attendue (reçu ${JSON.stringify(v)})`)
  return v.trim()
}
const num = (v, what, min, max) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} : nombre attendu (reçu ${JSON.stringify(v)})`)
  if (v < min || v > max) throw new Error(`${what} : entre ${min} et ${max} (reçu ${v})`)
  return Math.round(v)
}
const noAccent = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const cleanName = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : 'Slide généré')

// ---------- validation : mode template ----------
function validateTemplate(plan, templates) {
  const t = templates.find((x) => x.key === plan.template)
  if (!t) throw new Error(`template inconnu : ${JSON.stringify(plan.template)} (clés valides : ${templates.map((x) => x.key).join(', ')})`)
  const given = plan.fields
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw new Error('« fields » : un objet { champ: valeur } est attendu')
  const known = new Map(t.fields.map((f) => [f.key, f]))
  for (const k of Object.keys(given)) if (!known.has(k)) throw new Error(`template « ${t.key} » : le champ « ${k} » n'existe pas (champs : ${[...known.keys()].join(', ')})`)
  const values = {}
  for (const f of t.fields) {
    if (!(f.key in given)) throw new Error(`template « ${t.key} » : le champ « ${f.key} » manque (donne "" pour le laisser vide)`)
    const v = given[f.key]
    if (typeof v !== 'string') throw new Error(`champ « ${f.key} » : une chaîne est attendue`)
    const s = v.trim()
    if (s && f.type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)))) throw new Error(`champ « ${f.key} » : date AAAA-MM-JJ attendue (reçu ${JSON.stringify(v)})`)
    if (s && f.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw new Error(`champ « ${f.key} » : heure HH:MM attendue (reçu ${JSON.stringify(v)})`)
    if (s.length > (f.type === 'textarea' ? 600 : 300)) throw new Error(`champ « ${f.key} » : trop long (${s.length} caractères)`)
    values[f.key] = s
  }
  return { mode: 'template', name: cleanName(plan.name), template: t, values }
}

// ---------- validation : mode slide libre ----------
const outside = (l, W, H) => l.x + l.width <= 0 || l.y + l.height <= 0 || l.x >= W || l.y >= H
const bounds = (l, W, H, what) => {
  // Entièrement hors du cadre : on refuse. Qui dépasse : un aplat est rogné, le reste est recalé dedans (sa taille y tient).
  if (outside(l, W, H)) throw new Error(`${what} : entièrement hors du canvas ${W}×${H}`)
  if (l.type === 'rect') {
    const x2 = Math.min(W, l.x + l.width), y2 = Math.min(H, l.y + l.height)
    l.x = Math.max(0, l.x); l.y = Math.max(0, l.y); l.width = x2 - l.x; l.height = y2 - l.y
    return
  }
  if (l.width > W + 1 || l.height > H + 1) throw new Error(`${what} : plus grand que le canvas ${W}×${H}`)
  l.x = Math.min(Math.max(0, l.x), W - l.width)
  l.y = Math.min(Math.max(0, l.y), H - l.height)
}

const estimateHeight = (text, fontSize, width) => {
  const perLine = Math.max(1, Math.floor(width / (fontSize * AVG_CHAR)))
  const lines = text.split('\n').reduce((n, p) => n + Math.max(1, Math.ceil(p.length / perLine)), 0)
  return Math.round(lines * fontSize * LINE_HEIGHT)
}

function validateScratch(plan, { canvas, assets }) {
  const { width: W, height: H } = canvas
  if (!Array.isArray(plan.layers) || plan.layers.length === 0) throw new Error('« layers » : une liste non vide est attendue')
  if (plan.layers.length > MAX_LAYERS) throw new Error(`« layers » : ${MAX_LAYERS} calques au maximum (reçu ${plan.layers.length})`)
  const byKey = new Map(assets.map((a) => [a.key, a]))
  const layers = plan.layers.map((raw, i) => {
    const what = `calque ${i + 1}`
    if (!raw || typeof raw !== 'object') throw new Error(`${what} : un objet est attendu`)
    const id = `g${i + 1}`
    const x = num(raw.x, `${what}.x`, -W, 2 * W)
    const y = num(raw.y, `${what}.y`, -H, 2 * H)
    switch (raw.type) {
      case 'text': {
        if (typeof raw.text !== 'string' || !raw.text.trim()) throw new Error(`${what} : « text » vide`)
        if (raw.text.length > 600) throw new Error(`${what} : texte trop long`)
        const font = raw.font ?? DEFAULT_FONT
        if (!FONT_NAMES.has(font)) throw new Error(`${what} : police « ${font} » non autorisée`)
        const fontSize = num(raw.fontSize, `${what}.fontSize`, 12, 220)
        const width = num(raw.width, `${what}.width`, 40, W)
        const text = font === 'Aldo the Apache' ? noAccent(raw.text) : raw.text
        const l = { id, type: 'text', text, x, y, width, height: estimateHeight(text, fontSize, width) }
        if (outside(l, W, H)) throw new Error(`${what} : entièrement hors du canvas ${W}×${H}`)
        if (y + l.height > H * 1.08) throw new Error(`${what} : le texte déborde en bas (hauteur estimée ${l.height}px à partir de y=${y}, canvas ${H}px) : raccourcis-le, réduis fontSize ou remonte-le`)
        const align = raw.align ?? 'left'
        if (!['left', 'center', 'right'].includes(align)) throw new Error(`${what} : align doit valoir left, center ou right`)
        return {
          id, type: 'text', text, x: Math.min(Math.max(0, x), W - width), y: Math.max(0, y), width, rotation: 0,
          fontSize, fontFamily: font, fontStyle: raw.bold ? 'bold' : 'normal', fill: hex(raw.fill ?? '#2A2C2B', `${what}.fill`), align, lineHeight: LINE_HEIGHT,
        }
      }
      case 'rect': {
        const l = { type: 'rect', x, y, width: num(raw.width, `${what}.width`, 1, 4 * W), height: num(raw.height, `${what}.height`, 1, 4 * H) }
        bounds(l, W, H, what)
        return { id, ...l, fill: hex(raw.fill, `${what}.fill`), rotation: 0, opacity: 1 }
      }
      case 'image': {
        const a = byKey.get(raw.asset)
        if (!a) throw new Error(`${what} : image « ${raw.asset} » inconnue (clés : ${[...byKey.keys()].join(', ')})`)
        if (raw.w == null && raw.h == null) throw new Error(`${what} : donne « w » ou « h »`)
        const width = raw.w != null ? num(raw.w, `${what}.w`, 8, 4 * W) : Math.round((num(raw.h, `${what}.h`, 8, 4 * H) * a.width) / a.height)
        const height = Math.round((width * a.height) / a.width)
        const l = { type: 'image', x, y, width, height }
        bounds(l, W, H, what)
        return { id, ...l, assetId: a.id, rotation: 0 }
      }
      case 'qr': {
        if (typeof raw.value !== 'string' || !raw.value.trim() || raw.value.length > 300) throw new Error(`${what} : « value » (texte ou URL de 300 caractères max) attendu`)
        const size = num(raw.size, `${what}.size`, 80, Math.min(W, H))
        const l = { type: 'qr', x, y, width: size, height: size }
        bounds(l, W, H, what)
        return { id, ...l, rotation: 0, value: raw.value.trim() }
      }
      default:
        throw new Error(`${what} : type « ${raw.type} » inconnu (text, rect, image ou qr)`)
    }
  })
  const texts = layers.filter((l) => l.type === 'text').map((l) => ({ ...l, h: estimateHeight(l.text, l.fontSize, l.width) }))
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j]
      const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
      const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      if (overlapX > 8 && overlapY > 8) {
        throw new Error(`les textes « ${a.text.slice(0, 30)} » (y=${a.y}, hauteur estimée ${a.h}px) et « ${b.text.slice(0, 30)} » (y=${b.y}) se chevauchent : espace-les ou réduis fontSize`)
      }
    }
  }
  return { mode: 'scratch', name: cleanName(plan.name), scene: { width: W, height: H, background: hex(plan.background ?? '#ffffff', 'background'), layers } }
}

export function validatePlan(plan, ctx) {
  if (plan.mode === 'template') return validateTemplate(plan, ctx.templates)
  if (plan.mode === 'scratch') return validateScratch(plan, ctx)
  throw new Error(`« mode » doit valoir "template" ou "scratch" (reçu ${JSON.stringify(plan.mode)})`)
}

// Scène d'un slide issu d'un template : le formulaire est rempli, les calques liés reçoivent leur texte (l'éditeur
// recalcule aussi la taille de police à l'ouverture). `templateScene` n'est pas modifiée.
export function fillTemplateScene(templateScene, values) {
  const fields = templateScene.form.fields.map((f) => ({ ...f, value: values[f.key] ?? '' }))
  const layers = templateScene.layers.map((l) => {
    if (l.type === 'text' && l.bind) return { ...l, text: renderTemplate(l.bind, fields) }
    if (l.type === 'qr' && l.bind) return { ...l, value: renderTemplate({ ...l.bind, upper: false }, fields) }
    return l
  })
  return { ...templateScene, form: { ...templateScene.form, fields }, layers }
}

// ---------- orchestration ----------
// ctx : { canvas, assets:[{key,id,width,height,filename,description}], templates:[{key,name,about,fields,scene}], today }
// `ask` est injectable (tests). Un second essai est tenté si la réponse est invalide, en redonnant l'erreur au modèle.
export async function generate({ instructions, depth = 'base', ctx, ask = askMariePoule, attempts = 2 }) {
  const prompt = buildPrompt({ instructions, ...ctx })
  let question = prompt
  let lastError = ''
  let tokens = { input: 0, output: 0 }
  for (let n = 1; n <= attempts; n++) {
    const { answer, usage } = await ask(question, depth)
    if (usage) tokens = { input: tokens.input + usage.input_tokens, output: tokens.output + usage.output_tokens }
    try {
      const plan = validatePlan(parseAnswer(answer), ctx)
      return { plan, tokens, attempts: n }
    } catch (e) {
      lastError = e.message
      question = `${prompt}\n\n# Correction\nTa réponse précédente a été rejetée : ${lastError}\nRéponse rejetée : ${answer.slice(0, 3000)}\nRenvoie uniquement le JSON corrigé.`
    }
  }
  throw new GenerateError(`Marie-Poule a renvoyé une réponse inutilisable (${lastError}). Réessaie ou précise la consigne.`, 502)
}
