/**
 * Promemoria scadenze LOCALI (v4.3) — la rete di sicurezza che NON dipende
 * dal server.
 *
 * IL PROBLEMA RISOLTO:
 * finora gli avvisi di scadenza partivano SOLO dal server (cron notturno
 * di Vercel alle 02:07 o quando lo studio carica il documento). La
 * diagnostica reale (database di produzione, settembre 2026) ha mostrato
 * che:
 *   1. il cron notturno NON riesce a autenticarsi (CRON_SECRET mancante
 *      su Vercel: la route risponde 401 a ogni esecuzione) -> le push
 *      notturne non sono MAI partite;
 *   2. anche se partissero, il telefono a quell'ora e' in "riposo
 *      profondo" (Doze) e spesso non le mostra;
 *   3. il server segna la push "inviata" al PRIMO tentativo e non
 *      ritenta mai piu': una push persa e' persa per sempre.
 * Risultato: con l'app APERTA gli avvisi arrivano (per questo "dentro
 * app funziona"), a app CHIUSA mai.
 *
 * LA SOLUZIONE (questo modulo):
 * l'app SCARICA le sue scadenze imminenti e le SCHEDULA nell'orologio
 * interno di Android (Alarm Manager con allarmi esatti). Gli orologi
 * interni scattano da soli anche se l'app resta chiusa per giorni:
 * Android li tiene vivi per noi (sopravvivono anche al riavvio del
 * telefono, permesso RECEIVE_BOOT_COMPLETED gia' incluso).
 *
 * Come funziona:
 * - a ogni avvio dell'app e quando l'utente torna sull'app, chiamiamo
 *   aggiornaPromemoriaScadenze() (vedi App.tsx);
 * - cancelliamo i promemoria vecchi e ricreiamo quelli attuali: se una
 *   scadenza e' stata PAGATA il suo promemoria sparisce, se ne e'
 *   arrivata una nuova viene aggiunta;
 * - ogni promemoria scatta alle 08:30 del GIORNO della scadenza con il
 *   testo "Scade OGGI: ...", il momento piu' importante;
 * - se quel momento e' gia' passato (es. l'utente apre l'app alle 10
 *   del giorno di scadenza e nessun promemoria era ancora partito)
 *   mostriamo l'avviso SUBITO, meglio di niente;
 * - toccando l'avviso l'app si apre SUL DOCUMENTO in scadenza (v4.6:
 *   cartella + anteprima del file; prima solo la cartella).
 *
 * Sicurezza: identica al resto delle notifiche (gate v3.4: se i 12 pezzi
 * nativi non ci sono, non si carica niente e non compare nessun errore;
 * nessuna chiamata lancia eccezioni non gestite).
 *
 * v4.57 — CONTRODOPPIONI. Questa sincronizzazione gira al login e a OGNI
 * ritorno sull'app: se le 08:30 del giorno di scadenza erano gia' passate,
 * l'avviso "SUBITO" veniva ripetuto a ogni sync (fino a 1 ogni 30 minuti,
 * per tutto il giorno: il doppione reale del 21/9/2026). Da oggi ogni
 * avviso per il giorno X viene erogato UNA SOLA VOLTA: quando programmiamo
 * la sveglia delle 08:30 (o mandiamo l'avviso immediato) lasciamo un
 * SEGNALE su AsyncStorage; le sync successive dello stesso giorno vedono
 * il segno e si fermano. Il segno resta sul telefono: ogni dispositivo
 * controlla se stesso, che e' esattamente cio' che serve (la sveglia e'
 * locale a ogni telefono).
 *
 * v4.75 — IL BUCO CHIUSO (caso reale del 24/9/2026). Il segnale v4.57 era
 * un pezzo unico: "sveglia programmata" e "avviso erogato" erano la STESSA
 * cosa. Ma Android puo' PERDERE la sveglia in risparmio batteria (Doze):
 * alle 8:30 non arriva nulla, e quando l'utente apre l'app la sync vede
 * "sveglia programmata" e tace: silenzio totale per tutto il giorno, senza
 * nessuna via di recupero. Da oggi i due stati sono SEPARATI:
 *   - ARMATO  = la sveglia delle 08:30 e' stata programmata (speriamo);
 *   - EROGATO = l'utente ha AVUTO l'avviso (sveglia visibile nel vassoio
 *     oppure avviso immediato mandato adesso).
 * Solo EROGATO blocca. Se l'app si apre dopo le 08:30 e il segnale dice
 * ARMATO ma non EROGATO, guardiamo il VASSOIO: se la notifica della sveglia
 * e' li' (l'allarme e' scattato) la lasciamo stare e segnamo erogato; se
 * NON c'e' (allarme perso) l'avviso esce SUBITO, una volta sola. Il buco
 * del 24/9 non potra' piu' ripetersi: a app aperta non esiste piu' nessun
 * percorso che finisce in silenzio.
 *
 * v4.118 — FEEDBACK AL SERVER, UN AVVISO SOLO. Quando l'avviso locale del
 * giorno di scadenza risulta EROGATO, l'app lo dice al server (POST
 * /api/documenti/scadenza/allarme-confermato): la push di riserva "Scade
 * OGGI" del server (che da oggi parte solo dopo le 08:35 italiane, dentro
 * una finestra calcolata su Europe/Rome) NON parte per chi ha avuto la
 * sveglia. Chi NON ce l'ha avuta (app chiusa, allarme perso) non manda
 * nulla e la push arriva lo stesso: la riserva resta sempre accesa, e' il
 * feedback che si spegne — mai il contrario. La lista delle scadenze ora
 * arriva a 90 giorni (?giorni=90): le sveglie restano armate anche se il
 * cliente non apre l'app per settimane (prima la lista si fermava alla
 * finestra di preavviso, ~10 giorni).
 *
 * v4.134 — I PREALLARMI DIVENTANO CITTADINI DI PRIMA CLASSE (il caso
 * reale del 21/12/2026: la sveglia delle 08:30 e' arrivata alle 10:50).
 * Finora i preallarmi "Scade tra N giorni" (giorni di piano 10/3/1 e
 * anticipo) erano puntati e dimenticati: se Android li perdeva o li
 * rimandava (restrizioni batteria, v4.130-131), NESSUNA rete li copriva
 * — ne' il server, la cui push di rete taceva per "sveglia armata", ne'
 * l'app stessa: il recupero immediato v4.75 esisteva solo per il giorno
 * stesso. Da oggi:
 *   - ogni preallarme armato lascia il SUO segnale ARMATO (chiave con il
 *     suffisso -pN, come il giorno stesso);
 *   - il momento passato OGGI viene RECUPERATO: se il segno EROGATO non
 *     c'e' e il vassoio non ha il preallarme (scattato in ritardo ma
 *     presente), l'avviso esce SUBITO, una volta sola per il suo giorno —
 *     a meno che la lista non dica preavvisoConsegnatoOggi (la push di
 *     rete del server e' gia' arrivata: l'utente l'avviso L'HA avuto);
 *   - l'erogazione (recupero, tocco o vassoio) viene CONFERMATA al server
 *     col l'id di base: da quella prova la push di rete del giorno di
 *     piano tace (guardia v4.134 lato server) — un avviso solo, mai il
 *     doppione sistematico;
 *   - il tocco su un preallarme (identifier con -pN) copia il segnale
 *     ARMATO in EROGATO e conferma SOLO nel suo giorno: un vecchio
 *     preallarme toccato tre giorni dopo non spara la prova di oggi.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { api, __internal } from '@/api/client';
// v4.138: la porta JS verso il ping nativo delle 08:32 (verifica barra +
// conferma al server anche a JavaScript morto e utente assente).
// v4.143: leggiRapportoConferma legge le righe che le finestre lasciano
// (barra=si/no momento-passato POST=esito): la diagnosi si legge.
import {
  cancellaConfermaAllarme,
  cancellaTutteConferme,
  leggiRapportoConferma,
  programmaConfermaAllarme,
  svegliaScattataNativa,
} from '@/lib/allarme-conferma';
import { toast } from '@/components/Toaster';
import {
  CANALE_AVVISI,
  caricaModuloNotifiche,
  preparaNotifiche,
} from '@/lib/notifiche';
import { dataDaIso } from '@/lib/utils';
import { partiFilePath } from '@/lib/deeplink';

/** Prefisso dell'identificativo dei promemoria scadenze (per cancellarli). */
const PREFISSO_ID = 'pfc-scad-';

