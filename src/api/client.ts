/**
 * API client per il backend PFC v2.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppStore } from '@/store/auth';
import type {
  AuditEntry,
  CassettoFile,
  FcmStatusResponse,
  FcmTestResponse,
  ListResponse,
  LoginResponse,
  MeResponse,
  Messaggio,
  Notifica,
  PreferitoToggleResponse,
  ScadenzaItem,
  SearchResult,
  User,
} from '@/types/api';

const API_BASE_URL = 'https://portale-pfc-v2.vercel.app';
const SESSION_COOKIE_KEY = 'pfc_session_cookie';

// v4.112: TIMEOUT su ogni richiesta. Prima nessun AbortController: con la
// rete piantata (WiFi agganciato senza internet, server che non risponde)
// la fetch restava appesa ALL'INFINITO e la schermata con lei. 20 secondi
// e' la soglia: piu' che abbondante anche su rete lenta, prima dell'appeso.
const TIMEOUT_RICHIESTA_MS = 20_000;

// v4.116: gli UPLOAD (risposte ai messaggi, Cassetto) portano file fino
// a 50 MB: su una rete lenta 20 secondi non bastavano e il caricamento
// si interrompeva sempre a meta'. Il timeout da 20 s resta per le
// richieste normali; per quelle che portano un FormData (upload) sale a
// 3 minuti, piu' che abbondante anche su rete debole.
const TIMEOUT_UPLOAD_MS = 180_000;

/**
 * v4.112: errore con lo STATUS HTTP allegato. Prima gli errori portavano
 * solo il messaggio: il resto dell'app non poteva distinguere "sessione
 * scaduta" (401) da "rete assente" (niente risposta). Chi serve lo status
 * lo legge da err.status (0 = non e' mai arrivata una risposta).
 */
export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let cachedSessionCookie: string | null = null;

async function getSessionCookie(): Promise<string | null> {
  if (cachedSessionCookie) return cachedSessionCookie;
  try {
    const v = await AsyncStorage.getItem(SESSION_COOKIE_KEY);
    cachedSessionCookie = v;
    return v;
  } catch {
    return null;
  }
}

