/**
 * Tipi condivisi per l'API del backend PFC v2.
 * Rispecchiano i contratti di portale-pfc-v2.vercel.app/api/*.
 */

export type UserRole = 'admin' | 'client';

export interface User {
  username: string;
  name: string;
  role: UserRole;
  exemptMaintenance?: boolean;
}

// === Documenti / Archivio ===

export type StatoFile = 'preferito' | 'nuovo' | 'visto' | 'scaricato';

export interface FileItem {
  nome: string;
  key: string;
  size: number;
  sizeStr: string;
  lastModified: Date | null;
  stato?: StatoFile;
  isPreferito?: boolean;
  /** v4.55: scadenza impostata dallo studio su questo documento (se esiste).
   * Arriva da /api/documenti/list insieme al resto della riga. */
  scadenza?: ScadenzaDocumento | null;
}

/** v4.55: la scadenza di un documento, vista dal cliente. */
export interface ScadenzaDocumento {
  id: string;
  titolo: string;
  /** Data ISO di scadenza (mezzanotte UTC del giorno, = 02:00 ora italiana). */
  dataScadenza: string;
  anticipoGiorni: number;
  pagata: boolean;
  /** v4.60 del server: chi ha segnato il pagamento e quando (se presente). */
  pagataDa?: string | null;
  pagataIl?: string | null;
}

export interface Cartella {
  nome: string;
  count?: number;
  nuovi?: number;
  hasScadenza?: boolean;
  scadenzaPagata?: boolean;
  scadenzaData?: string | null;
  [k: string]: unknown;
}

export interface ListResponse {
  anni?: string[];
  cartelle?: Cartella[];
  files?: FileItem[];
  r2NotConfigured?: boolean;
  error?: string;
}

export interface SearchResult {
  nome: string;
  key: string;
  anno: string;
  cartella: string;
  size: number;
  sizeStr: string;
  score: number;
}

// === Messaggi ===

export interface Messaggio {
  id: string;
  titolo: string;
  corpo: string;
  dataInvio: string;
  letto: boolean;
  archiviato: boolean;
  richiedeUpload: boolean;
  uploadDescrizione?: string;
  haRisposta: boolean;
  allegatoNome?: string;
}

// === Cassetto ===

export interface CassettoFile {
  nome: string;
  key: string;
  size: number;
  sizeStr: string;
  lastModified: Date | null;
  /** v4.53: tipo riconosciuto dal server (prefisso della chiave); null se non riconoscibile. */
  tipoKey?: string | null;
}

// === Notifiche ===

export type TipoNotifica =
  | 'documento_nuovo'
  | 'messaggio'
  | 'avviso'
  | 'richiesta_upload'
  | 'scadenza'
  | 'scadenza_oggi'
  | 'upload_confermato';

export interface Notifica {
  id: string;
  tipo: TipoNotifica | string;
  titolo: string;
  corpo?: string;
  /**
   * v4.6: contenuto grezzo della notifica lato server. Per le scadenze e'
   * il percorso completo del file ("Documenti/<utente>/<anno>/<cartella>/..."):
   * e' da qui che ricaviamo anno, cartella e documento da aprire.
   */
  detail?: string;
  letta: boolean;
  dataCreazione: string;
  year?: string;
  folder?: string;
}

// === Audit ===

export interface AuditEntry {
  id: string;
  ts: string;
  action: string;
  detail: string;
}

// === Auth ===

export interface LoginResponse {
  ok: boolean;
  user?: unknown;
  error?: string;
}

export interface MeResponse {
  user: User | null;
}

// === Push ===

export interface FcmStatusResponse {
  fcmEnabled: boolean;
  serverProjectId: string | null;
  userTokens: number;
}

export interface FcmTestResponse {
  ok: boolean;
  msg?: string;
  sent?: number;
  tokenCount?: number;
}

// === Preferiti ===

export interface PreferitoToggleResponse {
  ok: boolean;
  isPreferito: boolean;
}

// === Scadenze (v4.3: promemoria locali) ===

/** Una scadenza imminente del cliente (endpoint /api/documenti/scadenza/list). */
export interface ScadenzaItem {
  id: string;
  titolo: string;
  filePath: string;
  /** Data ISO di scadenza (mezzanotte UTC del giorno, = 02:00 ora italiana). */
  dataScadenza: string;
  anticipoGiorni: number;
  pagata: boolean;
  /**
   * v4.121: true se il server ha GIÀ consegnato oggi la push "Scade OGGI"
   * per questa scadenza: il telefono non deve ripetere l'avviso di recupero
   * (l'utente l'avviso l'ha avuto, anche se ha svuotato il vassoio).
   * Opzionale: un server vecchio non lo manda (undefined = comportamento
   * di prima: il recupero parte come sempre).
   */
  pushInviataOggi?: boolean;
  /**
   * v4.134: true se il server ha GIÀ consegnato oggi la push di rete
   * "Scade tra N giorni" dei giorni di piano (registro sveglie: voce
   * (file, g) 'consegnata' di oggi): il recupero locale del preallarme
   * perso segna erogato e NON ripete l'avviso (l'utente l'avviso L'HA
   * avuto dalla rete). Opzionale: un server vecchio non lo manda
   * (undefined = comportamento di prima: il recupero parte come sempre).
   */
  preavvisoConsegnatoOggi?: boolean;
}