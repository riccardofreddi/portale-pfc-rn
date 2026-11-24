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
import { caricaModuloNotifiche } from './notifiche';
import { contoBadge } from './badge-conto';

export { contoBadge, contoNonLette, MASSIMO_BADGE } from './badge-conto';

/**
 * Scrive il numero sul pallino dell'icona. Chiamato dallo store a ogni
 * aggiornamento dei due contatori; mai lanciare errori.
 */
export async function aggiornaBadge(
  nNotifiche: number,
  nMessaggiNonLetti: number,
): Promise<void> {
  try {
    const Notifications = await caricaModuloNotifiche();
    if (!Notifications) return;
    await Notifications.setBadgeCountAsync(
      contoBadge(nNotifiche, nMessaggiNonLetti),
    );
  } catch {
    // best-effort: il pallino non puo' mai rompere niente
  }
}

/** Azzera il pallino (uscita dall'account / cambio account). */
export async function svuotaBadge(): Promise<void> {
  try {
    const Notifications = await caricaModuloNotifiche();
    if (!Notifications) return;
    await Notifications.setBadgeCountAsync(0);
  } catch {
    // best-effort
  }
}
