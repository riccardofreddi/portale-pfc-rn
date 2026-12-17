/**
 * v4.126 — IL PALLINO NUMERATO SULL'ICONA DELL'APP (come WhatsApp).
 *
 * La domanda dell'utente: "perche' non arriva il pallino rosso sopra
 * l'icona quando c'e' un nuovo messaggio o notifica, come su WhatsApp?".
 * Risposta tecnica: il pallino CON NUMERO non e' una notifica, e' un
 * CONTATORE che l'app deve scrivere sul launcher del telefono. Il pezzo
 * nativo che lo scrive (ExpoBadgeModule, con i traduttori per Samsung,
 * Xiaomi, Huawei e via dicendo) e' dentro l'app da sempre (e' nella lista
 * dei 12 moduli del gate v3.4): mancava solo il codice che lo chiama.
 * Questo file e' quel codice.
 *
 * REGOLE:
 * - il numero e' la COPIA FEDELE dei due contatori che l'app mostra
 *   gia' (campanella in alto + tab Messaggi): nessuna aritmetica propria,
 *   niente incrementi a mano che si possono sbagliare. La sorgente e' il
 *   server, il mirror avviene nello store (src/store/auth.ts) dentro i
 *   due setter dei contatori: OGNI aggiornamento dei contatori (poll dei
 *   30 secondi, ritorno sull'app, push con app aperta, lettura in
 *   campanella, "Segna tutte", cancellazioni, uscita dall'account) aggiorna
 *   anche il pallino, senza che nessun chiamante se ne debba occupare;
 * - a app CHIUSA JavaScript non gira: un arrivo nelle ore in cui l'app e'
 *   spenta compare nella barra di sistema (il puntino che Android mette
 *   da solo, dove il telefono lo mostra) e il NUMERO si allinea al giro
 *   dopo (30 secondi a app aperta, o alla riapertura). Onesto: il pallino
 *   scrive solo numeri che sa essere veri, non indovina;
 * - MAI un errore visibile: se il launcher del telefono non supporta i
 *   badge (oggi raro: i traduttori nativi coprono i brand principali) o il
 *   modulo manca, tutto resta com'era e basta;
 * - il pallino non sostituisce le notifiche: e' la terza spia (notifiche
 *   in barra + campanella in app + pallino sull'icona).
 *
 * Il calcolo del numero sta in badge-conto.ts (file puro, verificato da
 * scripts/test-badge.cjs); qui c'e' solo il ponte verso il telefono.
 */
import { caricaModuloNotifiche, seiSubitoDopoUnaPresentazione } from './notifiche';
import { contoBadge } from './badge-conto';

export { contoBadge, contoNonLette, MASSIMO_BADGE } from './badge-conto';

/**
 * Scrive il numero sul pallino dell'icona. Chiamato dallo store a ogni
 * aggiornamento dei due contatori; mai lanciare errori.
 *
 * v4.132 — IL PALLINO A ZERO NON AZZERRA PIU' LA BARRA. Su Android expo
 * implementa setBadgeCountAsync(0) con NotificationManager.cancelAll()
 * (sorgente 0.29.14, BadgeHelper.setBadgeCount): fino alla v4.131 OGNI
 * azzera-pallino cancellava TUTTE le notifiche dell'app ancora in barra.
 * Il caso reale del 17/12 ore 23:11: la notifica di prova dell'Impostazioni
 * veniva pubblicata (log "avviso mostrato a app aperta") e CANCELLATA
 * ~250ms dopo dal pallino che si azzera quando il giro della push aggiornava
 * i contatori (la push di prova non è un avviso in campanella: il conto
 * resta 0). Android ha annotato "Cannot find enqueued record for key" e le
 * statistiche dicevano enqueued 4 / posted 1 / removed 4: tre tentativi,
 * tre morti premature, il cliente non ha visto NIENTE. Stesso colpo alle
 * sveglie 08:30 e agli avvisi in barra quando tutto era già letto. La
 * campanella sembrava funzionare solo perché il suo giro NON aggiorna il
 * pallino. Da qui: il pallino a zero si azzerra SOLO a barra vuota, e mai
 * nei 20 secondi dopo una presentazione (seiSubitoDopoUnaPresentazione,
 * in notifiche.ts: l'avviso appena spinto può non essere ancora visibile
 * alla lettura della barra — sono i ~250ms del caso reale). Il pallino si
 * riallinea da solo al giro successivo con la barra vuota (poll dei 30s,
 * letture in campanella, tocchi sugli avvisi): nessun contatore cambia
 * semantica, nessuna notifica muore di più.
 */
export async function aggiornaBadge(
  nNotifiche: number,
  nMessaggiNonLetti: number,
): Promise<void> {
  try {
    const Notifications = await caricaModuloNotifiche();
    if (!Notifications) return;
    const conto = contoBadge(nNotifiche, nMessaggiNonLetti);
    if (conto > 0) {
      // Numero vero: expo passa da ShortcutBadger (il pallino del launcher)
      // e NON tocca le notifiche in barra: strada di sempre, sicura.
      await Notifications.setBadgeCountAsync(conto);
      return;
    }
    // conto === 0: prima di toccare qualsiasi cosa, proteggi la barra.
    if (seiSubitoDopoUnaPresentazione()) return;
    const presenti = await Notifications.getPresentedNotificationsAsync().catch(
      () => null,
    );
    // null = lettura fallita o non disponibile: sicurezza prima di tutto,
    // l'azzera riparte al giro dopo.
    if (presenti === null) return;
    if (presenti.length > 0) return;
    // Barra davvero vuota: cancelAll (il "0" di expo) non tocca nulla di
    // visibile e azzera il pallino su ogni launcher, come sempre.
    await Notifications.setBadgeCountAsync(0);
  } catch {
    // best-effort: il pallino non puo' mai rompere niente
  }
}

/**
 * Azzera il pallino (uscita dall'account / cambio account).
 * v4.132: qui l'azzera BRUTALE di expo (il "0" = cancelAll) resta VOLUTO:
 * a cambio account gli avvisi del vecchio non devono restare in barra
 * (privacy, scelta gia' della v4.126). Il cambio account è l'unico posto
 * dove cancellare la barra è il comportamento richiesto.
 */
export async function svuotaBadge(): Promise<void> {
  try {
    const Notifications = await caricaModuloNotifiche();
    if (!Notifications) return;
    await Notifications.setBadgeCountAsync(0);
  } catch {
    // best-effort
  }
}
