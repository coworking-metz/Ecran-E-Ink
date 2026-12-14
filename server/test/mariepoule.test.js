// Génération d'un slide par consignes : lecture et validation de la réponse du modèle (rien n'est cru sur parole),
// puis le vrai serveur contre un faux Marie-Poule (aucun appel réel, aucun jeton réel).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { parseAnswer, validatePlan, buildPrompt, fillTemplateScene, generate, GenerateError } from '../src/mariepoule.js'
import { startServer } from './harness.js'

const canvas = { width: 1000, height: 700 }
const assets = [
  { key: 'logo-horizontal', id: 7, width: 1600, height: 460, filename: 'logo-horizontal.png', description: 'Logo horizontal' },
  { key: 'image-9', id: 9, width: 400, height: 400, filename: 'photo.png', description: null },
]
const templates = [
  {
    key: 'evenement', name: 'Événement', about: 'Annonce',
    fields: [{ key: 'title', label: 'Titre', type: 'text' }, { key: 'date', label: 'Date', type: 'date' }, { key: 'time', label: 'Heure', type: 'time' }],
  },
]
const ctx = { canvas, assets, templates }

test('parseAnswer : JSON nu, clôtures Markdown, texte autour, et refus du reste', () => {
  assert.deepEqual(parseAnswer('{"a":1}'), { a: 1 })
  assert.deepEqual(parseAnswer('```json\n{"a":1}\n```'), { a: 1 })
  assert.deepEqual(parseAnswer('Voici : {"a":{"b":2}} voilà'), { a: { b: 2 } })
  assert.throws(() => parseAnswer('pas de json'), /objet JSON/)
  assert.throws(() => parseAnswer('{"a":'), /objet JSON|invalide/)
  assert.throws(() => parseAnswer('{a:1}'), /invalide/)
})

test('buildPrompt : donne le canvas, les templates, les images (avec description) et les consignes', () => {
  const p = buildPrompt({ instructions: 'Fermeture le 24', canvas, assets, templates, today: 'lundi 14 décembre 2026 (2026-12-14)' })
  for (const s of ['1000 × 700', '"evenement"', 'title (text', '"logo-horizontal"', 'Logo horizontal', 'image importée « photo.png »', 'Fermeture le 24', 'Eveleth Clean', '2026-12-14']) {
    assert.ok(p.includes(s), `manque : ${s}`)
  }
})

