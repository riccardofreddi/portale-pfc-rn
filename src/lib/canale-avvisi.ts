/**
 * v4.138 — L'IDENTITA' DEL CANALE DEGLI AVVISI, tutta in un modulo PURO
 * (zero import di React Native / expo: si verifica in CI e ovunque con
 * node, come badge-conto.ts del test-badge).
 *
 * PERCHE' UN CANALE NUOVO (la quarta versione): il caso reale del
 * 24/12/2026, primo mattino dopo l'aggiornamento 1.88.37. La sveglia
 * delle 08:30 arriva PUNTUALE, col testo giusto ("Scadenza oggi") e
 * nessun doppione — ma MUTA. Il canale "pfc-alerts-v3" era nato
 * perfetto (v4.126: importanza alta, vibrazione, suono ESPLICITO scritto
 * in MainActivity.kt) e la verifica v4.129 lo trovava sano a ogni
 * apertura. Il telefono realme dell'utente (RMX3363) però riarma le
 * restrizioni batteria a OGNI installazione di un APK (v4.131) e il
 * 24/12 si è visto che DOPO un aggiornamento il sistema può toccare
 * (o riconfigurare a modo suo) anche il canale delle notifiche. Android
 * poi CONGELA le impostazioni di un canale alla sua prima creazione:
 * nessun create successivo le cambia, e la lettura expo può dire "sano"
 * mentre il telefono suona diversamente — la v4.129, da sola, non basta.
 *
 * La difesa è quella che in questa storia ha sempre funzionato (v3 era
 * nata esattamente per lo stesso motivo): un ID NUOVO, che sul telefono
 * NON esiste. Un canale nuovo nasce SEMPRE con le impostazioni scritte
 * nel codice, qualunque cosa il sistema abbia fatto ai vecchi. Lo creano
 * in tre momenti indipendenti:
 *   - MainActivity.kt, a ogni processo avviato (suono ESPLICITO);
 *   - CanaliRinnovatiReceiver.kt, a OGNI aggiornamento dell'APK
 *     (MY_PACKAGE_REPLACED: cancella e ricrea i canali prima ancora che
 *     JavaScript parta — copre anche chi aggiorna e non riapre l'app:
 *     le sveglie armate dalla versione precedente puntano al canale
 *     precedente e trovano un canale ricreato da zero, sano);
 *   - preparaNotifiche(), dal JavaScript (come v3: per i percorsi che
 *     partono senza Activity, es. sveglia a processo freddo).
 *
 * CHIAVE_VERSIONE_CANALE + serveRicreazioneCanale(): preparaNotifiche
 * ricorda in AsyncStorage la versione installata all'ultimo giro; se è
 * cambiata (aggiornamento appena fatto) NON si fida della lettura: il
 * canale nuovo viene CANCELLATO e RICREATO da zero prima che la sync
 * riarmi le sveglie (che così nascono tutte sul canale fresco). È la
 * stessa filosofia della v4.131 sul lato batteria: all'aggiornamento
 * uno NON si fida, risistema da solo.
 */

/** Il canale che TUTTE le sveglie e gli avvisi dell'app usano da oggi. */
export const CANALE_AVVISI = 'pfc-alerts-v4';

/** Il canale della v4.126–v4.137: resta un'ombra da cancellare (la
 *  preparaNotifiche lo elimina al primo giro dopo l'aggiornamento). */
export const CANALE_AVVISI_PRECEDENTE = 'pfc-alerts-v3';

/** Chiave AsyncStorage: l'ultima versione installata vista dal canale. */
export const CHIAVE_VERSIONE_CANALE = '@pfc/canale-versione-app/';

/**
 * La decisione: serve cancellare e ricreare il canale da zero?
 *  - memoria assente (prima installazione, storage pulito): SI, niente
 *    fiducia — il costo è un create, il beneficio è la certezza;
 *  - versione salvata diversa da quella installata (app appena
 *    aggiornata): SI, è il caso reale del 24/12/2026;
 *  - stessa versione: NO — vale la lettura/riparazione v4.129 di ogni
 *    giro, senza cancellare il canale a ogni apertura (cancellarlo
 *    farebbe sparire gli avvisi ancora in vassoio).
 */
export function serveRicreazioneCanale(
  salvata: string | null,
  attuale: string,
): boolean {
  if (!salvata) return true;
  return salvata !== attuale;
}