/**
 * v4.57 — Segnale "avviso gia' erogato" su AsyncStorage. Chiave = prefisso
 * + id scadenza, valore = giorno (YYYY-MM-DD locale) per cui la sveglia
 * delle 08:30 e' stata programmata oppure l'avviso immediato e' gia' stato
 * mandato. E' il controdoppione: le sync successive dello stesso giorno
 * trovano il segno e non ripetono l'avviso.
 *
 * v4.75: ora questo segnale ha significato SOLO "sveglia programmata"
 * (ARMATO). Il vero blocco anti-doppione e' PREFISSO_EROGATO, che resta
 * scritto solo quando l'utente ha AVUTO l'avviso.
 */
const PREFISSO_ARMATO = '@pfc/prom-scad-armato/';

/**
 * v4.75 — Segnale "avviso AVUTO dall'utente" su AsyncStorage. Valore =
 * giorno (YYYY-MM-DD locale) in cui l'avviso e' stato erogato (sveglia
 * trovata nel vassoio oppure avviso immediato mandato). E' l'unico stato
 * che blocca le sync successive: massimo UN avviso al giorno per scadenza,
 * ma mai piu' silenzio dopo un allarme perso.
 */
const PREFISSO_EROGATO = '@pfc/prom-scad-erogato/';

/**
 * v4.118 — Segnali di conferma GIA' spediti al server in questa sessione
 * ("id:giorno"): le sync girano a ogni ritorno sull'app, il POST va fatto
 * UNA volta. Se il POST fallisce il segno si tira via, così la sync dopo
 * riprova.
 */
const giaConfermatiAlServer = new Set<string>();

/**
 * v4.136 — L'UTENTE E' DENTRO L'APP? Il recupero di un avviso passato
 * (v4.75 per il giorno stesso, v4.134 per i preallarmi) esce come NOTIFICA
 * DI SISTEMA anche mentre l'utente sta guardando l'app. Caso reale
 * 23/12/2026: preallarme p1 consegnato PUNTUALE alle 08:30, l'utente lo
 * legge e lo svazza, apre l'app alle 09:10: vassoio vuoto (l'unica prova
 * di consegna era la notifica nel vassoio o il tocco), niente push di rete
 * (le reti corrono dopo le 10:00 italiane) => il recupero ripeteva l'avviso
 * = secondo avviso con suono davanti all'utente. Da oggi, se l'app e' in
 * PRIMO PIANO il recupero NON tocca il vassoio: lascia i SEGNALI IDENTICI
 * (EROGATO + conferma al server: la sync non ripete e le reti di rete
 * tacciono) e l'avviso resta un toast leggero dentro l'app, dove le
 * scadenze sono gia' sullo schermo. Solo un giro SENZA utente (background)
 * continua a usare la notifica in vassoio: quella resta la rete per
 * l'utente assente (v4.134 intatta). Stato sconosciuto ('uninitialized',
 * il cold start) conta come utente presente: un avvio e' comunque un
 * utente davanti allo schermo.
 */
const utentePresente = (): boolean => AppState.currentState !== 'background';

/**
 * v4.138 — LA CONFERMA CHE NON HA BISOGNO DI NESSUNO (due strati).
 *
 * Il caso reale del 30/12/2026: sveglia delle 08:30 arrivata PUNTUALE in
 * barra, il telefono non apre l'app e non tocca niente (il realme l'aveva
 * killata di notte): nessun JavaScript vivo = nessun segno EROGATO =
 * nessuna conferma al server, e alle 10:05 la push di riserva e' partita
 * UGUALE: seconda notifica davanti all'utente. Finora la conferma
 * (allarme_locale_il) esisteva SOLO a app aperta o al tocco: il buco era
 * esattamente "la sveglia e' arrivata e l'utente non ha fatto niente",
 * il caso PIU' COMUNE di tutti.
 *
 * STRATO 1 (nativo, funziona a JavaScript morto): per ogni sveglia armata
 * il modulo AllarmeConferma mette un allarme esatto a DUE MINUTI dalla
 * sveglia (stesso AlarmManager delle sveglie expo, stessi permessi, il
 * ping sopravvive al processo killato). Al momento giusto il receiver
 * nativo VERIFICA che la notifica sia DAVVERO in barra (titolo e corpo
 * esatti) e SOLO allora scrive il segno "scattato" e conferma al server
 * (POST col cookie passato all'armatura). Notifica NON in barra = nessuna
 * conferma: la riserva del server resta la rete di sicurezza (mai il
 * silenzio, principio v4.118 intatto — se Android perde la sveglia, la
 * riserva DEVE parlare).
 *
 * STRATO 2 (JavaScript vivo, listener sotto): se il processo e' vivo
 * quando la sveglia scatta, l'evento di ricezione segna EROGATO e
 * conferma SUBITO, senza aspettare tocco o sync.
 *
 * Il ritardo di 2 minuti: tempo per dare all'Android il momento per
 * pubblicare la notifica (il ping e la sveglia scattano da due allarmi
 * distinti: senza gap il ping potrebbe guardare la barra PRIMA della
 * pubblicazione e perdere la prova). E' una finestra di svaz
 * accettabile: chi svazza entro 2 minuti dall'avviso e poi non apre
 * l'app mai riceve la riserva alle 10:05 come sempre (al peggio un
 * doppione, mai il silenzio).
 */
const RITARDO_CONFERMA_MS = 120_000;

/** Il codice del ping: lo stesso dei segnali ARMATO/EROGATO ('id' o 'id-pN'). */
const idBasePing = (codice: string): string => codice.replace(/-p\d+$/, '');

/**
 * Arma il ping nativo per una sveglia appena programmata. Best-effort
 * totale: se il modulo nativo manca (copie vecchie) o fallisce, la
 * conferma resta a tocco/sync/riserva come per il passato.
 * v4.143: scattoMs = l'epoca della sveglia (SENZA il ritardo): la soglia
 * che autorizza il receiver alla conferma senza barra al momento passato
 * (l'utente che svazza l'aveva). Best-effort anche qui: mai un errore.
 */
async function armaConfermaNativa(
  codice: string,
  momentoMs: number,
  scattoMs: number,
  titolo: string,
  testo: string,
  giorno: string,
): Promise<void> {
  try {
    const cookie = await api.documenti.sessionCookieHeader();
    await programmaConfermaAllarme({
      codice,
      quandoMs: momentoMs,
      scattoMs,
      titolo,
      testo,
      giorno,
      url: `${__internal.API_BASE_URL}/api/documenti/scadenza/allarme-confermato`,
      cookie,
      corpo: JSON.stringify({ scadenzaId: idBasePing(codice) }),
    });
  } catch {
    // mai un errore: il ping e' una rete in piu', non un rischio
  }
}