test('template : champs complets requis, champs inconnus, dates et heures validées', () => {
  const ok = validatePlan({ mode: 'template', name: 'Noël', template: 'evenement', fields: { title: 'Fermé', date: '2026-12-24', time: '12:00' } }, ctx)
  assert.equal(ok.mode, 'template')
  assert.equal(ok.values.title, 'Fermé')
  const bad = (fields, re) => assert.throws(() => validatePlan({ mode: 'template', template: 'evenement', fields }, ctx), re)
  bad({ title: 'x', date: '2026-12-24' }, /« time » manque/)
  bad({ title: 'x', date: '2026-12-24', time: '12:00', extra: 'y' }, /« extra » n'existe pas/)
  bad({ title: 'x', date: '24/12/2026', time: '12:00' }, /date AAAA-MM-JJ/)
  bad({ title: 'x', date: '2026-12-24', time: '25:00' }, /heure HH:MM/)
  bad({ title: 3, date: '', time: '' }, /chaîne/)
  assert.throws(() => validatePlan({ mode: 'template', template: 'inconnu', fields: {} }, ctx), /template inconnu/)
  assert.doesNotThrow(() => validatePlan({ mode: 'template', template: 'evenement', fields: { title: 'x', date: '', time: '' } }, ctx), 'champ laissé vide')
})

const scratch = (layers, extra = {}) => validatePlan({ mode: 'scratch', name: 'Test', background: '#ffffff', layers, ...extra }, ctx)
const text = (o = {}) => ({ type: 'text', text: 'Bonjour', x: 50, y: 50, width: 500, fontSize: 48, font: 'Eveleth Clean', fill: '#2A2C2B', ...o })

test('slide libre : scène complète avec les valeurs par défaut de l\'éditeur', () => {
  const r = scratch([
    { type: 'rect', x: 0, y: 0, width: 1000, height: 120, fill: '#EAB234' },
    text({ align: 'center', bold: true }),
    { type: 'image', asset: 'logo-horizontal', x: 300, y: 300, w: 400 },
    { type: 'qr', value: 'https://www.coworking-metz.fr', x: 800, y: 500, size: 160 },
  ])
  const { scene } = r
  assert.deepEqual([scene.width, scene.height, scene.background], [1000, 700, '#ffffff'])
  assert.deepEqual(scene.layers.map((l) => l.type), ['rect', 'text', 'image', 'qr'])
  assert.equal(new Set(scene.layers.map((l) => l.id)).size, 4)
  const [, t, img, qr] = scene.layers
  assert.deepEqual([t.fontFamily, t.fontStyle, t.align, t.rotation, t.lineHeight], ['Eveleth Clean', 'bold', 'center', 0, 1.15])
  assert.deepEqual([img.assetId, img.width, img.height], [7, 400, 115], 'hauteur déduite du ratio, id interne résolu')
  assert.deepEqual([qr.width, qr.height], [160, 160])
})

test('slide libre : image donnée par sa hauteur', () => {
  const [img] = scratch([{ type: 'image', asset: 'image-9', x: 10, y: 10, h: 200 }]).scene.layers
  assert.deepEqual([img.width, img.height], [200, 200])
})

test('slide libre : refus des inventions et des débordements', () => {
  assert.throws(() => scratch([{ type: 'image', asset: 'logo-inexistant', x: 0, y: 0, w: 100 }]), /image « logo-inexistant » inconnue/)
  assert.throws(() => scratch([text({ font: 'Comic Sans MS' })]), /police « Comic Sans MS » non autorisée/)
  assert.throws(() => scratch([text({ fill: 'rouge' })]), /couleur hexadécimale/)
  assert.throws(() => scratch([{ type: 'rect', x: 2000, y: 0, width: 50, height: 50, fill: '#000' }]), /hors du canvas|entre/)
  assert.throws(() => scratch([{ type: 'image', asset: 'logo-horizontal', x: 0, y: 0, w: 3000 }]), /plus grand que le canvas/)
  assert.throws(() => scratch([{ type: 'blob', x: 0, y: 0 }]), /type « blob » inconnu/)
  assert.throws(() => scratch([text({ x: 'gauche' })]), /nombre attendu/)
  assert.throws(() => scratch([]), /liste non vide/)
  assert.throws(() => scratch(Array.from({ length: 21 }, () => text())), /20 calques au maximum/)
  assert.throws(() => scratch([text({ text: 'mot '.repeat(120), fontSize: 60, y: 300 })]), /déborde en bas/)
  assert.throws(() => validatePlan({ mode: 'autre' }, ctx), /« mode »/)
})

test('slide libre : deux textes qui se chevauchent sont refusés, espacés ils passent', () => {
  const title = text({ text: 'Chut, on code.', fontSize: 90, width: 500, y: 100 }) // 14 car. × 0,72 × 90 > 500 : 2 lignes
  assert.throws(() => scratch([title, text({ text: 'Merci de respecter le silence', fontSize: 36, width: 500, y: 200 })]), /se chevauchent/)
  assert.doesNotThrow(() => scratch([title, text({ text: 'Merci de respecter le silence', fontSize: 36, width: 500, y: 330 })]))
  assert.doesNotThrow(() => scratch([title, text({ text: 'À côté', fontSize: 36, width: 300, x: 600, y: 120 })]), 'côte à côte')
})

test('slide libre : un calque qui dépasse est recalé, un aplat est rogné, Aldo perd ses accents', () => {
  const r = scratch([
    text({ x: 900, width: 400 }),
    { type: 'rect', x: -50, y: 600, width: 2000, height: 400, fill: '#000000' },
    text({ font: 'Aldo the Apache', text: 'Fermé à Noël' }),
  ])
  const [t, rect, aldo] = r.scene.layers
  assert.equal(t.x + t.width, 1000, 'texte recalé dans le canvas')
  assert.deepEqual([rect.x, rect.y, rect.width, rect.height], [0, 600, 1000, 100], 'aplat rogné')
  assert.equal(aldo.text, 'Ferme a Noel')
})

test('fillTemplateScene : le formulaire et les calques liés reçoivent les valeurs, le template d\'origine est intact', () => {
  const scene = {
    width: 1200, height: 825, background: '#fff',
    form: { fields: [{ key: 'title', label: 'Titre', type: 'text', value: 'Lorem' }, { key: 'date', label: 'Date', type: 'date', value: '2026-12-03' }] },
    layers: [
      { id: 'a', type: 'text', text: 'LOREM', bind: { tpl: '{title}', upper: true }, fontSize: 40 },
      { id: 'b', type: 'text', text: 'fixe', fontSize: 20 },
      { id: 'c', type: 'qr', value: 'x', bind: { tpl: 'https://x/{title}' } },
    ],
  }
  const out = fillTemplateScene(scene, { title: 'Fermé', date: '2026-12-24' })
  assert.equal(out.layers[0].text, 'FERMÉ')
  assert.equal(out.layers[1].text, 'fixe')
  assert.equal(out.layers[2].value, 'https://x/Fermé')
  assert.equal(out.form.fields[1].value, '2026-12-24')
  assert.equal(scene.form.fields[0].value, 'Lorem', 'entrée non modifiée')
})

test('generate : un second essai corrige la réponse, avec l\'erreur renvoyée au modèle', async () => {
  const questions = []
  const answers = ['{"mode":"scratch","layers":[{"type":"blob"}]}', '{"mode":"template","name":"Noël","template":"evenement","fields":{"title":"Fermé","date":"2026-12-24","time":""}}']
  const ask = async (q) => { questions.push(q); return { answer: answers[questions.length - 1], usage: { input_tokens: 100, output_tokens: 10 } } }
  const r = await generate({ instructions: 'x', ctx: { ...ctx, today: 'aujourd\'hui' }, ask })
  assert.equal(r.attempts, 2)
  assert.deepEqual(r.tokens, { input: 200, output: 20 })
  assert.match(questions[1], /rejetée : calque 1/)
  await assert.rejects(generate({ instructions: 'x', ctx: { ...ctx, today: 'a' }, ask: async () => ({ answer: 'bla', usage: null }) }), (e) => e instanceof GenerateError && e.status === 502 && /inutilisable/.test(e.message))
})

// ---------- le vrai serveur contre un faux Marie-Poule ----------
let srv, fake, fakeReply, seen
const auth = { Authorization: 'Bearer pw' }
const api = (method, path, body) =>
  fetch(srv.base + path, { method, headers: { ...auth, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })

before(async () => {
  fake = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      seen = { url: req.url, auth: req.headers.authorization, ua: req.headers['user-agent'], body: JSON.parse(raw || '{}') }
      const r = typeof fakeReply === 'function' ? fakeReply(seen) : fakeReply
      res.writeHead(r.http ?? 200, { 'Content-Type': 'application/json' }).end(JSON.stringify(r.body))
    })
  })
  await new Promise((r) => fake.listen(0, '127.0.0.1', r))
  srv = await startServer({ ADMIN_PASSWORD: 'pw', MARIEPOULE_URL: `http://127.0.0.1:${fake.address().port}`, MARIEPOULE_TOKEN: 'mp_test' })
})
after(async () => { await srv?.stop(); fake?.close() })

