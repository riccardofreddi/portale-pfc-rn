#!/usr/bin/env node
/**
 * v4.126 — Test del CALCOLO DEL PALLINO (badge) dell'icona.
 *
 * Nessuna dipendenza nuova: il file verificato (src/lib/badge-conto.ts)
 * e' PURAMENTE calcolatorio (zero import di React Native / expo /
 * Firebase), quindi lo compila il TypeScript gia' presente nel repo e lo
 * verifica node:assert. Gira ovunque: qui, sul PC, in CI.
 *
 * Uso:  node scripts/test-badge.cjs
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'pfc-badge-test-'));

try {
  // Compila SOLO il file puro (niente bundler, niente telefono).
  execFileSync(
    'npx',
    [
      'tsc',
      'src/lib/badge-conto.ts',
      '--outDir',
      OUT,
      '--module',
      'commonjs',
      '--target',
      'es2019',
      '--skipLibCheck',
      '--noEmitOnError',
    ],
    { cwd: ROOT, stdio: 'inherit' }
  );

  const { contoNonLette, contoBadge, MASSIMO_BADGE } = require(
    path.join(OUT, 'badge-conto.js')
  );

  // --- contoNonLette: la regola "letta assente = non letta" ---
  assert.strictEqual(contoNonLette([]), 0, 'lista vuota = zero pallino');
  assert.strictEqual(
    contoNonLette([{ letta: true }, { letta: true }]),
    0,
    'tutte lette = zero pallino'
  );
  assert.strictEqual(
    contoNonLette([{ letta: false }, { letta: true }, { letta: false }]),
    2,
    'miste = solo le non lette contano'
  );
  assert.strictEqual(contoNonLette([{}]), 1, 'letta assente = NON letta');
  assert.strictEqual(
    contoNonLette([{ letta: null }, { letta: undefined }]),
    2,
    'letta null/undefined = NON letta'
  );

  // --- contoBadge: notifiche + messaggi, mai assurdo, cap 99 ---
  assert.strictEqual(contoBadge(0, 0), 0, 'tutto a zero = pallino zero');
  assert.strictEqual(contoBadge(3, 4), 7, 'notifiche + messaggi');
  assert.strictEqual(contoBadge(-5, 2), 2, 'contatore negativo = vale zero, l\u2019altro conta');
  assert.strictEqual(contoBadge(NaN, 0), 0, 'NaN = zero');
  assert.strictEqual(contoBadge('7', 1), 8, 'numeri come testo accettati');
  assert.strictEqual(contoBadge(2.9, 0), 2, 'decimali = intero per difetto');
  assert.strictEqual(contoBadge(150, 0), MASSIMO_BADGE, 'cap al massimo');
  assert.strictEqual(contoBadge(90, 50), MASSIMO_BADGE, 'somma oltre il massimo = cap');
  assert.strictEqual(MASSIMO_BADGE, 99, 'la soglia e\u0300 quella di WhatsApp (99+)');

  console.log('OK — tutti i controlli del pallino passano (' + 14 + " verifiche)");
  process.exitCode = 0;
} catch (err) {
  console.error('TEST PALLINO FALLITO:', err.message);
  process.exitCode = 1;
} finally {
  fs.rmSync(OUT, { recursive: true, force: true });
}