/**
 * v4.138 — STRATO 2: se il processo e' VIVO quando la sveglia scatta (app
 * in background), expo consegna l'evento di ricezione qui: la sveglia
 * erogata viene segnata EROGATO e confermata al server SUBITO (prima il
 * listener v4.132 aggiornava solo la memoria della presentazione e la
 * conferma restava al tocco o al prossimo sync: a 08:30 vivo ma
 * "app in fondo" la conferma non partiva e la riserva parlava alle
 * 10:05). Un listener per sessione, registrato al primo giro della sync
 * (modulo carico e permesso c'e': il giro stesso lo garantisce).
 */
let listenerSveglieErogateRegistrato = false;

function registraListenerSveglieErogate(): void {
  if (listenerSveglieErogateRegistrato) return;
  listenerSveglieErogateRegistrato = true;
  void (async () => {
    try {
      const Notifications = await caricaModuloNotifiche();
      if (
        !Notifications ||
        typeof Notifications.addNotificationReceivedListener !== 'function'
      ) {
        return;
      }
      Notifications.addNotificationReceivedListener(
        (n: { request?: { identifier?: string } }) => {
          try {
            const id = n?.request?.identifier;
            if (id && id.startsWith(PREFISSO_ID)) {
              // stessa strada del tocco (v4.118/v4.134): ARMATO -> EROGATO
              // e conferma al server (id di base, solo nel giorno del
              // preallarme). Dedup interna: mai un secondo POST.
              void segnaSvegliaVistaDaNotifica(id);
            }
          } catch {
            // il listener non puo' mai lanciare: i segni sono al sicuro
          }
        },
      );
    } catch {
      // modulo assente: il tocco e la sync restano le vie di sempre
    }
  })();
}

/**
 * v4.136 — LE PAROLE DELL'AVVISO, in UNA SOLA copia per tutti i punti che
 * parlano (sveglia armata, recupero immediato, toast). L'utente del
 * 23/12/2026 ha letto "scade il 24/12/2026" nella sveglia delle 08:30 e
 * vuole le parole semplici: la sveglia del giorno PRIMA dice "Scadenza
 * domani", quella del giorno stesso "Scadenza oggi"; per i preallarmi
 * piu' lontani resta la data (a 10 giorni "domani" non basta). Il testo
 * viene scritto quando la sveglia viene ARMATA, ma resta GIUSTO comunque:
 * sono allarmi a data fissa (giorno di scadenza - N giorni, ore 08:30),
 * il momento in cui scatteranno e' noto al momento dell'armatura, quindi
 * "domani"/"oggi" sono ancora veri quando l'avviso compare in vassoio.
 */
function titoloAvviso(giorniPrima: number): string {
  if (giorniPrima <= 0) return 'Scadenza oggi';
  if (giorniPrima === 1) return 'Scadenza domani';
  return `Scadenza tra ${giorniPrima} giorni`;
}

/** Il frammento del corpo: "OGGI" / "domani" / "tra N giorni (il 27/12/2026)". */
function quandoScade(scade: Date, giorniPrima: number): string {
  if (giorniPrima <= 0) return 'OGGI';
  if (giorniPrima === 1) return 'domani';
  return `tra ${giorniPrima} giorni (il ${scade.toLocaleDateString('it-IT')})`;
}

/** Il corpo standard della notifica: "«titolo» scade domani. Aprilo dall'archivio." */
function corpoAvviso(titolo: string, scade: Date, giorniPrima: number): string {
  return `"${titolo}" scade ${quandoScade(scade, giorniPrima)}. Aprilo dall'archivio.`;
}

/**
 * v4.118 — FEEDBACK fire-and-forget al server: "l'avviso locale per questo
 * giorno e' stato erogato". Silenzioso per costruzione: se la rete manca
 * il server non sa nulla e la sua push di riserva parte lo stesso (al
 * peggio un doppione, MAI il silenzio: la riserva non si spegne per un
 * feedback perso).
 */
function confermaAllarmeAlServer(scadenzaId: string, giorno: string): void {
  const segno = `${scadenzaId}:${giorno}`;
  if (giaConfermatiAlServer.has(segno)) return;
  giaConfermatiAlServer.add(segno);
  api.scadenze.confermaAllarme(scadenzaId).catch(() => {
    giaConfermatiAlServer.delete(segno); // riprova alla prossima sync
  });
}

/**
 * v4.119 (audit) — Preallarmi: oltre alla sveglia del giorno stesso (08:30
 * del giorno di scadenza) l'app programma i promemoria a N giorni, SEMPRE
 * alle 08:30. Finora l'unico preavviso locale era la sveglia del giorno
 * stesso e il preavviso "vero" dipendeva dal cron del server: con i
 * preallarmi locali la rete non dipende più dal server NE' per il giorno
 * stesso NE' per l'anticipo.
 *
 * Gli identificatori portano il suffisso: pfc-scad-<id>-p10, -p3, -p1
 * (quello del giorno stesso resta pfc-scad-<id>, com'era, per non
 * rompere i segnali ARMATO/EROGATO già scritti). I preallarmi non
 * hanno segnali propri: scattano una volta sola al loro giorno, e se
 * Android li perde coprono comunque i successivi (p1 prima di p10, e
 * la sveglia del giorno stesso resta l'ultima rete). Se il loro momento
 * è già passato quando arriva la sync (es. anticipo dello studio minore
 * di N: la scadenza entra nella lista del server solo dentro il
 * preavviso) vengono semplicemente saltati.
 */
const PREALLARMI = [10, 3, 1] as const;

/**
 * v4.119 (audit) — La push "Scade OGGI" del server è arrivata a APP APERTA:
 * il cliente sta già vedendo l'avviso. La sveglia locale delle 08:30 dello
 * stesso documento (se c'era) viene TOGLIATA dall'orologio di Android e il
 * segnale EROGATO = oggi viene scritto SEMPRE — anche se la sveglia non era
 * armata (telefono non riaperto da giorni). È veritiero in ogni caso:
 * l'avviso di oggi l'utente L'HA avuto (la push), quindi né il recupero
 * "immediato" né la riarmatura devono ripetere la notizia. La conferma al
 * server (confermaAllarmeAlServer) NON parte qui: il server SA già di aver
 * mandato la push — è la sveglia locale che va tacitata, non la push.
 * Best-effort, silenzioso.
 */
export async function segnaPushScadenzaOggiEroga(scadenzaId: string): Promise<void> {
  try {
    if (!scadenzaId) return;
    const oggi = giornoIso(new Date());
    await AsyncStorage.setItem(PREFISSO_EROGATO + scadenzaId, oggi).catch(() => {});
    const Notifications = await caricaModuloNotifiche();
    if (Notifications) {
      await Notifications.cancelScheduledNotificationAsync(PREFISSO_ID + scadenzaId).catch(
        () => {},
      );
    }
    console.log(
      '[SCADENZE-LOCALI] push "Scade OGGI" arrivata: avviso di oggi erogato via push per',
      scadenzaId,
    );
  } catch {
    // best-effort: al peggio la sveglia suona ancora una volta
  }
}

