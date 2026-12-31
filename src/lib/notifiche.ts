/**
 * Notifiche di sistema (v3.4 - versione silenziosa).
 *
 * Quando un download finisce, l'app publica una notifica VERA di Android:
 * compare nella barra di stato, in alto (dove ci sono ora e batteria),
 * con l'icona dell'app e resta nel pannello notifiche - come i download
 * di Chrome e di tutte le app.
 *
 * PERCHE' NELLA v3.3 SI VEDEVA UN ERRORE NEI LOG ("Cannot find native
 * module 'ExpoPushTokenManager'"): il codice JavaScript della libreria
 * notifiche, appena viene caricato, chiede immediatamente 12 moduli
 * NATIVI che devono essere compilati DENTRO l'app. Se il dev client in
 * uso e' stato costruito prima, quei pezzi non ci sono ancora: il
 * caricamento fallisce e l'errore finisce nei log anche se protetto.
 *
 * SOLUZIONE v3.4 (gate silenzioso): PRIMA di caricare il codice della
 * libreria verifichiamo con requireOptionalNativeModule (che restituisce
 * null senza lanciare errori) se tutti i 12 pezzi nativi esistono.
 * Se manca anche uno solo, NON carichiamo proprio il codice: zero errori,
 * zero log, zero crash - l'app resta identica a prima e i download
 * continuano a funzionare con il toast classico. Dopo la ricostruzione
 * del dev client (una volta sola) i 12 pezzi ci sono tutti: il gate si
 * apre da solo e le notifiche vere si attivano senza altre modifiche.
 *
 * Perche' e' sicuro: la lista dei 12 nomi e' verificata 1 a 1 sia sul
 * lato JavaScript (requireNativeModule nei file .native.js) sia sul
 * lato nativo (annotazioni Name() nelle classi Kotlin): dopo il rebuild
 * tutti e 12 risultano registrati, quindi il gate si apre sempre.
 *
 * Attivazione definitiva (una volta sola): ricostruire il dev client
 * dopo `npm install` - vedi istruzioni consegnate a parte.
 *
 * Novita' v4.0 (gli avvisi del server si VEDONO anche a app aperta):
 * - canale Android "pfc-alerts-v2" ("Avvisi del portale"): e' il canale
 *   che il server usa per le push FCM (nuovi documenti, messaggi,
 *   scadenze): creato dentro l'app perche' Android lo raggruppi bene
 *   e lo trovi nelle impostazioni notifiche dell'app.
 * - mostraAvvisoLocale(): quando arriva una push CON L'APP APERTA,
 *   Android non mostra da solo niente: lo publichiamo noi come notifica
 *   locale nella barra di stato (prima il messaggio finiva solo nei log
 *   e al cliente non arrivava nulla).
 * - sulToccoNotifica(): se il cliente tocca l'avviso, l'app si apre
 *   esattamente sul documento/messaggio giusto (deep-link).
 *
 * Novita' v4.2 (arrivi IMMEDIATI, via il secondo di attesa):
 * - mostraAvvisoLocale ora pubblica la notifica SUBITO (niente timer di
 *   1 secondo per agganciare il canale giusto).
 * - v4.118 CORREZIONE: il vecchio commento diceva "la libreria non
 *   permette il canale nelle richieste immediate" — FALSO per la
 *   versione in uso (expo-notifications 0.29: il tipo
 *   ChannelAwareTriggerInput = { channelId } e' esattamente la
 *   richiesta immediata col canale). Prima si usava trigger null e le
 *   notifiche immediate finivano nel canale di riserva
 *   "expo_notifications_fallback_notification_channel": se l'utente
 *   silenziava "Avvisi del portale", i locali immediati non rispettavano
 *   la scelta. Ora indicano ESPLICITAMENTE "pfc-alerts-v2".
 * - Il canale "pfc-alerts-v2" serve anche alle push del server quando
 *   l'app e' CHIUSA (e' Android a mostrarle, col canale che il server
 *   indica nel messaggio), ed e' creato ADESSO ANCHE NATIVO da
 *   MainActivity.kt a processo avviato: la prima push dopo
 *   l'installazione trova il canale anche se JavaScript non e' mai
 *   partito.
 *
 * Novita' v4.3 (promemoria scadenze che arrivano ANCHE a app chiusa):
 * - esposto caricaModuloNotifiche(): il nuovo modulo scadenze-locali.ts
 *   usa lo STESSO gate silenzioso (12 pezzi nativi) per schedulare i
 *   promemoria di scadenza nell'orologio interno di Android (Alarm
 *   Manager esatti), che scattano anche se l'app e' chiusa da giorni.
 *
 * Novita' v4.125 (gli arrivi suonano):
 * - l'handler qui sotto aveva shouldPlaySound false: era la scelta
 *   "silenziosa" della v3.4 fatta per le notifiche di DOWNLOAD. Ma dalla
 *   v4.118 quelle notifiche non esistono piu' (notificaDownload rimossa
 *   come codice morto) e il muto e' rimasto: risultato, tutto cio' che
 *   arriva a app APERTA (avvisi del portale, sveglie delle scadenze)
 *   compariva ma NON suonava. Le notifiche locali oggi sono SOLO arrivi:
 *   l'handler ora suona sempre.
 * - a app CHIUSA niente cambia (e non dipendeva da questo handler): il
 *   suono lo mette il canale Android "pfc-alerts-v2", che expo crea col
 *   suono di DEFAULT quando "sound" non e' indicato (verificato nel
 *   sorgente Kotlin della libreria 0.29.14:
 *   createSoundUriFromArguments ritorna DEFAULT_NOTIFICATION_URI quando
 *   la chiave manca). Il server inoltre manda defaultSound: true.
 *
 * Novita' v4.126 (suono GARANTITO + pallino sull'icona + prova da 5 secondi):
 * - CASO REALE del 24/11: sveglia "scade tra 6 giorni" arrivata alle 08:30
 *   ma (con il telefono NON in silenzioso) senza suono. Verifica fatta nel
 *   codice e nei sorgenti della libreria: a app CHIUSA il suono lo decide
 *   SOLO il canale Android; il nostro era "pfc-alerts-v2", che su OGNI
 *   telefono esiste con le impostazioni CONGELATE alla sua PRIMA
 *   creazione: Android ignora ogni modifica successiva (nata da una
 *   versione vecchia dell'app o toccata a mano in Impostazioni). Su carta
 *   le impostazioni del codice sono giuste, ma su un telefono dove quel
 *   canale e' nato/finito diverso il suono non c'e' e NESSUN codice puo'
 *   risistemarlo: l'unica via e' un canale con un ID nuovo.
 * - SOLUZIONE: canale NUOVO "pfc-alerts-v3" (CANALE_AVVISI qui sotto) con
 *   importanza alta, vibrazione e suono ESPLICITO (suono di notifica del
 *   telefono): nasce a processo avviato da MainActivity.kt e qui in
 *   preparaNotifiche. Tutte le notifiche che l'app mostra da sola (sveglie
 *   scadenze 08:30, avvisi a app aperta, Prova suono) lo usano: il suono
 *   non dipende piu' dalla storia del telefono.
 * - "pfc-alerts-v2" resta INTATTO e continua a essere creato: e' il
 *   canale che il server indica nelle push FCM a app chiusa. Non si cambia
 *   perche' i telefoni NON aggiornati non ce l'avrebbero (e le loro push
 *   cadrebbero nel canale di riserva di Firebase, quasi mute).
 * - PROVA SUONO: notificaProvaSuono() manda SUBITO un avviso su
 *   CANALE_AVVISI: e' il pulsante "🔊 Prova suono" in campanella. Se NON
 *   suona, il problema e' del telefono (volume notifiche, canale
 *   silenziato, Non disturbare) e il messaggio della prova spiega dove
 *   guardare. Il pallino numerato sull'icona (badge, come WhatsApp) e'
 *   in badge.ts + badge-conto.ts.
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
// v4.124: il permesso delle PUSH FCM non deve dipendere dai moduli expo:
// se il gate v3.4 è chiuso, Firebase chiede il permesso da solo.
import messaging from '@react-native-firebase/messaging';
// v4.138: la memoria della versione installata (per la ricreazione del
// canale dopo un aggiornamento) e la versione vera del telefono.
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
// v4.138: l'identita' del canale vive in un modulo PURO (canale-avvisi.ts),
// verificato in CI da node (scripts/test-canale.cjs) come badge-conto.ts.
import {
  CANALE_AVVISI,
  CHIAVE_VERSIONE_CANALE,
  serveRicreazioneCanale,
} from './canale-avvisi';
// Chi importava il canale da qui (scadenze-locali, push, campanella)
// continua a importarlo da qui: e' la stessa costante.
export { CANALE_AVVISI };
// v4.140: la riparazione NATIVA dei canali (suono esplicito, v3 mai
// cancellato) — l'unica via per ricreare un canale CHE SUONA.
import { ricreaCanaliSveglieNative } from './diagnostica-notifiche';

type ModuloNotifiche = typeof import('expo-notifications');

/**
 * v4.126 — Canale degli avvisi che l'app mostra DA SOLA: sveglie delle
 * scadenze (08:30, anche a app chiusa), avvisi a app aperta e "Prova
 * suono". Nasce da MainActivity.kt a processo avviato e qui in
 * preparaNotifiche: importanza alta + vibrazione + suono di notifica del
 * telefono, scritti esplicitamente. Canale NUOVO perche' Android congela
 * le impostazioni di un canale alla prima creazione: un ID nuovo e' l'unica
 * via per garantire le impostazioni giuste su OGNI telefono, anche dove il
 * vecchio canale e' nato con una versione vecchia dell'app o e' stato
 * toccato a mano in Impostazioni.
 *
 * v4.138 — da 'pfc-alerts-v3' a 'pfc-alerts-v4' (l'ID e la politica di
 * ricreazione dopo un aggiornamento vivono in canale-avvisi.ts): il caso
 * reale del 24/12/2026, sveglia delle 08:30 arrivata PUNTUALE ma MUTA al
 * primo mattino dopo l'aggiornamento 1.88.37. Il realme dell'utente
 * riarma le restrizioni batteria a ogni installazione (v4.131) e dopo
 * l'aggiornamento puo' toccare anche i canali; Android congela le
 * impostazioni al primo create, quindi nessuna riparazione successiva
 * con lo STESSO id garantisce piu' niente: si passa a un id che sul
 * telefono non esiste, e dopo ogni aggiornamento il canale viene
 * cancellato e ricreato DA ZERO (blocco piu' sotto).
 */

