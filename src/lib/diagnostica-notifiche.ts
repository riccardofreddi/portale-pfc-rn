/**
 * v4.130 — PONTE VERSO IL MODULO NATIVO "DiagnosticaNotifiche".
 *
 * Cosa fa il nativo (DiagnosticaNotificheModule.kt): legge gli interruttori
 * che SOLO Android conosce e che il JavaScript non puo' vedere da nessuna
 * parte — Non disturbare (filtro zen), telefono in silenzioso/vibrazione,
 * volume delle notifiche, restrizioni di batteria, filtri del produttore,
 * piu' la seconda opinione nativa sulla ricerca in barra.
 *
 * Perche' un file dedicato: la regola della v3.4 vale qui come per le
 * notifiche — il modulo nativo esiste SOLO nell'app compilata con il codice
 * nuovo. Su vecchie copie, su iOS o se il ponte non lo espone, l'app non
 * deve CRASHARE e nemmeno stampare errori: il gate qui sotto risponde
 * semplicemente null e il rapporto della prova dice "non verificabile".
 *
 * v4.131 — oltre a LEGGERE, il modulo APRE LA STRADA per l'unico
 * interruttore che resta chiuso sul caso reale del 14/12 (realme RMX3363:
 * push arrivata e mostrata, canale sano, ma batteria con restrizioni —
 * che realme riattiva a ogni reinstallazione dell'APK): due funzioni
 * nuove APRONO la finestra ufficiale di Android per l'esenzione batteria
 * (richiediBatteriaLibera) e la pagina "Avvio automatico" del produttore
 * (apriAvvioAutomatico). Nessuna impostazione cambia da sola: decide
 * sempre il tocco dell'utente su una finestra DI ANDROID.
 *
 * ZERO scritture dietro le spalle, CON UN'ECCEZIONE voluta e limitata
 * (v4.140): ricreaCanaliSveglieNative tocca SOLO i canali che l'app
 * possiede ("pfc-alerts-v4" cancellato e ricreato col suono esplicito,
 * "pfc-alerts-v3" creato SOLO se manca — mai cancellato: e' la rete
 * delle sveglie orfane, caso reale del 31/12/2026). E' lo stesso gesto
 * che MainActivity compie a ogni processo, reso chiamabile a JS vivo:
 * senza di lui, l'unica riparazione JS possibile nasceva MUTA (expo
 * senza campo sound) e Android la congelava.
 */
import { NativeModules } from 'react-native';

/** I fatti di sistema letti dal nativo (valori: vedi il Kotlin). */
export type StatoSistemaNotifiche = {
  /** Filtro "Non disturbare" corrente: 0 tutto libero, 1 solo priorita',
   *  2 silenzio totale, 3 solo sveglie, 4 ignoto. */
  filtroDnd: number;
  /** true: Non disturbare sta zittendo gli avvisi ORA. */
  dndAttivo: boolean;
  /** true: Android ha TUTTE le notifiche in pausa in questo momento. */
  notificheInPausa: boolean;
  /** Ringer: 0 silenzioso, 1 vibrazione, 2 normale, -1 non letto. */
  ringer: number;
  /** Volume del canale "Notifiche" (0..volumeMassimo, -1 non letto). */
  volumeNotifiche: number;
  /** Volume massimo del canale "Notifiche" (-1 non letto). */
  volumeMassimo: number;
  /** true: l'app NON e' esclusa dall'ottimizzazione della batteria. */
  batteriaProtetta: boolean;
  /** Produttore/modello (es. "samsung" "SM-A546B"): i filtri OEM hanno
   *  nomi diversi per produttore e la diagnosi li puo' nominare. */
  fabbrica: string;
  modello: string;
  /** Lettura NATIVA del canale "pfc-alerts-v4" (seconda opinione su expo;
   *  v4.138: prima era v3 — il canale che l'aggiornamento 1.88.37 aveva
   *  lasciato muto sul telefono dell'utente). */
  canaleEsiste: boolean;
  /** Importanza reale di Android per il canale (0 = NONE, 4 = HIGH...). */
  canaleImportanza: number;
  /** Il canale ha un suono (seconda opinione su expo). */
  canaleSuono: boolean;
};