/**
 * v4.119 (audit) — CANCELLA TUTTI i promemoria locali (allarmi pfc-scad-*),
 * senza toccare i segnali ARMATO/EROGATO: quelli si puliscono da soli alla
 * prima sync dell'account nuovo (il set "validi" scarta gli id del vecchio
 * account). Serve al rientro al LOGIN e al logout: gli allarmi appartengono
 * all'account che era dentro prima; se entra un cliente diverso, gli allarmi
 * del vecchio non devono più scattare sul telefono (privacy); se rientra lo
 * stesso cliente, la sync che parte subito al login riarma TUTTO da solo.
 * Le push del server intanto continuano come sempre (il token resta
 * registrato: scelta v4.4). Best-effort totale: mai un errore al login.
 */
export async function cancellaPromemoriaLocali(): Promise<void> {
  try {
    const Notifications = await caricaModuloNotifiche();
    if (Notifications) {
      const presenti = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
      for (const notifica of presenti) {
        if (notifica.identifier.startsWith(PREFISSO_ID)) {
          await Notifications.cancelScheduledNotificationAsync(notifica.identifier).catch(
            () => {},
          );
        }
      }
    }
    // v4.138: e anche i ping nativi scendono tutti (privacy: le conferme
    // appartengono all'account che era dentro prima).
    await cancellaTutteConferme();
  } catch {
    // storage/libreria indisponibile: niente da fare qui
  }
}

/**
 * v4.123 — Quante SCADENZE hanno almeno una sveglia armata nell'orologio
 * di Android (la sveglia del giorno stesso oppure un preallarme -p1/-p3/-p10).
 * La diagnostica nelle Impostazioni contava prima il numero di ALLARMI: una
 * scadenza ne ha fino a 4, quindi il numero cresceva con i preallarmi e non
 * tornava con la lista delle scadenze che l'utente vede. Qui invece ogni
 * scadenza vale 1, che e' il numero "esatto" che si confronta a occhio con
 * l'archivio. Best-effort: null = modulo non disponibile o lettura fallita.
 */
export async function contaScadenzeConPromemoria(): Promise<number | null> {
  try {
    const Notifications = await caricaModuloNotifiche();
    if (!Notifications) {
      return null;
    }
    const tutti = await Notifications.getAllScheduledNotificationsAsync();
    const scadenze = new Set<string>();
    for (const notifica of tutti) {
      if (notifica.identifier.startsWith(PREFISSO_ID)) {
        // 'pfc-scad-<id>' e 'pfc-scad-<id>-pN' sono la STESSA scadenza
        scadenze.add(
          notifica.identifier.slice(PREFISSO_ID.length).replace(/-p\d+$/, ''),
        );
      }
    }
    return scadenze.size;
  } catch {
    return null;
  }
}

/**
 * v4.12 — Interruttore dei promemoria (l'interuttore nelle Impostazioni).
 * La scelta resta SUL TELEFONO (AsyncStorage, chiave dedicata): nessuna
 * modifica al server. Default = ATTIVO, cioe' esattamente il comportamento
 * di sempre per chi non tocca nulla.
 */
const CHIAVE_ATTIVO = '@pfc/promemoria-scadenze-attivi';
let cacheAttivo: boolean | null = null;

/** Legge l'interruttore (default ATTIVO se mai toccato o se lo storage fallisce). */
export async function promemoriaAttivi(): Promise<boolean> {
  if (cacheAttivo !== null) return cacheAttivo;
  try {
    const valore = await AsyncStorage.getItem(CHIAVE_ATTIVO);
    cacheAttivo = valore !== '0';
  } catch {
    cacheAttivo = true;
  }
  return cacheAttivo;
}

/**
 * v4.76 - L'utente ha VISTO la sveglia: l'ha toccata (apertura dal vassoio).
 * Riceve l'IDENTIFICATIVO della notifica:
 *   - "pfc-scad-<id>" = sveglia del giorno stesso: copia il segnale ARMATO
 *     sul segnale EROGATO e conferma al server (comportamento v4.118);
 *   - "pfc-scad-<id>-pN" (v4.134) = preallarme di piano: stesso copia su
 *     EROGATO (chiave con il suffisso) e conferma al server SOLO se il
 *     tocco arriva NEL GIORNO del preallarme: la prova del server
 *     (allarme_locale_il) deve dire quando l'avviso E' scattato, non
 *     quando un vecchio avviso e' stato toccato. Senza il suffixo
 *     gestito qui, il tocco su un preallarme non segnava niente (le
 *     chiavi '<id>-pN' non erano mai scritte fino alla v4.134).
 * Veloce e locale: nessuna chiamata di rete bloccante, nessuna gara con
 * la sync di avvio.
 */
export async function segnaSvegliaVistaDaNotifica(
  notificaId: string | undefined,
): Promise<void> {
  try {
    if (!notificaId || !notificaId.startsWith(PREFISSO_ID)) return;
    const resto = notificaId.slice(PREFISSO_ID.length);
    // v4.134: '<id>-pN' = preallarme; '<id>' = giorno stesso.
    const preallarme = /-p\d+$/.test(resto);
    const chiaveSegnale = resto;
    const idPerServer = resto.replace(/-p\d+$/, '');
    const armato = await AsyncStorage.getItem(PREFISSO_ARMATO + chiaveSegnale);
    if (!armato) return;
    await AsyncStorage.setItem(PREFISSO_EROGATO + chiaveSegnale, armato);
    if (!preallarme || armato === giornoIso(new Date())) {
      // giorno stesso: conferma sempre (comportamento v4.118); preallarme:
      // conferma solo nel SUO giorno (mai la prova di un avviso vecchio).
      confermaAllarmeAlServer(idPerServer, armato);
    }
  } catch {
    // storage indisponibile: al peggio la sync ripetera' l'avviso una volta
  }
}

/** Salva l'interruttore e applicalo SUBITO (la prossima sincronizzazione esegue). */
export async function setPromemoriaAttivi(attivo: boolean): Promise<void> {
  cacheAttivo = attivo;
  try {
    await AsyncStorage.setItem(CHIAVE_ATTIVO, attivo ? '1' : '0');
  } catch {
    // storage non disponibile: resta valido finche' l'app e' aperta
  }
}

/**
 * v4.126 — Canale delle SVEGLIE: il NUOVO "Avvisi e sveglie del telefono"
 * (CANALE_AVVISI, da notifiche.ts). Prima era "pfc-alerts-v2", che su ogni
 * telefono esiste con le impostazioni congelate alla prima creazione: sui
 * telefoni dove era nato/finito diverso la sveglia delle 08:30 poteva
 * comparire SENZA SUONO anche con il telefono non in silenzioso (caso reale
 * del 24/11). Il canale nuovo nasce con importanza alta, vibrazione e suono
 * di notifica del telefono SCRITTI esplicitamente (MainActivity.kt), cosi'
 * il suono non dipende piu' dalla storia del telefono. Le sveglie gia'
 * in orologio sul canale vecchio migrano da sole: la sync usa gli stessi
 * identificatori, quindi la prima apertura dopo l'aggiornamento le
 * riscrive sul canale nuovo.
 */
const CANALE = CANALE_AVVISI;

/** Ora del promemoria mattutino: 08:30 del giorno di scadenza. */
const ORA_PROMEMORIA = 8;
const MINUTI_PROMEMORIA = 30;

