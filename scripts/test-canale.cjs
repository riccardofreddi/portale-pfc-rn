#!/usr/bin/env node
/**
 * v4.138 — Test dell'IDENTITA' del canale degli avvisi.
 *
 * Nessuna dipendenza nuova: il file verificato (src/lib/canale-avvisi.ts)
 * e' PURAMENTE calcolatorio (zero import di React Native / expo / Firebase,
 * come badge-conto.ts), quindi lo compila il TypeScript gia' presente nel
 * repo e lo verifica node:assert. Gira ovunque: qui, sul PC, in CI.
 *
 * Il caso che deve restare vero per sempre: il canale delle sveglie e'
 * 'pfc-alerts-v4' (quarta generazione, dopo il caso reale del 24/12/2026:
 * sveglia muta al primo mattino dopo l'aggiornamento 1.88.37), e la
 * decisione "serve ricreare da zero?" e' assennata: dopo un aggiornamento
 * SI (il telefono puo' aver toccato i canali all'install), alla prima
 * installazione SI (niente fiducia), a versione identica NO (cancellare
 * il canale a ogni apertura farebbe sparire gli avvisi in vassoio).
 *
 * Uso:  node scripts/test-canale.cjs
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'pfc-canale-test-'));

try {
  // Compila SOLO il file puro (niente bundler, niente telefono).
  execFileSync(
    'npx',
    [
      'tsc',
      'src/lib/canale-avvisi.ts',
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

  const {
    CANALE_AVVISI,
    CANALE_AVVISI_PRECEDENTE,
    CHIAVE_VERSIONE_CANALE,
    serveRicreazioneCanale,
  } = require(path.join(OUT, 'canale-avvisi.js'));

  // --- l'identita' del canale: il valore che il telefono deve sentire ---
  assert.strictEqual(CANALE_AVVISI, 'pfc-alerts-v4', 'il canale delle sveglie e\' v4');
  assert.strictEqual(CANALE_AVVISI_PRECEDENTE, 'pfc-alerts-v3', 'il vecchio canale resta noto (da cancellare)');
  assert.strictEqual(
    CHIAVE_VERSIONE_CANALE,
    '@pfc/canale-versione-app/',
    'la chiave della versione e\' nell\'interno dell\'app (@pfc/)'
  );

  // --- serveRicreazioneCanale: la decisione dopo l'aggiornamento ---
  assert.strictEqual(
    serveRicreazioneCanale(null, '1.88.38'),
    true,
    'memoria assente (prima installazione) = ricrea (niente fiducia)'
  );
  assert.strictEqual(
    serveRicreazioneCanale(undefined, '1.88.38'),
    true,
    'memoria undefined = ricrea'
  );
  assert.strictEqual(
    serveRicreazioneCanale('', '1.88.38'),
    true,
    'memoria vuota = ricrea'
  );
  assert.strictEqual(
    serveRicreazioneCanale('1.88.37', '1.88.38'),
    true,
    'versione cambiata (aggiornamento appena fatto) = RICREA: e\' il caso reale del 24/12/2026'
  );
  assert.strictEqual(
    serveRicreazioneCanale('1.88.38', '1.88.38'),
    false,
    'stessa versione = niente ricreazione forzata (vale la v4.129 di ogni giro)'
  );
  assert.strictEqual(
    serveRicreazioneCanale('1.88.38', '1.88.38'),
    false,
    'ri-chiamata nello stesso giro = stessa decisione (deterministica)'
  );

  console.log('test-canale: OK (9 controlli)');
} finally {
  fs.rmSync(OUT, { recursive: true, force: true });
}