/**
 * I 12 moduli nativi che la libreria notifiche richiede APPENA viene
 * caricata (a livello di modulo, quindi prima di ogni nostra chiamata).
 * Nomi verificati sui due lati: JS (file .native.js) e Kotlin (Name()).
 */
const MODULI_NATIVI_RICHIESTI = [
  'ExpoNotificationsEmitter',
  'ExpoNotificationsHandlerModule',
  'ExpoNotificationPermissionsModule',
  'ExpoNotificationPresenter',
  'ExpoNotificationScheduler',
  'ExpoNotificationChannelManager',
  'ExpoNotificationChannelGroupManager',
  'ExpoNotificationCategoriesModule',
  'ExpoBadgeModule',
  'ExpoPushTokenManager',
  'NotificationsServerRegistrationModule',
  'ExpoBackgroundNotificationTasksModule',
] as const;

/**
 * Gate silenzioso: true solo se TUTTI i pezzi nativi esistono.
 * requireOptionalNativeModule restituisce null senza errori se il
 * modulo manca; non scrive nulla nei log.
 *
 * v4.118: se manca un pezzo, lo diciamo UNA VOLTA nei log con il NOME
 * preciso del modulo assente. Prima il gate taceva del tutto: un nome
 * sbagliato (o un dev client non ricostruito) spegneva TUTTE le
 * notifiche locali senza lasciare la minima traccia di dove cercare.
 */