/**
 * Estrae anno, cartella e DOCUMENTO dal percorso del file
 * ("Documenti/<utente>/<anno>/<cartella>[/<sotto>]/<file>") e costruisce
 * il deep-link all'archivio.
 *
 * v4.6: nell'URL entra anche il nome del file (&documento=...): toccando
 * il promemoria l'app ora si apre DIRETTAMENTE sul documento in scadenza
 * (anteprima PDF o app del telefono), non solo sulla cartella. Il risolutore
 * dell'Archivio riconosce il parametro e apre il file appena caricata la
 * cartella (vedi ArchivioScreen).
 */
function urlDaFilePath(filePath: string): string | undefined {
  const parti = partiFilePath(filePath);
  if (parti) {
    return (
      `/?tab=archivio&anno=${encodeURIComponent(parti.anno)}` +
      `&cartella=${encodeURIComponent(parti.cartella)}` +
      `&documento=${encodeURIComponent(parti.documento)}`
    );
  }
  // Percorso non riconoscibile: fallback alla sola cartella (come v4.3)
  const sezioni = filePath.split('/');
  const anno = sezioni[2];
  const cartella = sezioni[3];
  if (anno && cartella) {
    return `/?tab=archivio&anno=${encodeURIComponent(anno)}&cartella=${encodeURIComponent(cartella)}`;
  }
  return undefined;
}

// v4.119 (audit): dataDaIso vive in src/lib/utils.ts (una sola copia, con
// il CONTRATTO col server documentato lì): la usa anche l'etichetta della
// scadenza in ArchivioScreen per confrontare i giorni come fa la sveglia.