const ok = (plan) => ({ body: { status: 'ok', answer: JSON.stringify(plan), sources: [], depth: 'base', usage: { input_tokens: 5000, output_tokens: 80, tools_used: 0 } } })

test('serveur : fonctionnalité annoncée, consignes obligatoires', async () => {
  assert.deepEqual(await (await api('GET', '/api/features')).json(), { mariepoule: true })
  assert.equal((await api('POST', '/api/slides/generate', { instructions: '  ' })).status, 400)
  assert.equal((await api('POST', '/api/slides/generate', { instructions: 'x', device_id: 999 })).status, 404)
  assert.equal((await fetch(srv.base + '/api/slides/generate', { method: 'POST' })).status, 401, 'réservé aux administrateurs')
})

test('serveur : template choisi → slide créé, inactif, dans la playlist de l\'écran, formulaire rempli', async () => {
  const dev = await (await api('POST', '/api/devices', { name: 'test' })).json()
  fakeReply = ok({ mode: 'template', name: 'Fermeture de Noël', template: 'annonce-sombre', fields: { title: 'Fermé le 24', message: 'Réouverture le 4 janvier.' } })
  const r = await api('POST', '/api/slides/generate', { instructions: 'Annonce la fermeture du 24 décembre', device_id: dev.id })
  assert.equal(r.status, 200)
  const out = await r.json()
  assert.equal(out.mode, 'template')
  assert.equal(out.template, 'annonce-sombre')

  assert.equal(seen.url, '/api/v1/ask')
  assert.equal(seen.auth, 'Bearer mp_test')
  assert.equal(seen.ua, 'eink-server/1')
  assert.equal(seen.body.depth, 'base')
  assert.ok(seen.body.question.includes('"annonce-sombre"') && seen.body.question.includes('"logo-horizontal"') && seen.body.question.includes('Annonce la fermeture'))
  assert.ok(/pixels|Canvas utile : 1200 × 825/.test(seen.body.question))

  const c = await (await api('GET', `/api/creations/${out.creation_id}`)).json()
  assert.equal(c.name, 'Fermeture de Noël')
  assert.equal(c.is_template, 0)
  assert.equal(c.png_hash, null, 'pas encore enregistré depuis l\'éditeur')
  assert.equal(c.scene.form.fields.find((f) => f.key === 'title').value, 'Fermé le 24')
  assert.ok(c.scene.layers.some((l) => l.type === 'text' && l.text.includes('FERMÉ LE 24')))

  const devs = await (await api('GET', '/api/devices')).json()
  const item = devs.find((d) => d.id === dev.id).slides.find((s) => s.creation_id === out.creation_id)
  assert.ok(item, 'ajouté à la playlist')
  assert.equal(devs.find((d) => d.id === dev.id).current_slide_id, null, 'inactif tant que non enregistré')
})