type ModuloDiagnostica = {
  statoSistema: () => Promise<StatoSistemaNotifiche>;
  notificaPresente: (titolo: string) => Promise<boolean>;
  // v4.131: presenti SOLO nelle app compilate con la v4.131 (il gate
  // sotto controlla il metodo, non solo il modulo: su un'app v4.130
  // queste funzioni restano null senza mai lanciare errori).
  apriBatteria?: () => Promise<string>;
  apriAvvioAutomatico?: () => Promise<string>;
  // v4.140: presente SOLO nelle app compilate con la v4.140 (il gate
  // sotto controlla il metodo: su copie precedenti resta assente e il
  // chiamante fa la sua riparazione expo di riserva, mai un errore).
  ricreaCanaliSveglie?: () => Promise<boolean>;
};

/** Esito di richiediBatteriaLibera (vedi il commento della funzione). */
export type EsitoBatteria = 'libera' | 'richiesta' | 'dettagli' | 'impossibile';

/** Esito di apriAvvioAutomatico (vedi il commento della funzione). */
export type EsitoAvvio = 'aperto' | 'dettagli' | 'impossibile';

function prendiModulo(): ModuloDiagnostica | null {
  try {
    // Il modulo nativo esiste solo nell'app compilata con la v4.130:
    // il gate silenzioso esclude vecchie copie, iOS e ponti che non lo
    // espongono, senza mai lanciare errori.
    const ponte = NativeModules as unknown as Record<string, unknown>;
    const modulo = ponte['DiagnosticaNotifiche'] as ModuloDiagnostica | undefined;
    if (modulo && typeof modulo.statoSistema === 'function') {
      return modulo;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Legge gli interruttori di sistema. null: modulo assente (vecchia copia,
 * iOS) o lettura fallita — il rapporto della prova sa dire "non verificabile".
 */
export async function leggiStatoSistemaNotifiche(): Promise<StatoSistemaNotifiche | null> {
  const modulo = prendiModulo();
  if (!modulo) return null;
  try {
    const stato = await modulo.statoSistema();
    if (!stato || typeof stato !== 'object') return null;
    return stato;
  } catch {
    return null;
  }
}

/**
 * Seconda opinione NATIVA sulla presenza in barra della notifica col titolo
 * dato (stesso giro di getPresentedNotificationsAsync ma con i extras
 * grezzi di Android). true/false, null se non verificabile.
 */
export async function notificaPresenteNativa(titolo: string): Promise<boolean | null> {
  const modulo = prendiModulo();
  if (!modulo || typeof modulo.notificaPresente !== 'function') return null;
  const cercato = String(titolo ?? '').trim();
  if (!cercato) return null;
  try {
    return (await modulo.notificaPresente(cercato)) === true;
  } catch {
    return null;
  }
}

/**
 * v4.131 — UN TOCCO per l'interruttore "Batteria: con restrizioni" che il
 * rapporto nomina. Apre la FINESTRA UFFICIALE di Android
 * (ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS): l'utente tocca "Consenti"
 * e l'app esce dal risparmio energetico — la strada che su realme si
 * riapre a ogni aggiornamento. Esiti:
 * - "libera": il nativo dice che l'app e' GIA' senza restrizioni (niente
 *   finestra: il rapporto si aggiorna da solo al rientro).
 * - "richiesta": la finestra e' partita (decide il tocco dell'utente).
 * - "dettagli": la skin non ha la finestra -> aperta la pagina dettagli
 *   dell'app (dove la voce Batteria porta a "Senza restrizioni").
 * - "impossibile": nemmeno i dettagli sono partiti.
 * null: modulo o metodo assente (copie v4.130 e prima, iOS) o errore —
 * il rapporto resta come era, MAI un errore a valle.
 */
export async function richiediBatteriaLibera(): Promise<EsitoBatteria | null> {
  const modulo = prendiModulo();
  if (!modulo || typeof modulo.apriBatteria !== 'function') return null;
  try {
    const esito = await modulo.apriBatteria();
    if (
      esito === 'libera' ||
      esito === 'richiesta' ||
      esito === 'dettagli' ||
      esito === 'impossibile'
    ) {
      return esito;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * v4.131 — La pagina "Avvio automatico" del produttore (realme UI/ColorOS,
 * OPPO, MIUI, EMUI): dove l'interruttore che NESSUNA API legge si nasconde
 * — il caso realme: Batteria "Senza restrizioni" non basta se l'Avvio
 * automatico resta chiuso. Esiti: "aperto" (una pagina nota e' partita),
 * "dettagli" (nessuna: aperta la pagina dettagli dell'app, la via normale
 * — i nomi cambiano a ogni versione di skin), "impossibile". null se il
 * modulo o il metodo non esistono o il nativo rifiuta: mai errori.
 */
export async function apriAvvioAutomatico(): Promise<EsitoAvvio | null> {
  const modulo = prendiModulo();
  if (!modulo || typeof modulo.apriAvvioAutomatico !== 'function') return null;
  try {
    const esito = await modulo.apriAvvioAutomatico();
    if (esito === 'aperto' || esito === 'dettagli' || esito === 'impossibile') {
      return esito;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * v4.140 — LA RIPARAZIONE NATIVA DEI CANALI DELLE SVEGLIE, a JS vivo.
 *
 * true: il nativo ha cancellato/ricreato "pfc-alerts-v4" col suono
 * ESPLICITO del telefono e, se mancava, ha creato "pfc-alerts-v3" sano.
 * false: modulo o metodo assente (copie precedenti, iOS), nativo che
 * rifiuta o errore — il chiamante fa la sua strada expo di riserva.
 * MAI un errore a valle (regola v3.4).
 *
 * Perche' serve il nativo: le create di expo SENZA il campo sound nascono
 * canali MUTE e Android congela le impostazioni alla prima creazione — la
 * ricreazione JS della v4.138 aveva quindi sostituito il canale sano con
 * uno muto, e cancellando v3 aveva lasciato le sveglie armate puntate a un
 * canale che non esisteva piu' (sveglia delle 08:30 caduta nel vuoto il
 * 31/12/2026). Solo il nativo scrive il suono come MainActivity.kt.
 */
export async function ricreaCanaliSveglieNative(): Promise<boolean> {
  const modulo = prendiModulo();
  if (!modulo || typeof modulo.ricreaCanaliSveglie !== 'function') {
    return false;
  }
  try {
    return (await modulo.ricreaCanaliSveglie()) === true;
  } catch {
    return false;
  }
}

/**
 * v4.130: la riga-FACTS del rapporto: telefono, Non disturbare, volume
 * notifiche, ringer, batteria — tutto in una frase corta. null se il
 * modulo non e' disponibile: il rapporto allora resta come nella v4.129.
 */
export function descriviStatoSistema(stato: StatoSistemaNotifiche): string {
  const pezzi: string[] = [];
  pezzi.push(`Telefono: ${stato.fabbrica || 'sconosciuto'} ${stato.modello || ''}`.trimEnd());
  pezzi.push(
    stato.dndAttivo
      ? 'Non disturbare: ACCESO'
      : 'Non disturbare: spento',
  );
  if (stato.volumeNotifiche >= 0 && stato.volumeMassimo > 0) {
    pezzi.push(`Volume notifiche: ${stato.volumeNotifiche}/${stato.volumeMassimo}`);
  }
  if (stato.ringer === 0) pezzi.push('Modalità: SILENZIOSO');
  else if (stato.ringer === 1) pezzi.push('Modalità: vibrazione');
  pezzi.push(stato.batteriaProtetta ? 'Batteria: con restrizioni' : 'Batteria: senza restrizioni');
  return pezzi.join(' — ');
}