/** v4.57 — Giorno locale "YYYY-MM-DD" di una Date (chiave del segnale). */
function giornoIso(d: Date): string {
  const mese = String(d.getMonth() + 1).padStart(2, '0');
  const giorno = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mese}-${giorno}`;
}

/**
 * Sincronizza i promemoria scadenze con lo stato del server.
 * Ritorna il numero di promemoria schedulati (0 = niente da ricordare
 * oppure notifiche non ancora attive: in entrambi i casi nessun errore).
 *
 * v4.119 (audit) — UN GIRO ALLA VOLTA, A LIVELLO DI MODULO. La sync parte
 * da App.tsx (login, ritorno a primo piano — con il flag anti-corsa v4.118
 * che resta), da Impostazioni (interruttore) e dall'Archivio (pagamento):
 * il flag di App non copre le chiamate INCROCIATE (App + Impostazioni
 * insieme). Qui i giri si mettono in CODA: ognuno parte alla fine del
 * precedente, nessun cancel-e-ricrea che pesta l'altro.
 */
let codaSync: Promise<number> = Promise.resolve(0);

export function aggiornaPromemoriaScadenze(): Promise<number> {
  const prossimo = codaSync.catch(() => 0).then(() => syncPromemoriaScadenze());
  codaSync = prossimo.catch(() => 0);
  return prossimo;
}

async function syncPromemoriaScadenze(): Promise<number> {
  try {
    // v4.138: il listener delle sveglie erogate (STRATO 2 della conferma:
    // processo vivo allo scatto = segno EROGATO e conferma SUBITO).
    // Una sola registrazione per sessione, best-effort.
    registraListenerSveglieErogate();

    // Gate silenzioso + permessi + canale (idempotente).
    const Notifications = await caricaModuloNotifiche();
    if (!Notifications) return 0;
    if (!(await preparaNotifiche())) return 0;

    // v4.12 — Se l'interruttore nelle Impostazioni e' SPENTO: cancella i
    // promemoria gia' in orologio e non schedularne di nuovi. Cosi' lo
    // spegnimento ha effetto IMMEDIATO (non aspetta la prossima apertura).
    if (!(await promemoriaAttivi())) {
      const presenti = await Notifications.getAllScheduledNotificationsAsync();
      for (const notifica of presenti) {
        if (notifica.identifier.startsWith(PREFISSO_ID)) {
          await Notifications.cancelScheduledNotificationAsync(notifica.identifier).catch(
            () => {},
          );
        }
      }
      console.log('[SCADENZE-LOCALI] promemoria SPENTI da Impostazioni: 0 schedulati');
      // v4.138: e anche i ping nativi scendono (l'interruttore comanda
      // TUTTO: sveglie expo e conferme native sono una cosa sola).
      await cancellaTutteConferme();
      return 0;
    }

    // 1) Scarichiamo PRIMA le scadenze dal server: solo se la lettura
    //    riesce tocchiamo i promemoria gia' schedulati (v4.4).
    //    Prima era il contrario: si cancellava tutto e POI si chiedeva la
    //    lista; se la lettura falliva (rete giu', sessione chiusa) i
    //    promemoria restavano cancellati e persi. Cosi' un problema di
    //    rete NON tocca i promemoria gia' in orologio.
    //    v4.118: 90 giorni (prima la finestra di preavviso ~10): le sveglie
    //    future restano armate anche senza aprire l'app per settimane.
    const { scadenze } = await api.scadenze.list({ giorni: 90 });

    // 2) v4.124 — ALLARMI DESIDERATI. Prima si cancellavano TUTTI i
    //    promemoria e POI si ricreavano: un kill dell'app in mezzo (o una
    //    schedulazione fallita) lasciava il telefono SENZA sveglie. Ora si
    //    schedula DIRETTAMENTE — con lo stesso identifier expo-notifications
    //    SOSTITUISCE il vecchio allarme (verificato nel sorgente nativo 0.29:
    //    saveNotificationRequest sovrascrive il record e lo stesso PendingIntent
    //    rimpiazza quello in AlarmManager) — e alla FINE si cancellano SOLO
    //    gli allarmi non piu' desiderati (pagate, erogate, sparite).
    const desiderati = new Set<string>();
    const adesso = new Date();
    let numero = 0;
    for (const scadenza of scadenze) {
      // v4.116: un errore su UNA scadenza (storage pieno, momento
      // invalido...) non deve piu' interrompere le altre: prima il catch
      // esterno a fine funzione fermava il ciclo e azzera l'intera
      // sincronizzazione (segnali anti-doppione compresi).
      try {
        if (scadenza.pagata) continue;
        const scade = dataDaIso(scadenza.dataScadenza);
        if (!scade) continue;

        const quando = new Date(
          scade.getFullYear(),
          scade.getMonth(),
          scade.getDate(),
          ORA_PROMEMORIA,
          MINUTI_PROMEMORIA,
          0,
          0,
        );

        const url = urlDaFilePath(scadenza.filePath);
        const dati = url ? { url } : {};
        const contenuto = {
          title: '⏰ ' + titoloAvviso(0),
          body: corpoAvviso(scadenza.titolo, scade, 0),
          data: dati,
        };
        const identifier = PREFISSO_ID + scadenza.id;
        // v4.57/v4.75: chiavi dei segnali anti-doppione per QUESTA scadenza.
        const chiaveArmato = PREFISSO_ARMATO + scadenza.id;
        const chiaveErogato = PREFISSO_EROGATO + scadenza.id;
        const giorno = giornoIso(scade);
        const oggiLocale = giornoIso(adesso);

        // v4.119 (audit) — PREALLARMI (a N giorni, sempre alle 08:30).
        // v4.124 — l'ANTICIPO SCELTO DALLO STUDIO entra lui stesso nei
        // preavvisi (prima solo le tacche fisse 10/3/1: con anticipo 5 il
        // server avvisava a 5 giorni e il telefono taceva fino a 3). Difesa
        // NaN: anticipo non valido = 10 (il default del server).
        // v4.134 — TRE VIE per ogni preallarme, come per il giorno stesso:
        //   FUTURO   -> si arma e lascia il segnale ARMATO (chiave '-pN');
        //   OGGI PAST-> RECUPERO: se non risulta erogato e il vassoio non ce
        //               l'ha (scattato in ritardo), l'avviso esce SUBITO e
        //               viene confermato al server (la push di rete tace) —
        //               prima qui c'era solo `continue`: un preallarme perso
        //               restava perso, e il server taceva per "sveglia
        //               armata" (il caso reale del 21/12/2026);
        //   PASSATO  -> storia: si salta (mai recuperi di giorni vecchi).
        const anticipo =
          Number.isFinite(scadenza.anticipoGiorni) && scadenza.anticipoGiorni > 0
            ? scadenza.anticipoGiorni
            : 10;
        const giorniPreavviso = Array.from(new Set([anticipo, ...PREALLARMI]))
          .filter((n) => n > 0 && n <= anticipo)
          .sort((a, b) => b - a);
        for (const giorniPrima of giorniPreavviso) {
          const quandoPre = new Date(
            scade.getFullYear(),
            scade.getMonth(),
            scade.getDate() - giorniPrima,
            ORA_PROMEMORIA,
            MINUTI_PROMEMORIA,
            0,
            0,
          );
          const giornoPre = giornoIso(quandoPre);
          const idPre = `${PREFISSO_ID}${scadenza.id}-p${giorniPrima}`;
          // chiavi dei segnali: '<id>-pN' (SUFFISSO, senza il prefisso
          // 'pfc-scad-': le stesse chiavi che il tocco usa in
          // segnaSvegliaVistaDaNotifica) — il giorno stesso usa '<id>' nudo,
          // i preallarmi aggiungono solo il suffisso.
          const suffissoPre = `${scadenza.id}-p${giorniPrima}`;
          if (quandoPre.getTime() <= adesso.getTime()) {
            // ---------- v4.134: il momento e' passato ----------
            if (giornoPre !== oggiLocale) {
              continue; // giorni vecchi: storia
            }
            // 1) avviso gia' EROGATO per il giorno del preallarme? stop.
            const chiaveErogatoPre = PREFISSO_EROGATO + suffissoPre;
            const erogatoPre = await AsyncStorage.getItem(chiaveErogatoPre).catch(
              () => null,
            );
            if (erogatoPre === giornoPre) {
              continue;
            }
            // 1.5) v4.138 — IL SEGNO NATIVO (STRATO 1): il ping delle 08:32
            //      ha scritto "scattato" DOPO aver visto la notifica DAVVERO
            //      in barra (verifica in Kotlin, funziona a JavaScript
            //      morto e utente assente: caso reale del 30/12/2026).
            //      L'avviso l'utente L'HA avuto: segni identici, nessun
            //      recupero immediato che lo raddoppierebbe.
            const scattatoNatPre = await svegliaScattataNativa(suffissoPre).catch(
              () => null,
            );
            if (scattatoNatPre === giornoPre) {
              await AsyncStorage.setItem(chiaveErogatoPre, giornoPre).catch(
                () => {},
              );
              confermaAllarmeAlServer(scadenza.id, giornoPre);
              console.log(
                '[SCADENZE-LOCALI] conferma nativa del ping per',
                scadenza.titolo,
                '(p' + giorniPrima + '): avviso erogato in barra, nessun recupero',
              );
              continue;
            }
            // 2) la push di rete del server ha GIA' avvisato oggi
            //    (preavvisoConsegnatoOggi, campo della lista v4.134)?
            //    L'utente l'avviso L'HA avuto: segna erogato e tace.
            if (scadenza.preavvisoConsegnatoOggi === true) {
              await AsyncStorage.setItem(chiaveErogatoPre, giornoPre).catch(
                () => {},
              );
              console.log(
                '[SCADENZE-LOCALI] push di rete già consegnata dal server per',
                scadenza.titolo,
                '(p' + giorniPrima + '): niente recupero',
              );
              continue;
            }
            // 3) il vassoio dice se il preallarme e' SCATTATO (Android lo
            //    ha rimandato e adesso e' davanti all'utente): nessun
            //    doppione, solo il segno + la conferma al server.
            let preallarmeNelVassoio = false;
            try {
              if (
                Notifications.getPresentedNotificationsAsync &&
                typeof Notifications.getPresentedNotificationsAsync === 'function'
              ) {
                const presentate = await Notifications.getPresentedNotificationsAsync();
                preallarmeNelVassoio = presentate.some(
                  (n: { request?: { identifier?: string } }) =>
                    n?.request?.identifier === idPre,
                );
              }
            } catch {
              // Vassoio non leggibile: prosegui col recupero (mai il silenzio).
            }
            if (preallarmeNelVassoio) {
              await AsyncStorage.setItem(chiaveErogatoPre, giornoPre).catch(
                () => {},
              );
              confermaAllarmeAlServer(scadenza.id, giornoPre);
              console.log(
                '[SCADENZE-LOCALI] preallarme p' + giorniPrima + ' scattato nel vassoio per',
                scadenza.titolo,
                ': nessun doppione',
              );
              continue;
            }
            // 4) preallarme PERSO: avviso immediato SUBITO, una volta sola
            //    per il suo giorno, nel canale giusto (v4.126). La conferma
            //    al server (id di base) e' la prova che fa tacere la push
            //    di rete (guardia v4.134).
            //    v4.136: utente dentro l'app = NIENTE notifica di sistema
            //    (il doppione davanti ai suoi occhi, caso 23/12/2026):
            //    toast in app + SEGNALI IDENTICI (EROGATO + conferma).
            try {
              if (utentePresente()) {
                try {
                  toast.info(
                    titoloAvviso(giorniPrima),
                    `"${scadenza.titolo}" scade ${quandoScade(scade, giorniPrima)} — avviso del telefono`,
                  );
                } catch {
                  // Il toast non deve mai bloccare i segni (mai il silenzio).
                }
                console.log(
                  '[SCADENZE-LOCALI] preallarme p' + giorniPrima + ' perso: utente dentro app, avviso toast senza notifica per',
                  scadenza.titolo,
                );
              } else {
                await Notifications.scheduleNotificationAsync({
                  identifier: idPre,
                  content: {
                    title: '⏰ ' + titoloAvviso(giorniPrima),
                    body: corpoAvviso(scadenza.titolo, scade, giorniPrima),
                    data: dati,
                  },
                  trigger: { channelId: CANALE },
                });
                console.log(
                  '[SCADENZE-LOCALI] preallarme p' + giorniPrima + ' perso: recupero immediato per',
                  scadenza.titolo,
                );
              }
              await AsyncStorage.setItem(chiaveErogatoPre, giornoPre).catch(
                () => {},
              );
              confermaAllarmeAlServer(scadenza.id, giornoPre);
              numero++;
            } catch (errRec) {
              // il recupero fallito non tocca il giorno stesso né le altre
              console.log(
                '[SCADENZE-LOCALI] recupero preallarme p' + giorniPrima + ' non riuscito:',
                errRec instanceof Error ? errRec.message : errRec,
              );
            }
            continue;
          }
          try {
            await Notifications.scheduleNotificationAsync({
              identifier: idPre,
              content: {
                title: '⏰ ' + titoloAvviso(giorniPrima),
                body: corpoAvviso(scadenza.titolo, scade, giorniPrima),
                data: dati,
              },
              trigger: {
                type: Notifications.SchedulableTriggerInputTypes.DATE,
                date: quandoPre,
                channelId: CANALE,
              },
            });
            // v4.134: anche il preallarme lascia il suo ARMATO (chiave
            // '<id>-pN' = il giorno per cui e' programmato): senza, il tocco
            // e il recupero non avrebbero su cosa appoggiare il segno.
            await AsyncStorage.setItem(PREFISSO_ARMATO + suffissoPre, giornoPre).catch(
              () => {},
            );
            desiderati.add(idPre);
            // v4.138 — IL PING NATIVO (STRATO 1 della conferma): scatta
            // DUE MINUTI dopo la sveglia, verifica la barra in Kotlin
            // (titolo e corpo esatti: la copia del testo v4.136) e conferma
            // al server anche a JavaScript morto e utente assente.
            await armaConfermaNativa(
              suffissoPre,
              quandoPre.getTime() + RITARDO_CONFERMA_MS,
              quandoPre.getTime(),
              '⏰ ' + titoloAvviso(giorniPrima),
              corpoAvviso(scadenza.titolo, scade, giorniPrima),
              giornoPre,
            );
            numero++;
          } catch (errPre) {
            // Un preallarme fallito non tocca né il giorno stesso né le altre
            console.log(
              '[SCADENZE-LOCALI] preallarme p' + giorniPrima + ' non schedulato:',
              errPre instanceof Error ? errPre.message : errPre,
            );
          }
        }

        // v4.118 — se la scadenza e' OGGI e l'avviso risulta EROGATO,
        // dillo al server (la sua push di riserva tace). Chiamato nei punti
        // giusti del ramo qui sotto: EROGATO e' l'unico segnale che conta,
        // "armato" prima delle 08:30 non basta (l'allarme puo' ancora
        // perdersi, e allora la push del server e' esattamente la rete che
        // serve: non va spenta in anticipo).
        const feedbackSeErogato = async () => {
          if (giorno !== giornoIso(adesso)) return;
          const erogato = await AsyncStorage.getItem(chiaveErogato).catch(
            () => null,
          );
          if (erogato === giorno) confermaAllarmeAlServer(scadenza.id, giorno);
        };

        // v4.124: letto UNA volta PRIMA dei due rami — prima il ramo futuro
        // leggeva DOPO aver già schedulato: la sveglia veniva riarmata anche
        // se l'avviso era già stato erogato dalla push "Scade OGGI"
        // (segnaPushScadenzaOggiEroga) = doppione assicurato.
        const giaErogato = await AsyncStorage.getItem(chiaveErogato).catch(
          () => null,
        );

        if (quando.getTime() > adesso.getTime()) {
          // Caso normale: promemoria programmato alle 08:30 del giorno
          // di scadenza (allarme esatto di Android: arriva anche a app
          // chiusa, schermo spento e telefono in risparmio energetico).
          // v4.119 (audit) — REGOLA UNICA: se l'avviso per OGGI è già stato
          // erogato, la sveglia NON si riarma: il controllo sta PRIMA della
          // schedulazione e lo skip la lascia fuori dai "desiderati" (la
          // pulizia finale la cancella se era ancora in orologio).
          // v4.116 — il trigger resta DATE (CALENDAR esiste solo su iOS: su
          // Android la schedulazione veniva rifiutata in silenzio).
          if (giaErogato === giorno) {
            console.log(
              '[SCADENZE-LOCALI] avviso già erogato oggi per',
              scadenza.titolo,
              ': sveglia non riarmata',
            );
            continue;
          }
          await Notifications.scheduleNotificationAsync({
            identifier,
            content: contenuto,
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: quando,
              channelId: CANALE,
            },
          });
          // v4.57: segnala "sveglia armata per questo giorno".
          // v4.75: questo segnale NON e' piu' un blocco: se la sveglia verra'
          // persa, la rete di sicurezza del ramo qui sotto la ripara.
          await AsyncStorage.setItem(chiaveArmato, giorno).catch(() => {});
          desiderati.add(identifier);
          // v4.138 — IL PING NATIVO (STRATO 1 della conferma), come per i
          // preallarmi: alle 08:32 il receiver nativo verifica la barra e
          // conferma al server senza JavaScript e senza l'utente (il caso
          // reale del 30/12/2026: sveglia puntuale, app killata, nessun
          // tocco = nessuna conferma = seconda notifica alle 10:05).
          await armaConfermaNativa(
            scadenza.id,
            quando.getTime() + RITARDO_CONFERMA_MS,
            quando.getTime(),
            contenuto.title,
            corpoAvviso(scadenza.titolo, scade, 0),
            giorno,
          );
          numero++;
        } else {
          // v4.75 — IL BUCO CHIUSO. Il momento e' gia' passato ma la scadenza
          // e' ancora valida (il server non la darebbe piu' a lista dopo
          // mezzanotte). Prima: un solo segnale per "programmato" ed "erogato",
          // quindi una sveglia PERSA silenziava anche l'avviso di recupero.
          // Ora:
          //   1. avviso gia' EROGATO oggi -> vero doppione, ci fermiamo;
          //   2. sveglia ARMATA e notifica ancora NEL VASSOIO -> l'allarme ha
          //      scattato e l'utente ce l'ha davanti: nessun nuovo avviso,
          //      segna erogato;
          //   3. altrimenti (allarme perso, o nessun segno) -> avviso
          //      immediato SUBITO, una volta sola, e segna erogato.
          //
          // v4.119 (audit) — MA se il giorno di scadenza scritto dall'ISO è
          // PRIMA di oggi (telefono locale): è una scadenza SUPERATA che il
          // server consegna ancora nella finestra di cambio giorno (tra
          // mezzanotte e l'una italiane il "giorno del server" resta quello
          // di ieri). Dirle "scade OGGI" era falso: si salta e basta (fra
          // un'oretta esce da sola dalla lista).
          if (giorno < oggiLocale) {
            console.log(
              '[SCADENZE-LOCALI] scadenza già passata (giorno',
              giorno,
              ', oggi', oggiLocale + '): salto',
              scadenza.titolo,
            );
            continue;
          }
          if (giaErogato === giorno) {
            console.log(
              '[SCADENZE-LOCALI] avviso gia erogato oggi per',
              scadenza.titolo,
              ': salto',
            );
            // v4.118: l'avviso e' stato avuto in un giro precedente di
            // oggi: confermalo al server (una volta sola per sessione).
            await feedbackSeErogato();
            continue;
          }

          // v4.138 — IL SEGNO NATIVO (STRATO 1): il ping delle 08:32 ha
          // visto la notifica DAVVERO in barra (verifica in Kotlin, titolo
          // e corpo esatti, a JavaScript morto e utente assente: il caso
          // reale del 30/12/2026). L'avviso e' stato AVUTO: segni
          // identici (EROGATO + conferma) e NESSUN recupero immediato.
          const scattatoNatOggi = await svegliaScattataNativa(scadenza.id).catch(
            () => null,
          );
          if (scattatoNatOggi === giorno) {
            await AsyncStorage.setItem(chiaveErogato, giorno).catch(() => {});
            confermaAllarmeAlServer(scadenza.id, giorno);
            // v4.143 — IL RAPPORTO: il receiver racconta COME e' arrivata
            // la prova (barra=si/no momento-passato POST=esito): la
            // diagnosi del mattino si legge dai fatti, non si indovina.
            const rapporto = await leggiRapportoConferma().catch(() => null);
            if (rapporto) {
              console.log('[SCADENZE-LOCALI] rapporto conferma nativa:', rapporto);
            }
            console.log(
              '[SCADENZE-LOCALI] conferma nativa del ping per',
              scadenza.titolo,
              ': avviso erogato in barra, nessun recupero',
            );
            continue;
          }

          // v4.121 — IL RECUPERO NON RIPETE QUANTO IL SERVER HA GIÀ DETTO.
          // Il caso comune che restava scoperto: sveglia scattata alle 08:30,
          // push di riserva del server arrivata dopo le 08:35, l'utente ha
          // SVAZZATO via gli avvisi e riapre l'app alle 09:15: il vassoio è
          // vuoto (il controllo qui sotto non vede più nulla) e il recupero
          // ripeteva l'avviso = doppione garantito proprio per chi svuota
          // il vassoio al mattino. Ora il server dice in LISTA se la push
          // "Scade OGGI" di oggi è già stata consegnata (campo
          // pushInviataOggi): in quel caso l'utente l'avviso L'HA avuto —
          // si segna erogato e si tace. Se il server è vecchio (campo
          // assente = false) il comportamento resta quello di prima.
          if (giorno === oggiLocale && scadenza.pushInviataOggi === true) {
            await AsyncStorage.setItem(chiaveErogato, giorno).catch(() => {});
            console.log(
              '[SCADENZE-LOCALI] push "Scade OGGI" già consegnata dal server per',
              scadenza.titolo,
              ': niente recupero',
            );
            continue;
          }

          // Il vassoio dice se la sveglia e' SCATTATA (notifica presente).
          // API mancante o errore = non sappiamo: comportamento sicuro,
          // l'avviso immediato esce comunque (mai piu' il silenzio totale).
          let svegliaNelVassoio = false;
          try {
            if (
              Notifications.getPresentedNotificationsAsync &&
              typeof Notifications.getPresentedNotificationsAsync === 'function'
            ) {
              const presentate = await Notifications.getPresentedNotificationsAsync();
              svegliaNelVassoio = presentate.some(
                (n: { request?: { identifier?: string } }) =>
                  n?.request?.identifier === identifier,
              );
            }
          } catch {
            // Vassoio non leggibile: prosegui con l'avviso immediato.
          }

          if (svegliaNelVassoio) {
            // L'allarme e' scattato: l'avviso e' gia' davanti all'utente.
            await AsyncStorage.setItem(chiaveErogato, giorno).catch(() => {});
            console.log(
              '[SCADENZE-LOCALI] sveglia scattata nel vassoio per',
              scadenza.titolo,
              ': nessun doppione',
            );
            // v4.118: sveglia AVUTA = feedback al server, la push di
            // riserva "Scade OGGI" per oggi non serve.
            await feedbackSeErogato();
            continue;
          }

          // Allarme perso (o mai armato): avviso immediato SUBITO.
          // v4.119 (audit): nel canale GIUSTO (prima trigger null = canale
          // di riserva della libreria: silenziando "Avvisi del portale" il
          // recupero non rispettava la scelta dell'utente).
          // v4.136: utente dentro l'app = NIENTE notifica di sistema
          // (stessa dinamica dei preallarmi, caso 23/12/2026 — poteva
          // ripetersi giovedi' 24/12 col giorno stesso): toast in app +
          // SEGNALI IDENTICI (EROGATO + feedback al server).
          if (utentePresente()) {
            try {
              toast.info(
                titoloAvviso(0),
                `"${scadenza.titolo}" scade ${quandoScade(scade, 0)} — avviso del telefono`,
              );
            } catch {
              // Il toast non deve mai bloccare i segni (mai il silenzio).
            }
            await AsyncStorage.setItem(chiaveErogato, giorno).catch(() => {});
            // v4.118: l'avviso di recupero e' erogato ADESSO: feedback al
            // server, cosi' la sua push di riserva non lo raddoppia.
            await feedbackSeErogato();
            numero++;
            console.log(
              '[SCADENZE-LOCALI] sveglia del giorno perso: utente dentro app, avviso toast senza notifica per',
              scadenza.titolo,
            );
          } else {
            await Notifications.scheduleNotificationAsync({
              identifier,
              content: contenuto,
              trigger: { channelId: CANALE },
            });
            await AsyncStorage.setItem(chiaveErogato, giorno).catch(() => {});
            // v4.118: l'avviso di recupero e' erogato ADESSO: feedback al
            // server, cosi' la sua push di riserva non lo raddoppia.
            await feedbackSeErogato();
            numero++;
          }
        }
      } catch (err) {
        // v4.116: questa scadenza salta, le altre proseguono.
        console.log(
          '[SCADENZE-LOCALI] errore su una scadenza, continuo con le altre:',
          scadenza?.titolo,
          err instanceof Error ? err.message : err,
        );
      }
    }

    // v4.124 — Cancella SOLO gli allarmi non piu' desiderati (pagate,
    // erogate, sparite): gli altri restano in orologio SENZA finestre vuote
    // (prima: cancel-all e poi ricrea; un kill dell'app in mezzo = telefono
    // muto finché la prossima sync). Se la lettura fallisce non si cancella
    // NIENTE: si riprova alla prossima sync.
    try {
      const presenti = await Notifications.getAllScheduledNotificationsAsync();
      for (const notifica of presenti) {
        if (
          notifica.identifier.startsWith(PREFISSO_ID) &&
          !desiderati.has(notifica.identifier)
        ) {
          await Notifications.cancelScheduledNotificationAsync(
            notifica.identifier,
          ).catch(() => {});
          // v4.138: il ping nativo di questa sveglia non serve piu'
          // (pagata, erogata, sparita): giu' come la sveglia.
          await cancellaConfermaAllarme(
            notifica.identifier.slice(PREFISSO_ID.length),
          );
        }
      }
    } catch {
      // vassoio non leggibile: niente cancellazioni, i vecchi allarmi restano
    }

    // v4.57 — Pulizia dei segnali vecchi: le scadenze pagate o passate non
    // sono piu' nella lista del server, i loro segnali non servono piu'.
    // v4.75: la pulizia ora copre ENTRAMBI i segnali (armato + erogato).
    // v4.134: le chiavi dei PREALLARMI ('<id>-pN') valgono come la scadenza
    // che le porta: la validita' si giudica sull'id DI BASE — prima, col
    // confronto secco, ogni chiave di preallarme sarebbe stata cancellata
    // a ogni sync (le chiavi -pN non esistevano ancora: la v4.134 le crea).
    try {
      const validi = new Set(
        scadenze
          .filter((s) => !s.pagata && dataDaIso(s.dataScadenza))
          .map((s) => s.id),
      );
      const tutte = await AsyncStorage.getAllKeys();
      const daTogliere = tutte.filter((k) => {
        const id =
          k.startsWith(PREFISSO_ARMATO)
            ? k.slice(PREFISSO_ARMATO.length)
            : k.startsWith(PREFISSO_EROGATO)
              ? k.slice(PREFISSO_EROGATO.length)
              : null;
        if (id === null) {
          return false;
        }
        const base = id.replace(/-p\d+$/, '');
        return !validi.has(base);
      });
      if (daTogliere.length > 0) await AsyncStorage.multiRemove(daTogliere);
    } catch {
      // Storage indisponibile: la pulizia riprovera' alla prossima sync.
    }

    console.log('[SCADENZE-LOCALI] promemoria schedulati:', numero);
    return numero;
  } catch {
    // Qualunque problema (offline, endpoint, storage): resta tutto come
    // prima, i promemoria si aggiornano alla prossima apertura.
    return 0;
  }
}