async function setSessionCookie(value: string | null): Promise<void> {
  cachedSessionCookie = value;
  try {
    if (value) {
      await AsyncStorage.setItem(SESSION_COOKIE_KEY, value);
    } else {
      await AsyncStorage.removeItem(SESSION_COOKIE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

interface ApiFetchOptions extends RequestInit {
  auth?: boolean;
}

async function apiFetch<T = unknown>(
  path: string,
  opts: ApiFetchOptions = {},
): Promise<T> {
  const { auth = true, headers: customHeaders, ...rest } = opts;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(rest.body && !(rest.body instanceof FormData)
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...(customHeaders as Record<string, string>),
  };

  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;

  // v4.116: il cookie di sessione va SOLO al nostro backend. Prima veniva
  // allegato a QUALUNQUE richiesta, anche se il path era un URL assoluto
  // verso un dominio terzo: oggi nessuna chiamata esce dal portale, ma
  // bastava un domani con un URL esterno per spedire la sessione a un
  // host estraneo. La guardia: solo URL relativi o assoluti verso
  // API_BASE_URL (con lo slash finale, per non accettare host fatti come
  // "...vercel.app.malvagio.com").
  const cookie = await getSessionCookie();
  if (cookie && auth) {
    const stessaOrigine =
      !path.startsWith('http') ||
      url === API_BASE_URL ||
      url.startsWith(`${API_BASE_URL}/`);
    if (stessaOrigine) {
      headers.Cookie = cookie;
    }
  }

  // v4.116: timeout pieno (20 s) per le chiamate normali, 3 minuti per
  // gli upload con FormData (i 20 s tagliavano i file grandi).
  // v4.116: se il chiamante porta il SUO signal, ora si COMBINA col
  // timeout (prima lo sostituiva e il timer spariva): scatta il primo
  // dei due. Combinazione manuale perche' AbortSignal.any non esiste
  // su Hermes.
  const controller = new AbortController();
  const callerSignal = rest.signal as AbortSignal | undefined;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onCallerAbort);
    }
  }
  const timeoutMs =
    rest.body instanceof FormData ? TIMEOUT_UPLOAD_MS : TIMEOUT_RICHIESTA_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // v4.116: il timer resta acceso finche' il CORPO non e' letto (prima
  // veniva spento appena arrivavano gli header: un server che moriva a
  // meta' risposta lasciava la richiesta appesa all'infinito).
  const pulisci = () => {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  };
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(url, {
      ...rest,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });
    data = await res.json().catch(() => ({}));
  } catch (err) {
    pulisci();
    // v4.116: annullata VOLUTAMENTE dal chiamante (il suo signal): a lui
    // torna l'errore originale, non e' un problema di rete.
    if (callerSignal?.aborted) throw err;
    if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
      throw new ApiError(
        'La rete non risponde: controlla la connessione e riprova',
        0,
      );
    }
    throw err;
  }
  pulisci();

  // v4.133: il cookie di sessione si salva anche dalle risposte di
  // /api/auth/me. Dal v4.133 il server RINNOVA il token a ogni apertura
  // dell'app quando il vecchio ha almeno un giorno di vita: prima questa
  // risposta poteva portare un Set-Cookie nuovo e l'app lo BUTTAVA (il
  // salvataggio era solo per il login) - il rinnovo sarebbe valso per il
  // browser e mai per il telefono, che avrebbe continuato a girare col
  // cookie vecchio fino alla sua scadenza. La risposta user:null
  // (sessione scaduta) non porta Set-Cookie: nessun salvataggio spurio.
  if ((path === '/api/auth/login' || path === '/api/auth/me') && res.ok) {
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const match = /pfc_session=([^;]+)/.exec(setCookie);
      if (match) {
        await setSessionCookie(`pfc_session=${match[1]}`);
      }
    }
  }

  if (res.status === 401 && auth) {
    await setSessionCookie(null);
    // v4.112: il 401 e' la sessione VERAMENTE scaduta: l'app deve tornare
    // al login PULITA, non restare mezza sloggata. Prima qui si toglieva
    // SOLO il cookie: lo store restava pieno (utente, badge, pending...)
    // e le schermate continuavano a girare su API morte. reset() e' lo
    // stesso ripristino del logout manuale. Il login chiama con auth:false:
    // non passa da qui, e le richieste senza sessione (manutenzione) neanche.
    useAppStore.getState().reset();
  }

  if (!res.ok) {
    // v4.116: data puo' essere null o un tipo inatteso (JSON VALIDO ma
    // diverso da quello atteso): prima `(null as {...}).error` lanciava
    // TypeError e MASCHERAVA lo status HTTP vero.
    const errore =
      data && typeof data === 'object'
        ? (data as { error?: unknown }).error
        : undefined;
    const msg =
      typeof errore === 'string' && errore ? errore : `Errore ${res.status}`;
    // v4.112: ApiError con lo status (vedi sopra): il messaggio resta
    // identico a prima per chi lo mostra.
    throw new ApiError(msg, res.status);
  }

  return data as T;
}