const moduliMancantiGiaSegnalati = new Set<string>();

function moduliNativiPresenti(): boolean {
  if (Platform.OS !== 'android') {
    return false;
  }
  try {
    for (const nome of MODULI_NATIVI_RICHIESTI) {
      if (!requireOptionalNativeModule(nome)) {
        if (!moduliMancantiGiaSegnalati.has(nome)) {
          moduliMancantiGiaSegnalati.add(nome);
          console.warn(
            `[NOTIFICHE] modulo nativo mancante: ${nome} — notifiche locali disattivate su questa copia (ricostruire il dev client / verificare il nome)`,
          );
        }
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

let gestorePronto = false;

// v4.132 — MEMORIA DELL'ULTIMA PRESENTAZIONE. Quando l'app spinge un
// avviso nella barra (mostraAvvisoLocale, Prova suono, sveglie che
// scattano, arrivi a app aperta) l'istante viene segnato qui. Serve al
// pallino dell'icona (badge.ts): SU ANDROID expo implementa
// setBadgeCountAsync(0) con NotificationManager.cancelAll() (sorgente
// 0.29.14, BadgeHelper.setBadgeCount) — fino alla v4.131 OGNI
// azzera-pallino CANCELLAVA TUTTE le notifiche dell'app ancora in barra.
// Il caso reale del 17/12 ore 23:11: la notifica di prova in Impostazioni
// veniva pubblicata dall'app (log "avviso mostrato a app aperta") e
// CANCELLATA ~250ms dopo dal pallino che si azzera quando il giro
// aggiorna i contatori (la push di prova non è un avviso in campanella:
// il conto resta 0). Android ha annotato "Cannot find enqueued record for
// key" e le statistiche dicevano enqueued 4 / posted 1 / removed 4: tre
// tentativi, tre morti premature. Stesso colpo alle sveglie 08:30 e agli
// avvisi quando tutto era già letto. La campanella sembrava funzionare
// solo perché il suo giro NON aggiorna il pallino. Da qui il pallino legge
// questa memoria: nei 20 secondi dopo una presentazione l'azzera NON
// parte affatto (v. aggiornaBadge in badge.ts).
let ultimaPresentazioneMs = 0;

/**
 * v4.132: true nei 20 secondi dopo l'ultima presentazione — l'avviso è
 * appena stato spinto in barra e una lettura della barra adesso potrebbe
 * NON vederlo ancora (la pubblicazione Android passa per una coda interna:
 * sono esattamente i ~250ms del caso reale). L'azzera-pallino in badge.ts
 * si ferma finché questa finestra è aperta.
 */
export function seiSubitoDopoUnaPresentazione(): boolean {
  return Date.now() - ultimaPresentazioneMs < 20_000;
}

/** v4.132: segna adesso come istante dell'ultima presentazione. */
function segnaPresentazione(): void {
  ultimaPresentazioneMs = Date.now();
}
/**
 * v4.118: memoria dell'ESITO del permesso (prima si ricordava solo CHE
 * era stato chiesto). Con il vecchio flag, un permesso NEGATO alla prima
 * chiamata restituiva false, ma DALLA SECONDA in poi il blocco veniva
 * saltato del tutto e la funzione restituiva true SENZA permesso: chi
 * chiamava credeva di aver programmato promemoria che non sarebbero mai
 * comparsi. Ora: se non è ancora TRUE si rilegge il permesso reale del
 * sistema a ogni chiamata — se l'utente lo concede dopo (dalle
 * impostazioni), la funzione si riprende da sola; se resta negato,
 * restituisce false SEMPRE.
 */
let permessoOk: boolean | null = null;
let categoriaPronta = false;

/** Carica il modulo solo se i pezzi nativi ci sono tutti; null altrimenti. */
async function caricaModulo(): Promise<ModuloNotifiche | null> {
  try {
    // GATE v3.4: senza i 12 pezzi nativi non si carica nemmeno il codice
    // JS della libreria - cosi' l'errore "ExpoPushTokenManager" non puo'
    // piu' comparire in nessun log.
    if (!moduliNativiPresenti()) {
      return null;
    }
    return await import('expo-notifications');
  } catch {
    return null;
  }
}

/**
 * v4.3: accesso al modulo notifiche PER IL GATE (usato da scadenze-locali.ts
 * per schedulare i promemoria di scadenza). Stessa regola: se i pezzi
 * nativi non ci sono, ritorna null senza alcun errore nei log.
 */
export async function caricaModuloNotifiche(): Promise<ModuloNotifiche | null> {
  return caricaModulo();
}

/**
 * v4.121 — UNA SOLA FINESTRA "Consenti notifiche" PER TUTTA L'APP.
 *
 * Il problema reale: al login il permesso veniva chiesto DUE volte quasi
 * insieme, da due librerie diverse — registerPushForCurrentUser lo chiedeva
 * con Firebase (messaging().requestPermission) e, un attimo dopo, la sync
 * delle scadenze lo richiedeva di nuovo con expo (preparaNotifiche). Su
 * Android 13+ due richieste POST_NOTIFICATIONS ravvicinate possono farne
 * ignorare una e registrare l'esito come NEGATO anche quando l'utente ha
 * detto sì alla prima finestra: il permesso sembrava perso finché l'utente
 * non lo ridava a mano dalle impostazioni.
 *
 * Ora tutti i percorsi passano da qui: chi arriva mentre la richiesta è in
 * volo riceve la STESSA Promise (mutex) — un dialogo solo, un esito solo.
 * Semantica invariata rispetto a v4.118: la finestra si apre UNA volta sola
 * nella vita dell'app; se negata, le chiamate successive NON insistono (si
 * rilegge solo lo stato del sistema, così se l'utente concede dopo dalle
 * impostazioni, tutto riparte da solo).
 */
let richiestaPermessoInCorso: Promise<boolean> | null = null;

export function assicuraPermessoNotifiche(): Promise<boolean> {
  if (permessoOk === true) return Promise.resolve(true);
  if (richiestaPermessoInCorso) return richiestaPermessoInCorso;
  richiestaPermessoInCorso = (async () => {
    try {
      const Notifications = await caricaModulo();
      if (!Notifications) {
        // v4.124 — Moduli expo assenti (gate v3.4 chiuso): le push FCM NON
        // devono dipendere da loro. Firebase gestisce il permesso da solo:
        // chiediamolo direttamente, così la registrazione del token (e tutte
        // le push dello studio) non muoiono solo perché le notifiche LOCALI
        // (sveglie scadenze, avvisi a app aperta) non sono disponibili su
        // questa copia. Se il permesso era già stato negato, Android
        // risponde DENIED senza riaprire finestre.
        try {
          const stato = await messaging().requestPermission();
          permessoOk =
            stato === messaging.AuthorizationStatus.AUTHORIZED ||
            stato === messaging.AuthorizationStatus.PROVISIONAL;
          return permessoOk;
        } catch {
          return false;
        }
      }
      const stato = await Notifications.getPermissionsAsync();
      if (stato.granted) {
        permessoOk = true;
        return true;
      }
      if (permessoOk === null) {
        // Prima richiesta della vita dell'app: apre il dialogo di sistema.
        permessoOk = (await Notifications.requestPermissionsAsync()).granted;
        return permessoOk;
      }
      // Già chiesto e negato: niente finestra, false onesto.
      return false;
    } catch {
      return false;
    } finally {
      richiestaPermessoInCorso = null;
    }
  })();
  return richiestaPermessoInCorso;
}

/**
 * Prepara tutto il necessario (gestore, permesso, canale "Download").
 * Idempotente: si puo' chiamare a ogni download senza sprechi.
 * Ritorna true se le notifiche sono realmente disponibili.
 */
export async function preparaNotifiche(): Promise<boolean> {
  try {
    const Notifications = await caricaModulo();
    if (!Notifications) return false;

    if (!gestorePronto) {
      Notifications.setNotificationHandler({
        // v4.125: shouldPlaySound TRUE. Prima era false, la scelta
        // silenziosa della v3.4 fatta per i download: con i download come
        // notifica spariti (v4.118), false non resta piu' nessuna
        // notifica locale che debba stare muta — avvisi del portale
        // (mostraAvvisoLocale, qui sotto) e sveglie scadenze
        // (scadenze-locali.ts) sono tutti arrivi che l'utente deve
        // sentire. Il suono e' quello di sistema (volume Notifiche del
        // telefono, canale pfc-alerts-v2 con suono default).
        handleNotification: async () => ({
          // v4.118: su questa versione della libreria (0.29) il campo
          // corretto resta shouldShowAlert. Dalla 0.30 (Expo SDK 53) il
          // type lo marca deprecato in favore di shouldShowBanner +
          // shouldShowList: AL PASSAGGIO DI SDK qui vanno aggiunti i due
          // campi nuovi (banner: true, list: true) prima di togliere
          // questo, altrimenti a schermo non compare piu' niente.
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      gestorePronto = true;
      // v4.132: ogni notifica presentata mentre l'app gira aggiorna la
      // memoria della presentazione — sveglie che scattano comprese: qui
      // passa TUTTO ciò che expo mostra mentre JavaScript è vivo. Il
      // listener resta attaccato per tutta la vita del processo di
      // proposito (memoria globale del modulo, non di una schermata).
      try {
        Notifications.addNotificationReceivedListener(() =>
          segnaPresentazione(),
        );
      } catch {
        // listener non disponibile su questa copia: la memoria resta sui
        // due punti espliciti (mostraAvvisoLocale e Prova suono)
      }
    }

    // v4.121: il permesso passa dal MUTEX condiviso (assicuraPermessoNotifiche
    // qui sopra): stessa semantica di prima — la finestra di sistema si apre
    // UNA volta sola, poi solo rilettura dello stato — ma se il login sta
    // GIÀ chiedendo il permesso (registerPushForCurrentUser usa la stessa
    // funzione), qui non si apre un secondo dialogo: si aspetta l'esito di
    // quello già aperto (prima due richieste ravvicinate potevano farne
    // ignorare una e registrare un "negato" falso).
    if (!(await assicuraPermessoNotifiche())) return false;

    // v4.118: il canale "download" non esiste più: la sua unica
    // utente (notificaDownload, rimossa — codice morto) non lo indicava
    // mai veramente (le notifiche immediate finivano nel canale di
    // riserva della libreria). Sui telefoni dove era già stato creato
    // viene cancellato da MainActivity.kt all'avvio.

    // v4.126: canale NUOVO degli avvisi mostrati dall'app (sveglie scadenze,
    // avvisi a app aperta, Prova suono). Le impostazioni che contano qui
    // sono quelle scritte da MainActivity.kt a processo avviato (con suono
    // ESPLICITO): questo create resta per avere il canale anche se il
    // momento del native non fosse passato, con la stessa identica descrizione.
    await Notifications.setNotificationChannelAsync(CANALE_AVVISI, {
      name: 'Avvisi e sveglie del telefono',
      description: "Sveglie delle scadenze (08:30) e avvisi mostrati dall'app",
      importance: Notifications.AndroidImportance.HIGH,
    });

    // v4.0: canale degli AVVISI DEL SERVER. Il server (push FCM di
    // nuovi documenti, messaggi e scadenze) usa proprio questo id quando
    // l'app e' CHIUSA (e' Android a mostrarle): resta INTATTO perche' i
    // telefoni NON aggiornati non avrebbero il canale nuovo (v4.126), le
    // cui push cadrebbero nel canale di riserva di Firebase (quasi mute).
    await Notifications.setNotificationChannelAsync('pfc-alerts-v2', {
      name: 'Avvisi del portale',
      description: 'Nuovi documenti, messaggi e scadenze dello studio',
      importance: Notifications.AndroidImportance.HIGH,
    });

    // v4.138 — AGGIORNAMENTO APPENA FATTO = NON CI SI FIDA. Il caso reale
    // del 24/12/2026: sveglia muta al primo mattino dopo l'aggiornamento
    // 1.88.37. Il realme riarma le restrizioni batteria a ogni install
    // (v4.131) e puo' toccare anche i canali; Android congela le
    // impostazioni al primo create, quindi la lettura puo' dire "sano"
    // mentre il telefono suona diversamente.
    //
    // v4.140 — LA RICREAZIONE NON E' PIU' DEL JAVASCRIPT, E' NATIVA. Il
    // caso reale del 31/12/2026 ha mostrato DUE difetti della versione
    // JS (v4.138): 1) la create di expo senza il campo sound nasce MUTA e
    // Android la congela — il canale fresco era un canale senza suono;
    // 2) cancellare "pfc-alerts-v3" ARIA LE SVEGLIE: le sveglie armate
    // dalla versione precedente puntano a v3, e se la sincronizzazione
    // che le riarma su v4 non arriva in fondo (rete lenta, app chiusa
    // troppo presto — esattamente il "Prova suono" di ieri sera), ogni
    // sveglia futura spara su un canale che NON ESISTE PIU' e Android
    // la lascia cadere SENZA TRACCIA: la 08:30 del 31/12 non e' mai
    // comparsa. Da oggi: il canale v4 viene cancellato e ricreato DAL
    // NATIVO col suono ESPLICITO del telefono (come MainActivity.kt) e
    // il canale v3 NON viene piu' cancellato da nessuno (creato solo se
    // manca): resta la rete delle sveglie orfane, sempre. La sync
    // riarmerebbe comunque tutto su v4 al primo giro riuscito.
    try {
      const versioneAttuale =
        Application.nativeApplicationVersion ??
        Constants.expoConfig?.version ??
        'sconosciuta';
      const versioneSalvata = await AsyncStorage.getItem(
        CHIAVE_VERSIONE_CANALE,
      ).catch(() => null);
      if (serveRicreazioneCanale(versioneSalvata, versioneAttuale)) {
        const sistemo = await ricreaCanaliSveglieNative();
        if (sistemo) {
          // Il rapporto della campanella lo racconta ("l'app l'ha
          // risistemato da sola, col suono"): e' esattamente cio' che
          // e' successo. Se il nativo manca (copie vecchie, iOS) o
          // rifiuta, la riparazione expo di garantisciCanaleAvvisi (qui
          // sotto) resta la via di riserva di ogni giro.
          riparazioneDaSegnalare = true;
          console.log(
            '[NOTIFICHE] nuova versione (' +
              (versioneSalvata ?? 'mai vista') +
              ' -> ' +
              versioneAttuale +
              '): canale delle sveglie ricreato dal NATIVO col suono esplicito (v4.140)',
          );
        }
        await AsyncStorage.setItem(CHIAVE_VERSIONE_CANALE, versioneAttuale).catch(
          () => {},
        );
      }
    } catch {
      // La ricreazione dopo aggiornamento non deve mai bloccare il resto
      // (permesso, canale v2, categoria): al peggio resta la v4.129.
    }

    // v4.129: VERIFICA E RIPARAZIONE del canale degli avvisi. Android
    // CONGELA le impostazioni di un canale alla sua PRIMA creazione: se
    // sul telefono il canale e' stato SPENTO (toccato a mano nelle
    // impostazioni di sistema) o e' nato muto, il create qui sopra NON
    // lo risistema (Android ignora i create successivi) e ogni notifica
    // spinta sul canale sparisce SENZA TRACCIA: niente barra, niente
    // suono, niente errore — e il rapporto della prova v4.128 diceva
    // "mostrata" perche' la CREAZIONE riusciva comunque. Ora prima di
    // ogni presentazione l'app LEGGE lo stato reale del canale e, se e'
    // assente, spento o muto, lo cancella e lo RICREA con le impostazioni
    // garantite: la notifica che segue parte su un canale sano.
    const statoCanale = await garantisciCanaleAvvisi();
    if (statoCanale.sistemato) {
      console.log(
        '[NOTIFICHE] canale pfc-alerts-v4 spento/muto: cancellato e ricreato con impostazioni garantite',
      );
    }

    // v4.54: categoria degli avvisi CON PULSANTI, come sulla web app
    // ("Apri" e "Segna come letto"). La categoria si registra UNA volta:
    // le notifiche la citano con categoryIdentifier (mostraAvvisoLocale)
    // e Android disegna i due pulsanti sotto il testo dell'avviso.
    // Il tocco del corpo dell'avviso resta quello di sempre: apre l'app
    // sul documento/messaggio giusto (deep-link di sulToccoNotifica).
    if (!categoriaPronta) {
      try {
        await Notifications.setNotificationCategoryAsync('pfc-avviso', [
          {
            identifier: 'apri',
            buttonTitle: 'Apri',
            options: { opensAppToForeground: true },
          },
          {
            identifier: 'segna_lette',
            buttonTitle: 'Segna come letto',
            // NON porta l'app davanti: l'avviso locale nasce solo a app
            // APERTA, quindi l'azione arriva al listener in silenzio (l'app
            // e' gia' in mano al cliente). Il lavoro vero lo fa push.ts.
            options: { opensAppToForeground: false },
          },
        ]);
        categoriaPronta = true;
      } catch {
        // Categoria non disponibile: le notifiche restano senza pulsanti,
        // tutto il resto funziona come prima (tocco = deep-link).
      }
    }
    return true;
  } catch {
    // Dev client senza i moduli nativi (ricostruzione non ancora fatta).
    return false;
  }
}

/**
 * v4.129 — IL CANALE DEGLI AVVISI NON SI DÀ PIÙ PER SCONTATO.
 *
 * Perché esiste: il caso reale del 13/12 ore 14:04 — la prova in
 * Impostazioni diceva "Push arrivata, mostrata dall'app alle 14:04" ma
 * il cliente NON vedeva NIENTE e NON sentiva NIENTE. La diagnosi ha
 * trovato il buco: "mostrata" significa solo che expo ha CREATO la
 * notifica (scheduleNotificationAsync risolto true); che Android la
 * abbia accettata nessuno lo verificava. Se il canale "pfc-alerts-v4"
 * sul telefono è SPENTO o muto (le impostazioni di un canale sono
 * CONGELATE alla prima creazione: v4.126), NotificationManager.notify()
 * non fa NIENTE — niente barra, niente suono, niente errore — e il
 * permesso d'app (concesso) e l'interruttore (attivo) non dicono
 * NIENTE sul canale: sono tre interruttori separati nelle impostazioni
 * di Android.
 *
 * La riparazione è possibile: cancellare il canale e ricrearlo con lo
 * STESSO id. Android accetta le impostazioni NUOVE di un canale
 * ricreato (il vecchio resta solo come "canale eliminato" nella
 * lista delle impostazioni di sistema: un tombstone innocuo).
 * Il suono NON viene scritto esplicitamente: la chiave assente fa
 * nascere il canale col suono di default del telefono
 * (DEFAULT_NOTIFICATION_URI, verificato nei sorgenti della libreria
 * 0.29.14 — lo stesso accordo nativo/JS della v4.126).
 *
 * Freno antirumore: al massimo UNA riparazione al minuto — se il
 * telefono la ri-spegne subito dopo, si evita il ciclo
 * cancella/ricrea a ogni notifica (si riprova dopo 60 secondi).
 */

/** Lo stato REALE del canale degli avvisi letto dal telefono. */
export type StatoCanaleAvvisi = {
  /** false: moduli nativi assenti (gate v3.4 chiuso) o lettura fallita. */
  disponibile: boolean;
  /** Il canale esiste sul telefono. */
  esiste: boolean;
  /** Importanza alta (popup a schermo + suono consentito). */
  importanzaAlta: boolean;
  /** Il canale ha un suono (expo legge null quando è muto). */
  conSuono: boolean;
  /** true SOLO se QUESTA chiamata l'ha cancellato e ricreato. */
  sistemato: boolean;
};

const ATTESA_TRA_RIPARAZIONI_MS = 60 * 1000;
let ultimaRiparazioneCanale = 0;
let riparazioneDaSegnalare = false;

/**
 * v4.129: segnale consume-once per il rapporto della prova: true se
 * DOPO l'ultimo rapporto una riparazione è avvenuta (di solito nel
 * preparaNotifiche del giro onMessage della prova stessa). Il rapporto
 * lo racconta anche se la rilettura ora è sana: "era spento e l'app
 * l'ha risistemata" è l'unica spiegazione onesta degli arrivi spariti.
 */
export function prendiRiparazioneCanaleDaSegnalare(): boolean {
  const era = riparazioneDaSegnalare;
  riparazioneDaSegnalare = false;
  return era;
}

/**
 * v4.129: legge lo stato reale del canale degli avvisi e, se è assente,
 * SPENTO (importanza sotto alta) o MUTO (senza suono), lo cancella e lo
 * ricrea con le impostazioni garantite (importanza alta + suono di
 * default del telefono). Ritorna lo stato FINALE e "sistemato" se QUESTA
 * chiamata ha riparato. Silenziosa su ogni errore: al peggio lo stato
 * resta "non disponibile" e il rapporto lo dice.
 */
export async function garantisciCanaleAvvisi(): Promise<StatoCanaleAvvisi> {
  const nonDisponibile: StatoCanaleAvvisi = {
    disponibile: false,
    esiste: false,
    importanzaAlta: false,
    conSuono: false,
    sistemato: false,
  };
  try {
    const Notifications = await caricaModulo();
    if (!Notifications) return nonDisponibile;

    const leggiStato = async (): Promise<{
      esiste: boolean;
      importanzaAlta: boolean;
      conSuono: boolean;
    }> => {
      const canale = await Notifications.getNotificationChannelAsync(
        CANALE_AVVISI,
      );
      return {
        esiste: Boolean(canale),
        // expo 0.29 mappa l'importanza nel suo enum (HIGH = 6): un canale
        // spento dal telefono legge NONE (2) o valori sotto HIGH.
        importanzaAlta: Boolean(
          canale &&
            Number(canale.importance) >= Number(Notifications.AndroidImportance.HIGH),
        ),
        // il serializzatore della libreria legge il suono del canale:
        // null = muto, 'default' = suono di sistema, 'custom' = suono
        // scelto (es. quello scritto da MainActivity.kt).
        conSuono: Boolean(canale && canale.sound != null),
      };
    };

    let stato = await leggiStato();
    const rotto =
      !stato.esiste || !stato.importanzaAlta || !stato.conSuono;
    let sistemato = false;
    if (rotto && Date.now() - ultimaRiparazioneCanale > ATTESA_TRA_RIPARAZIONI_MS) {
      ultimaRiparazioneCanale = Date.now();
      // v4.140 — la riparazione PRIMA via NATIVA (ricreaCanaliSveglie del
      // modulo diagnostica): cancella e ricrea il canale col suono ESPLICITO
      // del telefono, come MainActivity.kt. E' l'unica via che puo' scrivere
      // il suono: la create di expo qui sotto nasce senza suono e Android la
      // congelerebbe muta (il caso reale del 31/12/2026: canale ricreato
      // dalla v4.129/v4.138 via expo rimasto muto). Il nativo, se c'e',
      // risana anche "pfc-alerts-v3" se mancante (mai cancellarlo: la rete
      // delle sveglie orfane).
      const nativo = await ricreaCanaliSveglieNative();
      if (!nativo) {
        // Via di riserva expo (copie v4.129-4.139, iOS, nativo assente):
        // cancellato e ricreato con lo stesso id (Android accetta le
        // impostazioni nuove: vedi il commento del blocco sopra). Al peggio
        // il canale resta muto ma VISIBILE; MainActivity lo risana col suono
        // al prossimo processo solo se qui era sparito del tutto.
        if (stato.esiste) {
          await Notifications.deleteNotificationChannelAsync(CANALE_AVVISI);
        }
        await Notifications.setNotificationChannelAsync(CANALE_AVVISI, {
          name: 'Avvisi e sveglie del telefono',
          description: "Sveglie delle scadenze (08:30) e avvisi mostrati dall'app",
          importance: Notifications.AndroidImportance.HIGH,
        });
      }
      stato = await leggiStato();
      // "sistemato" vale solo se la rilettura CONFERMA il canale sano: se
      // il telefono lo ri-spegne subito, il rapporto deve dire la verita'
      // ("ancora spento o muto") invece di promettere che ora funziona.
      sistemato = stato.esiste && stato.importanzaAlta && stato.conSuono;
      if (sistemato) {
        riparazioneDaSegnalare = true;
      }
    }
    return { disponibile: true, ...stato, sistemato };
  } catch {
    return nonDisponibile;
  }
}

/**
 * v4.129: la notifica è DAVVERO nella barra di stato del telefono?
 * Cerca tra le notifiche PRESENTI (getPresentedNotificationsAsync) quella
 * col titolo dato: la prova la chiama col titolo dell'ultima push ricevuta.
 * Ritorna null se non verificabile (moduli assenti o lettura fallita) —
 * il rapporto della prova distingue i tre esiti.
 */
export async function notificaInBarra(titolo: string): Promise<boolean | null> {
  try {
    const Notifications = await caricaModulo();
    if (!Notifications) return null;
    const cercato = String(titolo ?? '').trim();
    if (!cercato) return null;
    const presenti = await Notifications.getPresentedNotificationsAsync();
    return presenti.some(
      (n) => String(n?.request?.content?.title ?? '').trim() === cercato,
    );
  } catch {
    return null;
  }
}

/**
 * v4.0: publica un AVVISO del portale (nuovo documento, messaggio,
 * scadenza) nella barra di stato, per gli arrivi mentre l'app e' APERTA
 * (a app chiusa e' Android che mostra da solo le push del server).
 * In "dati" si puo' passare { url: '...' } per aprire il punto giusto
 * dell'app quando l'avviso viene toccato (vedi sulToccoNotifica).
 * Ritorna true se l'avviso e' stato davvero creato.
 */
export async function mostraAvvisoLocale(
  titolo: string,
  corpo: string,
  dati?: Record<string, string>,
): Promise<boolean> {
  try {
    if (!(await preparaNotifiche())) return false;
    const Notifications = await caricaModulo();
    if (!Notifications) return false;
    await Notifications.scheduleNotificationAsync({
      // v4.54: categoryIdentifier aggancia la categoria "pfc-avviso"
      // (i pulsanti "Apri" e "Segna come letto"). Se la categoria non
      // fosse registrata, Android semplicemente non disegna i pulsanti.
      content: {
        title: titolo,
        body: corpo,
        data: dati ?? {},
        categoryIdentifier: 'pfc-avviso',
      },
      // v4.2: SUBITO. v4.118: con il canale ESPLICITO: prima (trigger
      // null) la richiesta immediata finiva nel canale di riserva della
      // libreria e non rispettava il silenziamento del canale giusto.
      // v4.126: canale NUOVO "Avvisi e sveglie del telefono" (CANALE_AVVISI):
      // impostazioni garantite anche sui telefoni dove il canale vecchio e'
      // nato diverso o e' stato silenziato a mano. Il canale esiste per
      // costruzione: preparaNotifiche (righe sopra) lo crea/verifica prima
      // di arrivare qui, e MainActivity.kt lo crea a processo avviato.
      trigger: { channelId: CANALE_AVVISI },
    });
    // v4.132: presentazione riuscita: il pallino non deve potere
    // cancellarla nei secondi che seguono (v. aggiornaBadge in badge.ts).
    segnaPresentazione();
    return true;
  } catch {
    return false;
  }
}

/**
 * v4.126 — PROVA SUONO (il pulsante "🔊 Prova suono" della campanella).
 *
 * Manda SUBITO, sul canale nuovo "Avvisi e sveglie del telefono", un
 * avviso locale identico per costruzione a quello delle sveglie delle
 * scadenze: stesso canale, stesso suono di sistema, stesso popup. Chi lo
 * tocca deve VEDERLO comparire e SENTIRLO suonare NELL'ISTANTE: e' la
 * verifica da 5 secondi che risponde alla domanda "perche' non ha
 * suonato?" senza aspettare la prossima scadenza.
 *
 * Esito:
 * - 'ok'      : l'avviso e' partito (se non si sente: volume notifiche,
 *               canale silenziato in Impostazioni Android, o Non disturbare);
 * - 'no'      : le notifiche locali non sono disponibili (permesso negato
 *               o copia senza i pezzi nativi): niente avviso, niente suono.
 *
 * Non tocca la campanella sul server e non aggiunge righe: e' una prova
 * LOCALE, solo sulla barra di stato di questo telefono.
 */
export async function notificaProvaSuono(): Promise<'ok' | 'no'> {
  try {
    if (!(await preparaNotifiche())) return 'no';
    const Notifications = await caricaModulo();
    if (!Notifications) return 'no';
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Prova suono',
        body: "Devi aver sentito il suono: e' esattamente quello che suonano le sveglie dello studio.",
        data: {},
        categoryIdentifier: 'pfc-avviso',
      },
      trigger: { channelId: CANALE_AVVISI },
    });
    // v4.132: come sopra: la Prova suono è una presentazione appena
    // riuscita, protetta dall'azzera-pallino per i prossimi 20 secondi.
    segnaPresentazione();
    return 'ok';
  } catch {
    return 'no';
  }
}

/**
 * v4.0: chiama la funzione quando il cliente TOCCA un avviso locale
 * dell'app (anche a app chiusa, se l'avviso l'ha aperta). Passa i dati
 * dell'avviso (es. { url: '/?tab=archivio&anno=...' }) cosi' l'app si
 * apre esattamente sul documento o messaggio giusto. Ritorna la
 * funzione per staccare l'ascolto. Se le notifiche non sono attive
 * (pezzi nativi mancanti) non ascolta nulla e non rompe niente.
 */
export function sulToccoNotifica(
  // v4.54: cb riceve anche azione (identificativo del PULSANTE toccato:
  // 'apri', 'segna_lette', o il default del tocco sul corpo) e l'id della
  // notifica (per toglierla dalla barra di stato, es. dopo "Segna come letto").
  cb: (dati: Record<string, unknown>, azione?: string, notifId?: string) => void,
): () => void {
  let stacca: (() => void) | null = null;
  // v4.121: se il cleanup arriva PRIMA che caricaModulo() risolva (in dev
  // capita a ogni rimontaggio rapido: lo smontaggio corre più veloce del
  // import dinamico), "stacca" era ancora null e il listener restava
  // attaccato PER SEMPRE — a ogni remount se ne aggiungeva uno nuovo e un
  // tocco sull'avviso veniva gestito più volte. Ora il segno "già staccato"
  // sopravvive all'attesa: il listener nato tardi viene rimosso subito.
  let giaStaccato = false;
  caricaModulo()
    .then((Notifications) => {
      if (!Notifications) return;
      const sub = Notifications.addNotificationResponseReceivedListener(
        (response) => {
          const dati = response.notification.request.content.data ?? {};
          cb(
            dati as Record<string, unknown>,
            response.actionIdentifier,
            response.notification.request.identifier,
          );
        },
      );
      stacca = () => sub.remove();
      if (giaStaccato) {
        stacca();
        return;
      }
      // Avvio "freddo": se l'app era CHIUSA e il cliente ha aperto
      // toccando l'avviso, lo intercettiamo qui (una sola volta).
      Notifications.getLastNotificationResponseAsync()
        .then((response) => {
          if (!response) return;
          const dati = response.notification.request.content.data ?? {};
          cb(
            dati as Record<string, unknown>,
            response.actionIdentifier,
            response.notification.request.identifier,
          );
        })
        .catch(() => {});
    })
    .catch(() => {});
  return () => {
    giaStaccato = true;
    if (stacca) stacca();
  };
}

/**
 * v4.54: toglie dalla barra di stato la notifica con questo id. Serve al
 * pulsante "Segna come letto": la notifica sparisce subito, come sul web
 * (dove il service worker la chiude dopo l'azione). Silenziosa: se le
 * notifiche non sono attive non fa nulla e non rompe niente.
 */
export async function togliNotifica(id: string): Promise<boolean> {
  try {
    if (!id) return false;
    const Notifications = await caricaModulo();
    if (!Notifications) return false;
    await Notifications.dismissNotificationAsync(id);
    return true;
  } catch {
    return false;
  }
}