test('serveur : slide libre à la taille du canvas utile (marges déduites), depth auto à la demande', async () => {
  await api('PUT', '/api/settings', { margins: { top: 25, bottom: 25, left: 100, right: 100 } })
  fakeReply = ok({ mode: 'scratch', name: 'Libre', background: '#374140', layers: [{ type: 'text', text: 'Salut', x: 10, y: 10, width: 400, fontSize: 60, font: 'Eveleth Clean', fill: '#ffffff' }] })
  const r = await api('POST', '/api/slides/generate', { instructions: 'un salut', depth: 'auto' })
  assert.equal(r.status, 200)
  assert.equal(seen.body.depth, 'auto')
  assert.ok(seen.body.question.includes('1000 × 775'))
  const out = await r.json()
  const c = await (await api('GET', `/api/creations/${out.creation_id}`)).json()
  assert.deepEqual([c.scene.width, c.scene.height, c.scene.background], [1000, 775, '#374140'])
  await api('PUT', '/api/settings', { margins: { top: 0, bottom: 0, left: 0, right: 0 } })
})

test('serveur : erreurs de Marie-Poule → message clair, aucun slide créé', async () => {
  const count = async () => (await (await api('GET', '/api/creations')).json()).length
  const before = await count()
  const expect = async (reply, status, re) => {
    fakeReply = reply
    const r = await api('POST', '/api/slides/generate', { instructions: 'x' })
    assert.equal(r.status, status)
    assert.match((await r.json()).error, re)
  }
  await expect({ body: { status: 'refused', answer: null, sources: [], depth: 'base', usage: {} } }, 422, /a refusé la consigne/)
  await expect({ body: { status: 'out_of_scope', answer: null, sources: [], depth: 'base', usage: {} } }, 422, /sans rapport/)
  await expect({ http: 401, body: { status: 'error', code: 'unauthorized', message: 'x' } }, 502, /refusé le jeton/)
  await expect({ http: 429, body: { status: 'error', code: 'rate_limited', message: 'x' } }, 503, /saturée/)
  await expect({ http: 500, body: { status: 'error', code: 'internal_error', message: 'x' } }, 502, /erreur \(500/)
  await expect({ body: { status: 'ok', answer: 'désolé, je ne sais pas', sources: [], depth: 'base', usage: {} } }, 502, /inutilisable/)
  await expect(ok({ mode: 'template', template: 'inconnu', fields: {} }), 502, /inutilisable/)
  assert.equal(await count(), before)
})

test('serveur : une seule génération à la fois (429), puis de nouveau possible', async () => {
  let release
  const gate = new Promise((r) => (release = r))
  const original = fake.listeners('request')[0]
  fake.removeAllListeners('request')
  fake.on('request', async (req, res) => { await gate; original(req, res) })
  fakeReply = ok({ mode: 'scratch', layers: [{ type: 'rect', x: 0, y: 0, width: 100, height: 100, fill: '#000000' }] })
  const first = api('POST', '/api/slides/generate', { instructions: 'lente' })
  await new Promise((r) => setTimeout(r, 300))
  assert.equal((await api('POST', '/api/slides/generate', { instructions: 'seconde' })).status, 429)
  release()
  assert.equal((await first).status, 200)
  fake.removeAllListeners('request')
  fake.on('request', original)
  assert.equal((await api('POST', '/api/slides/generate', { instructions: 'après' })).status, 200)
})

test('serveur : sans jeton, la fonctionnalité est désactivée', async () => {
  const bare = await startServer({ ADMIN_PASSWORD: 'pw' })
  try {
    const h = { Authorization: 'Bearer pw', 'Content-Type': 'application/json' }
    assert.deepEqual(await (await fetch(`${bare.base}/api/features`, { headers: h })).json(), { mariepoule: false })
    assert.equal((await fetch(`${bare.base}/api/slides/generate`, { method: 'POST', headers: h, body: JSON.stringify({ instructions: 'x' }) })).status, 503)
  } finally { await bare.stop() }
})

test('serveur : description d\'une image (lue par Marie-Poule) et descriptions de la charte', async () => {
  const assetsList = await (await api('GET', '/api/assets')).json()
  const brand = assetsList.find((a) => a.brand_key === 'logo-vertical-blanc')
  assert.match(brand.description, /fond SOMBRE/)
  const r = await api('PATCH', `/api/assets/${brand.id}`, { description: '  Ma description  ' })
  assert.equal((await r.json()).description, 'Ma description')
  assert.equal((await api('PATCH', `/api/assets/${brand.id}`, { description: 3 })).status, 400)
  assert.equal((await api('PATCH', '/api/assets/99999', { description: 'x' })).status, 404)
})