export const api = {
  auth: {
    async login(username: string, password: string): Promise<LoginResponse> {
      return apiFetch<LoginResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
        auth: false,
      });
    },

    async me(): Promise<MeResponse> {
      return apiFetch<MeResponse>('/api/auth/me');
    },

    async logout(): Promise<void> {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      } finally {
        await setSessionCookie(null);
      }
    },
  },

  documenti: {
    async list(params: {
      username: string;
      anno?: string;
      cartella?: string;
    }): Promise<ListResponse> {
      const p: string[] = ['username=' + encodeURIComponent(params.username)];
      if (params.anno) p.push('anno=' + encodeURIComponent(params.anno));
      if (params.cartella) p.push('cartella=' + encodeURIComponent(params.cartella));
      return apiFetch<ListResponse>('/api/documenti/list?' + p.join('&'));
    },

    downloadUrl(key: string): string {
      return `${API_BASE_URL}/api/documenti/download?key=${encodeURIComponent(key)}`;
    },

    previewUrl(key: string): string {
      return `${API_BASE_URL}/api/documenti/preview?key=${encodeURIComponent(key)}`;
    },

    async sessionCookieHeader(): Promise<string> {
      const cookie = await getSessionCookie();
      return cookie ?? '';
    },
  },

  preferiti: {
    async list(): Promise<{ preferiti: string[] }> {
      return apiFetch<{ preferiti: string[] }>('/api/preferiti');
    },

    async toggle(filePath: string): Promise<PreferitoToggleResponse> {
      return apiFetch<PreferitoToggleResponse>('/api/preferiti', {
        method: 'POST',
        body: JSON.stringify({ filePath }),
      });
    },
  },

  scadenze: {
    /** v4.3: scadenze imminenti del cliente loggato (per i promemoria locali).
     * v4.118: con { giorni: N } il server allarga la lista a N giorni
     * (default: solo il periodo di preavviso di ogni scadenza). L'app chiede
     * 90: le sveglie locali delle 08:30 restano armate per TUTTE le
     * scadenze conosciute anche se il cliente non apre l'app per settimane. */
    async list(opzioni?: { giorni?: number }): Promise<{ scadenze: ScadenzaItem[] }> {
      const giorni = opzioni?.giorni;
      const coda =
        giorni != null && giorni > 0 ? `?giorni=${Math.floor(giorni)}` : '';
      const res = await apiFetch<{ scadenze: Array<Record<string, unknown>> }>(
        '/api/documenti/scadenza/list' + coda,
      );
      const mapped: ScadenzaItem[] = (res.scadenze ?? []).map((s) => ({
        id: String(s.id ?? ''),
        titolo: String(s.titolo ?? ''),
        filePath: String(s.filePath ?? ''),
        dataScadenza: String(s.dataScadenza ?? ''),
        anticipoGiorni: Number(s.anticipoGiorni ?? 10),
        pagata: Boolean(s.pagata),
        // v4.121: la push "Scade OGGI" del server è già stata consegnata
        // oggi? (assente/false = non noto: il recupero locale procede come
        // sempre — mai il silenzio per un campo mancante).
        pushInviataOggi: s.pushInviataOggi === true,
        // v4.134: la push di rete dei giorni di piano ("Scade tra N giorni")
        // è già stata consegnata oggi? (registro sveglie; assente = recupero
        // come sempre).
        preavvisoConsegnatoOggi: s.preavvisoConsegnatoOggi === true,
      }));
      return { scadenze: mapped };
    },

    /**
     * v4.55: il cliente segna (o annulla) il pagamento di una scadenza.
     * Con pagata=true il server ferma TUTTE le notifiche di quella scadenza
     * (cron, banner web, campanella) e registra chi/quando; lo studio riceve
     * la push "Scadenza pagata". L'app poi ri-regola i promemoria locali.
     */
    async paga(
      filePath: string,
      pagata: boolean,
    ): Promise<{ ok: boolean; pagata: boolean; pagataDa?: string | null; pagataIl?: string | null }> {
      return apiFetch('/api/documenti/scadenza/paga', {
        method: 'POST',
        body: JSON.stringify({ filePath, pagata }),
      });
    },

    /**
     * v4.118 — FEEDBACK al server: "l'avviso locale di oggi è stato
     * EROGATO" (sveglia delle 08:30 vista nel vassoio / toccata / avviso
     * immediato di recupero). Con questo segno il server NON manda la
     * push di riserva "Scade OGGI" del giorno stesso: un avviso solo.
     * Fire-and-forget dal chiamante: se la richiesta non arriva (rete
     * giù), la push di riserva parte lo stesso — al peggio un doppione,
     * MAI il silenzio. Il server conferma solo le PROPRIE scadenze.
     */
    async confermaAllarme(scadenzaId: string): Promise<{ ok: boolean }> {
      return apiFetch('/api/documenti/scadenza/allarme-confermato', {
        method: 'POST',
        body: JSON.stringify({ scadenzaId }),
      });
    },
  },

  ricerca: {
    async search(q: string, username?: string): Promise<{ results: SearchResult[] }> {
      const p: string[] = ['q=' + encodeURIComponent(q)];
      if (username) p.push('username=' + encodeURIComponent(username));
      return apiFetch<{ results: SearchResult[] }>('/api/ricerca?' + p.join('&'));
    },
  },

  messaggi: {
    async list(username: string): Promise<{ messaggi: Messaggio[] }> {
      const res = await apiFetch<{ messaggi: Array<Record<string, unknown>> }>(
        '/api/messaggi?username=' + encodeURIComponent(username),
      );
      const mapped: Messaggio[] = (res.messaggi ?? []).map((m) => {
        const testo = String(m.text ?? '');
        const titolo = (testo.split('\n')[0] ?? '').trim().slice(0, 80) || 'Messaggio';
        const archiviato =
          Array.isArray(m.archivedByClient) &&
          (m.archivedByClient as unknown[]).length > 0;
        return {
          id: String(m.id ?? ''),
          titolo,
          corpo: testo,
          dataInvio: String(m.timestamp ?? ''),
          letto: Boolean(m.read),
          archiviato,
          richiedeUpload: Boolean(m.requiresUpload),
          haRisposta: Boolean(m.uploadReceived),
        };
      });
      return { messaggi: mapped };
    },

    async segnaLetti(): Promise<void> {
      await apiFetch('/api/messaggi?action=segna_letti', { method: 'PATCH' });
    },

    async archivia(id: string): Promise<void> {
      await apiFetch(
        '/api/messaggi?id=' + encodeURIComponent(id) + '&action=archivia',
        { method: 'PATCH' },
      );
    },

    async dearchivia(id: string): Promise<void> {
      await apiFetch(
        '/api/messaggi?id=' + encodeURIComponent(id) + '&action=dearchivia',
        { method: 'PATCH' },
      );
    },
  },

  avvisi: {
    /**
     * v4.19: AVVISI PUBBLICI dello studio (bacheca admin, API /api/avvisi).
     * Sono le "Comunicazioni dello Studio" che il sito mostra come banner
     * giallo: fino alla v4.19 l'app non li chiedeva mai al server e quindi
     * il messaggio pubblico spariva nel nulla. Ora li scarica AvvisiBanner
     * (sempre visibile sotto la TopBar). Gli avvisi NON creano notifiche
     * in campanella (scelta del server): niente effetti sul badge.
     */
    async list(): Promise<{ avvisi: Array<{ id: string; text: string; timestamp: string }> }> {
      const res = await apiFetch<{ avvisi: Array<Record<string, unknown>> }>(
        '/api/avvisi',
      );
      return {
        avvisi: (res.avvisi ?? []).map((a) => ({
          id: String(a.id ?? ''),
          text: String(a.text ?? ''),
          timestamp: String(a.timestamp ?? ''),
        })),
      };
    },
  },

  sistema: {
    /**
     * v4.83: stato manutenzione dello studio (API pubblica: non serve il
     * login per chiederla). E' lo stesso interruttore che il titolare
     * accende dall'admin del sito: se e' attivo, l'app mostra a tutto
     * schermo "App in manutenzione" (i clienti esenti non vengono toccati).
     */
    async manutenzione(): Promise<{ attivo: boolean }> {
      return apiFetch<{ attivo: boolean }>('/api/sistema/manutenzione', {
        auth: false,
      });
    },
  },

  risposte: {
    async upload(formData: FormData): Promise<{ ok: boolean; key: string; nome: string }> {
      return apiFetch<{ ok: boolean; key: string; nome: string }>(
        '/api/risposte/upload',
        { method: 'POST', body: formData },
      );
    },
  },

  cassetto: {
    async list(): Promise<{ files: CassettoFile[] }> {
      const res = await apiFetch<{ files: Array<Record<string, unknown>> }>(
        '/api/cassetto/list',
      );
      const mapped: CassettoFile[] = (res.files ?? []).map((f) => ({
        nome: String(f.nome ?? ''),
        key: String(f.key ?? ''),
        size: Number(f.size ?? 0),
        sizeStr: String(f.sizeStr ?? ''),
        lastModified: f.lastModified ? new Date(String(f.lastModified)) : null,
        // v4.53: tipo riconosciuto dal server (serve per gli slot "uno per tipo")
        tipoKey: f.tipoKey ? String(f.tipoKey) : null,
      }));
      return { files: mapped };
    },

    async upload(formData: FormData): Promise<{ ok: boolean; key: string; nome: string }> {
      return apiFetch<{ ok: boolean; key: string; nome: string }>(
        '/api/cassetto/upload',
        { method: 'POST', body: formData },
      );
    },

    async delete(key: string): Promise<{ ok: boolean }> {
      return apiFetch<{ ok: boolean }>('/api/cassetto/delete', {
        method: 'POST',
        body: JSON.stringify({ key }),
      });
    },

    async rename(key: string, newName: string): Promise<{ ok: boolean; newKey: string; newName: string }> {
      return apiFetch<{ ok: boolean; newKey: string; newName: string }>(
        '/api/cassetto/rename',
        { method: 'POST', body: JSON.stringify({ key, newName }) },
      );
    },
  },

  notifiche: {
    async list(): Promise<{ notifiche: Notifica[] }> {
      const res = await apiFetch<{ notifiche: Array<Record<string, unknown>> }>(
        '/api/notifiche',
      );
      const mapped: Notifica[] = (res.notifiche ?? []).map((n) => {
        const tipo = String(n.type ?? '');
        const detail = n.detail ? String(n.detail) : undefined;
        // v4.6: per le scadenze il campo detail contiene il PERCORSO del file
        // (Documenti/.../file.pdf): in schermo mostriamo solo il titolo (che
        // ha gia' "cosa scade e quando"), il percorso resta in "detail" per
        // il deep-link alla cartella + documento.
        const corpo =
          tipo === 'scadenza' || tipo === 'scadenza_oggi'
            ? undefined
            : String(n.detail ?? '');
        return {
          id: String(n.id ?? ''),
          tipo,
          titolo: String(n.text ?? ''),
          corpo,
          detail,
          letta: Boolean(n.read),
          dataCreazione: String(n.ts ?? ''),
          year: n.year ? String(n.year) : undefined,
          folder: n.folder ? String(n.folder) : undefined,
        };
      });
      return { notifiche: mapped };
    },

    async segnaLette(tipi?: string[], year?: string, folder?: string): Promise<void> {
      const p: string[] = ['action=segna_lette'];
      if (tipi && tipi.length) p.push('tipi=' + encodeURIComponent(tipi.join(',')));
      if (year) p.push('year=' + encodeURIComponent(year));
      if (folder) p.push('folder=' + encodeURIComponent(folder));
      await apiFetch('/api/notifiche?' + p.join('&'), { method: 'POST' });
    },

    async segnaLetta(id: string): Promise<void> {
      await apiFetch('/api/notifiche?action=segna_lette&id=' + encodeURIComponent(id), {
        method: 'POST',
      });
    },

    async pulisciLette(): Promise<void> {
      await apiFetch('/api/notifiche?action=pulisci_lette', { method: 'POST' });
    },

    async pulisciTutte(): Promise<void> {
      await apiFetch('/api/notifiche?action=pulisci_tutte', { method: 'POST' });
    },
  },

  audit: {
    async meList(limit?: number): Promise<{ logs: AuditEntry[] }> {
      const q = limit ? '?limit=' + limit : '';
      return apiFetch<{ logs: AuditEntry[] }>('/api/audit/me' + q);
    },
  },

  push: {
    async fcmRegister(
      token: string,
      device: string,
      // v4.127: il canale Android che QUESTA app ha creato
      // ('pfc-alerts-v4' dalla v4.138, prima 'pfc-alerts-v3': vedi
      // CANALE_AVVISI in lib/notifiche). Il server lo annota nel campo
      // "device" ('Android/av4', prima 'Android/av3') e da quel giro
      // consegna le push FCM per questo telefono (di prova e quelle vere)
      // sul canale che il telefono sa suonare, invece del vecchio
      // 'pfc-alerts-v2' congelato muto su alcuni telefoni.
      canaleAvvisi?: string,
    ): Promise<void> {
      await apiFetch('/api/push/fcm', {
        method: 'POST',
        body: JSON.stringify({
          token,
          device,
          ...(canaleAvvisi ? { canaleAvvisi } : {}),
        }),
      });
    },

    async fcmUnregister(token: string): Promise<void> {
      await apiFetch('/api/push/fcm', {
        method: 'DELETE',
        body: JSON.stringify({ token }),
      });
    },

    async fcmTest(): Promise<FcmTestResponse> {
      return apiFetch<FcmTestResponse>('/api/push/fcm/test', { method: 'POST' });
    },

    async fcmStatus(): Promise<FcmStatusResponse> {
      return apiFetch<FcmStatusResponse>('/api/push/fcm/status');
    },
  },

  setup: {
    async setup(): Promise<unknown> {
      return apiFetch('/api/setup');
    },
  },
};

export const __internal = { getSessionCookie, setSessionCookie, API_BASE_URL };
export type ApiUser = User;