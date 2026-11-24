/**
 * v4.126 — Conteggio per il BADGE dell'icona (il pallino numerato come
 * WhatsApp). File PURAMENTE CALCOLATORIO: nessun import di React Native,
 * di expo o di Firebase — viene compilato e verificato da
 * scripts/test-badge.cjs senza telefono, senza emulatore, senza rete.
 *
 * La regola del numero:
 * - il pallino mostra le COSE NUOVE da guardare: notifiche non lette della
 *   campanella + messaggi non letti (esattamente i due contatori che
 *   l'app mostra gia' in alto: campanella dorata e tab Messaggi);
 * - MAI sotto zero, MAI oltre il massimo che un launcher sa mostrare
 *   (99: la stessa soglia che usa WhatsApp, sopra esce "99+").
 */

/**
 * Numero di voci NON lette. "letta" assente o null conta come NON letta:
 * e' la regola gia' usata dall'app (filter((n) => !n.letta)) — una voce
 * che non dichiara di essere letta va vista, non nascosta.
 */
export function contoNonLette<T extends { letta?: boolean | null }>(
  lista: ReadonlyArray<T>,
): number {
  let conto = 0;
  for (const voce of lista) {
    if (voce && !voce.letta) conto++;
  }
  return conto;
}

/** Massimo mostrato nel pallino (oltre: i numeri non ci stanno piu'). */
export const MASSIMO_BADGE = 99;

/** Addenda sicura di un contatore: non-numeri e negativi valgono zero,
 *  i decimali si arrotondano per difetto (i contatori sono interi). */
function interoValido(n: unknown): number {
  const numero = Number(n);
  if (!Number.isFinite(numero)) return 0;
  return Math.max(0, Math.trunc(numero));
}

/**
 * Il numero che va scritto sul pallino dell'icona: notifiche non lette +
 * messaggi non letti, capato a MASSIMO_BADGE. Mai un numero assurdo (NaN,
 * negativo, enorme) finisce sul telefono.
 */
export function contoBadge(
  nNotifiche: number,
  nMessaggiNonLetti: number,
): number {
  const tot = interoValido(nNotifiche) + interoValido(nMessaggiNonLetti);
  return Math.min(MASSIMO_BADGE, tot);
}
