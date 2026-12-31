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
 *
 * v4.140 — IL CASO REALE DEL 31/12/2026 HA CORRETTO IL MODO: la
 * ricreazione NON è più del JavaScript ma del NATIVO
 * (DiagnosticaNotificheModule.ricreaCanaliSveglie, chiamata da
 * preparaNotifiche e da garantisciCanaleAvvisi), per DUE motivi:
 *   1) IL SUONO: le create di expo senza il campo "sound" nascono canali
 *      MUTE e Android congela alla prima creazione — la ricreazione JS
 *      della v4.138 aveva sostituito il canale sano (scritto nativo a
 *      processo avviato, con suono esplicito) con uno muto congelato;
 *   2) LE SVEGLIE ORFANE: cancellare "pfc-alerts-v3" prima che la sync
 *      abbia RIARMATO tutte le sveglie su v4 lascia le sveglie armate
 *      dalle versioni precedenti puntate a un canale CHE NON ESISTE PIU'
 *      — Android lascia cadere in silenzio quelle notifiche, e la sveglia
 *      delle 08:30 del 31/12 non è mai comparsa (la sync può morire in
 *      mezzo: rete lenta, app chiusa subito dopo la Prova suono).
 * Il contratto — CHI si può cancellare e chi MAI — vive qui sotto in
 * CANALI_MAI_CANCELLATI e viene verificato ad ogni giro da
 * scripts/test-canale.cjs: cancellare v3 o v2 deve essere IMPOSSIBILE
 * per sempre, per design e per test.
 */

/** Il canale che TUTTE le sveglie e gli avvisi dell'app usano da oggi. */
export const CANALE_AVVISI = 'pfc-alerts-v4';

/** Il canale della v4.126–v4.137: la RETE DELLE SVEGLIE ORFANE.
 *  v4.138 lo cancellava al primo giro dopo l'aggiornamento: era il difetto
 *  del 31/12/2026 (sveglia caduta nel vuoto su un canale cancellato). Da
 *  v4.140 non viene MAI cancellato dal JavaScript né dal nativo: se manca
 *  viene ricreato sano, e le sveglie armate dalle versioni precedenti lo
 *  trovano sempre esistente. */
export const CANALE_AVVISI_PRECEDENTE = 'pfc-alerts-v3';

/**
 * v4.140 — IL CONTRATTO DELLE CANCELAZIONI, verificato da test-canale.cjs.
 * I canali che NESSUN codice dell'app può cancellare, in nessun percorso:
 * - v3: le sveglie armate dalle versioni precedenti (o orfane di una sync
 *   interrotta) puntano qui — cancellarlo = farle cadere nel vuoto;
 * - v2: le push del SERVER a app chiusa (nuovi documenti, messaggi,
 *   scadenze) — i telefoni non aggiornati non avrebbero un canale nuovo
 *   e le loro push cadrebbero nel canale di riserva di Firebase.
 * L'unico canale cancellabile è quello della versione CORRENTE (v4):
 * cancellato SOLO dalla riparazione nativa, SOLO per essere immediatamente
 * ricreato col suono esplicito nello stesso gesto.
 */
export const CANALI_MAI_CANCELLATI: readonly string[] = [
  CANALE_AVVISI_PRECEDENTE,
  'pfc-alerts-v2',
];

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
