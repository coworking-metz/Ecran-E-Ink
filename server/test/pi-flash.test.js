// Configuration écrite par pi/flash-sd.sh sur de faux dossiers boot/root (aucun disque touché). Ignoré sans bash ou openssl.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { ROOT } from './harness.js'

const tools = ['bash', 'openssl'].every((t) => spawnSync(t, ['version'], { stdio: 'ignore' }).status === 0 || spawnSync('which', [t]).status === 0)

test('flash-sd.sh : configuration du premier démarrage', { skip: !tools && 'bash ou openssl absents' }, () => {
  const r = spawnSync('bash', [join(ROOT, 'pi/tests/test_flash_config.sh')], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr || r.stdout)
  assert.match(r.stdout, /^OK$/m)
})
