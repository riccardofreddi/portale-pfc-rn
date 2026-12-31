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
 * v4.140 — i NUOVI controlli (il caso reale del 31/12/2026: sveglia delle
 * 08:30 MAI comparsa, perche' la ricreazione JS della v4.138 cancellava il
 * canale v3 lasciando le sveglie armate puntate a un canale inesistente, e
 * ricreava v4 senza suono): il contratto delle cancellazioni. I canali in
 * CANALI_MAI_CANCELLATI non possono essere cancellati da NESSUN percorso
 * del codice: v3 (la rete delle sveglie orfane) e v2 (le push del server);
 * e l'unico cancellabile resta v4, solo per essere subito ricreato col
 * suono esplicito dalla riparazione NATIVA.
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
    CANALI_MAI_CANCELLATI,
    CHIAVE_VERSIONE_CANALE,
    serveRicreazioneCanale,
  } = require(path.join(OUT, 'canale-avvisi.js'));

  // --- l'identita' del canale: il valore che il telefono deve sentire ---
  assert.strictEqual(CANALE_AVVISI, 'pfc-alerts-v4', 'il canale delle sveglie e\' v4');
  assert.strictEqual(CANALE_AVVISI_PRECEDENTE, 'pfc-alerts-v3', 'il canale della transizione resta noto (MAI cancellabile: la rete delle sveglie orfane, caso 31/12/2026)');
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

  // --- v4.140: il contratto delle cancellazioni (il caso 31/12/2026) ---
  assert.ok(
    Array.isArray(CANALI_MAI_CANCELLATI),
    "il contratto esiste ed e' una lista"
  );
  assert.strictEqual(
    CANALI_MAI_CANCELLATI.length,
    2,
    'due canali protetti: v3 (sveglie orfane) e v2 (push server)'
  );
  assert.ok(
    CANALI_MAI_CANCELLATI.includes('pfc-alerts-v3'),
    'v3 MAI cancellabile: le sveglie armate dalle versioni precedenti puntano qui'
  );
  assert.ok(
    CANALI_MAI_CANCELLATI.includes('pfc-alerts-v2'),
    'v2 MAI cancellabile: le push del server a app chiusa lo usano'
  );
  assert.ok(
    !CANALI_MAI_CANCELLATI.includes('pfc-alerts-v4'),
    'v4 resta cancellabile (solo dalla riparazione nativa, per essere subito ricreato col suono)'
  );
  assert.ok(
    CANALI_MAI_CANCELLATI.every((id) => typeof id === 'string' && id.startsWith('pfc-alerts-')),
    'gli id protetti sono esatti (niente valori inventati)'
  );

  console.log('test-canale: OK (15 controlli) - v3 e v2 protetti per sempre');
} finally {
  fs.rmSync(OUT, { recursive: true, force: true });
}
