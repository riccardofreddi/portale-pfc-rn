/**
 * v4.138 — LA PORTA JAVASCRIPT VERSO IL PING NATIVO DELLE 08:32.
 *
 * Perche' esiste: il caso reale del 30/12/2026. La sveglia delle 08:30
 * arriva PUNTUALE, il telefono non apre l'app e non tocca niente (il
 * realme l'aveva killata di notte): nessun JavaScript vivo = nessuna
 * conferma al server, e la push di riserva e' partita alle 10:05 come
 * SECONDA NOTIFICA davanti all'utente. Il rimedio e' nativo (il ping
 * scatta a JavaScript morto: AllarmeConfermaModule.kt +
 * ConfermaAllarmeReceiver.kt, schedulato con lo stesso AlarmManager
 * esatto delle sveglie expo). Questo modulo e' SOLO la porta:
 * verifica che il modulo nativo esista e parli (regola v3.4: gate sul
 * METODO, non solo sul modulo — le copie vecchie compilano il bridge
 * senza i metodi nuovi) e aggiusta le risposte: MAI un errore al
 * chiamante, false/null su qualunque problema.
 *
 * I nomi seguono il contratto nativo:
 *   programmaConferma(codice, quandoMs, scattoMs, titolo, testo, giorno,
 *                     url, cookie, corpo) -> boolean
 *   cancellaConferma(codice) -> boolean
 *   svegliaScattata(codice) -> giorno ISO o null
 *   rapportoConferma() -> rapporto delle finestre (stringa) o null
 *   cancellaTutteConferme() -> boolean
 */
import { NativeModules, Platform } from 'react-native';

/** Il contratto del modulo nativo (AllarmeConfermaModule.kt). */
type ModuloAllarmeConferma = {
  programmaConferma: (
    codice: string,
    quandoMs: number,
    scattoMs: number,
    titolo: string,
    testo: string,
    giorno: string,
    url: string,
    cookie: string,
    corpo: string,
  ) => Promise<boolean>;
  cancellaConferma: (codice: string) => Promise<boolean>;
  svegliaScattata: (codice: string) => Promise<string | null>;
  rapportoConferma: () => Promise<string | null>;
  cancellaTutteConferme: () => Promise<boolean>;
};

/** Il nome registrato nel bridge (MainApplication.kt). */
const NOME_MODULO = 'AllarmeConferma';

/**
 * Il modulo nativo SE esiste e SE parla (tutti e cinque i metodi: il
 * gate v3.4 guarda il METODO, non solo il modulo). Altrimenti null.
 */
function modulo(): ModuloAllarmeConferma | null {
  try {
    if (Platform.OS !== 'android') return null;
    const m = NativeModules[NOME_MODULO] as
      | (Partial<ModuloAllarmeConferma> | undefined)
      | undefined;
    if (
      !m ||
      typeof m.programmaConferma !== 'function' ||
      typeof m.cancellaConferma !== 'function' ||
      typeof m.svegliaScattata !== 'function' ||
      typeof m.rapportoConferma !== 'function' ||
      typeof m.cancellaTutteConferme !== 'function'
    ) {
      return null;
    }
    return m as ModuloAllarmeConferma;
  } catch {
    return null;
  }
}

/**
 * Arma il ping nativo per UNA sveglia (giorno stesso o preallarme): scatta
 * quandoMs (il momento della sveglia + il ritardo scelto dal chiamante),
 * verifica la barra su titolo e testo esatti e conferma al server con il
 * cookie passato qui (fresco all'armatura).
 * v4.143 — scattoMs: l'EPOCA DELLA SVEGLIA (senza ritardo): la soglia che
 * autorizza il receiver alla conferma SENZA barra quando il momento e'
 * passato (l'utente ha svazzato: l'aveva). false su ogni problema:
 * la sveglia expo e' gia' armata a prescindere.
 */
export async function programmaConfermaAllarme(p: {
  codice: string;
  quandoMs: number;
  scattoMs: number;
  titolo: string;
  testo: string;
  giorno: string;
  url: string;
  cookie: string;
  corpo: string;
}): Promise<boolean> {
  const m = modulo();
  if (!m) return false;
  try {
    return (
      await m.programmaConferma(
        p.codice,
        p.quandoMs,
        p.scattoMs,
        p.titolo,
        p.testo,
        p.giorno,
        p.url,
        p.cookie,
        p.corpo,
      )
    ) === true;
  } catch {
    return false;
  }
}

/** Spegne il ping di UNA sveglia (cancellazione, pagamento, sync). */
export async function cancellaConfermaAllarme(codice: string): Promise<boolean> {
  const m = modulo();
  if (!m) return false;
  try {
    return (await m.cancellaConferma(codice)) === true;
  } catch {
    return false;
  }
}

/**
 * Il segno del receiver: "scattato/<codice>" = giorno ISO scritto quando
 * la sveglia era DAVVERO in barra (verifica nativa alle 08:32). La sync
 * lo usa per non ripetere l'avviso alla prima apertura del mattino.
 * null = nessun segno (o modulo assente): comportamento di sempre.
 */
export async function svegliaScattataNativa(codice: string): Promise<string | null> {
  const m = modulo();
  if (!m) return null;
  try {
    const v = await m.svegliaScattata(codice);
    return typeof v === 'string' && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

/**
 * v4.143 — IL RAPPORTO DELLE FINESTRE: le ultime righe scritte dal
 * receiver (data+ora, W1..W5, barra=si/no momento-passato, POST=esito).
 * Serve a LEGGERE cosa e' successo la mattina (chi svazza, chi no, se il
 * POST e' arrivato) invece di indovinarlo. null = nessun rapporto o
 * modulo assente: mai un errore (regola v3.4).
 */
export async function leggiRapportoConferma(): Promise<string | null> {
  const m = modulo();
  if (!m) return null;
  try {
    const v = await m.rapportoConferma();
    return typeof v === 'string' && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

/** Spegne TUTTI i ping (logout, cambio account, promemoria spenti). */
export async function cancellaTutteConferme(): Promise<boolean> {
  const m = modulo();
  if (!m) return false;
  try {
    return (await m.cancellaTutteConferme()) === true;
  } catch {
    return false;
  }
}
