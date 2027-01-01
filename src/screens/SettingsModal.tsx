/**
 * Schermata Impostazioni (bottom sheet modal) — v4.13.
 *
 * Novita' v4.13 (dopo la prova della v4.12):
 * - Card PROFILO: tolto lo @username ("non deve apparire a nessun
 *   cliente"). Restano le iniziali, il nome e la pillola "Cliente
 *   Attivo" / "Amministratore".
 * - Tolta la riga "Versione app" (roba tecnica che confonde).
 * - Card NOTIFICHE: UN solo interruttore che comanda TUTTO.
 *     * ACCESO: il telefono e' agganciato al registro del server (token
 *       FCM) e gli allarmi locali del giorno di scadenza sono schedulati
 *       => arrivano TUTTI gli avvisi come da logica: nuovi documenti e
 *       messaggi in tempo reale, scadenze con l'anticipo scelto nello
 *       studio (pannello admin) e la rete di sicurezza del giorno stesso.
 *     * SPENTO: il telefono viene TOGLTO dal registro del server
 *       (DELETE /api/push/fcm: endpoint gia' esistente, nessuna modifica
 *       al backend) e gli allarmi locali sono cancellati SUBITO => non
 *       arriva piu' niente, nemmeno a app chiusa.
 *   La pillola "Attivo" / "Non attivo" SPECCHIA l'interruttore: prima
 *   guardava una diagnostica interna che si azzera a ogni riavvio (per
 *   questo risultava "Non attivo" anche se tutto funzionava).
 * - Tolto il testo "08:30" dal pannello: l'orario resta dentro l'app
 *   (rete di sicurezza del giorno di scadenza) ma non confonde piu'.
 * - Scorrevolezza: il colpevole vero era il componente Modal (toccalile
 *   attorno alla lista = scroll che incolla su Android): corretto li',
 *   a beneficio di tutti i pannelli. Qui restano le cautele v4.12 (un
 *   solo ScrollView, altezza calcolata, niente zone morte).
 *
 * Tocco di stile come la v4 Android (SettingsBottomSheet): pannello
 * corto, card pulite, zero pulsanti tecnici.
 *
 * Novita' v4.83 (richiesta del titolare: "il cliente deve poter rivedere
 * la intro quando si dimentica di come funziona"): card GUIDA con il
 * pulsante "Rivedi la guida introduttiva". Riapre l'intro della prima
 * volta (OnboardingScreen) SOPRA a tutto, senza smontare l'app: alla
 * fine il cliente riprende esattamente da dove era.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  // v4.121: serve per rileggere lo stato al RIENTRO nel pannello (l'utente
  // concede il permesso dalle impostazioni di sistema e torna: il rientro è
  // un evento 'active') e per aggiornare la diagnostica dopo il toggle.
  AppState,
  DeviceEventEmitter,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Modal } from '@/components/Modal';
import { confirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toaster';
import { haptics } from '@/lib/haptics';
import { puliziaCacheUtente } from '@/lib/download';
import { api } from '@/api/client';
import { APP_VERSION, CODICE_INTERFACCIA, checkForUpdates } from '@/lib/updates';
import { useAppStore } from '@/store/auth';
import {
  annullaDeregistrazionePendente,
  deregistraPushDaServer,
  leggiUltimaPushRicevuta,
  pushState,
  registerPushForCurrentUser,
  resetStatoPushLocale,
} from '@/lib/push';
import {
  aggiornaPromemoriaScadenze,
  cancellaPromemoriaLocali,
  contaScadenzeConPromemoria,
  promemoriaAttivi,
  setPromemoriaAttivi,
} from '@/lib/scadenze-locali';
// v4.129: anche il canale Android degli avvisi entra nel rapporto: stato
// reale, riparazione automatica se spento/muto, e verifica della presenza
// DAVVERO in barra (la creazione riuscita non bastava: vedi notifiche.ts).
import {
  caricaModuloNotifiche,
  garantisciCanaleAvvisi,
  notificaInBarra,
  prendiRiparazioneCanaleDaSegnalare,
} from '@/lib/notifiche';
// v4.130: gli interruttori che solo Android conosce (Non disturbare,
// silenzioso, volume notifiche, batteria, filtri del produttore): il
// rapporto della prova li legge dal modulo nativo e NOMINA il motivo
// invece del generico "chiudi e riapri" (ormai dimostrato inutile).
// v4.131: il modulo apre anche la STRADA per l'interruttore che il caso
// reale del 14/12 ha nominato (batteria con restrizioni che realme
// riattiva a ogni reinstallazione): finestra ufficiale di Android +
// pagina "Avvio automatico" del produttore, con un tocco ciascuna.
import {
  apriAvvioAutomatico,
  descriviStatoSistema,
  leggiStatoSistemaNotifiche,
  notificaPresenteNativa,
  richiediBatteriaLibera,
} from '@/lib/diagnostica-notifiche';
import { spacing, typography, useColors, useTheme, type ThemeColors, type ThemeMode } from '@/theme';

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string; icon: 'phone-portrait-outline' | 'sunny-outline' | 'moon-outline' }> = [
  { value: 'system', label: 'Sistema', icon: 'phone-portrait-outline' },
  { value: 'light', label: 'Chiaro', icon: 'sunny-outline' },
  { value: 'dark', label: 'Scuro', icon: 'moon-outline' },
];

export function SettingsModal() {
  const colors = useColors();
  const styles = makeStyles(colors);
  const { mode: themeMode, setMode: setThemeMode } = useTheme();
  const { height: altezzaSchermo } = useWindowDimensions();

  // v4.2: la lista può arrivare fino al 75% dello schermo, MA mai oltre
  // l'85% del pannello (maniglia 24 + padding fondo 48 = 72 riservati):
  // il min() garantisce che non venga mai tagliata, su qualsiasi telefono.
  const maxLista = Math.min(
    Math.round(altezzaSchermo * 0.75),
    Math.round(altezzaSchermo * 0.85) - 72,
  );

  const visible = useAppStore((s) => s.settingsOpen);
  const setVisible = useAppStore((s) => s.setSettingsOpen);
  const setUser = useAppStore((s) => s.setUser);
  // v4.83: apre il ripasso della intro (lo mostra AppNavigator sopra a tutto)
  const setIntroRipassoOpen = useAppStore((s) => s.setIntroRipassoOpen);

  const user = useAppStore((s) => s.user);

  // v4.13: UNA sola verita' — l'interruttore. La pillola lo specchia.
  // Default ATTIVO (il comportamento di sempre per chi non tocca nulla).
  const [notificheOn, setNotificheOn] = useState(true);

  // v4.118 — STATO REALE (non solo l'interruttore):
  // - permessoSistema: il telefono concede DAVVERO le notifiche? (null =
  //   non noto, es. moduli nativi mancanti su copie vecchie)
  // - diagnostica: token FCM presente, esito dell'ultima registrazione,
  //   quante scadenze hanno promemoria programmati nell'orologio di
  //   Android (v4.123: SCADENZE, non allarmi — una scadenza ha fino a 4
  //   allarmi col suo preallarme, il numero vecchio non tornava).
  // Finora la pillola "Attivo" diceva che tutto andava anche con il
  // permesso negato per sempre, e l'utente non aveva NESSUNA via
  // d'uscita se non capire da solo dove battere.
  const [permessoSistema, setPermessoSistema] = useState<boolean | null>(null);
  const [diagnostica, setDiagnostica] = useState<{
    token: boolean;
    registrato: boolean;
    errore: string;
    promemoria: number | null;
  } | null>(null);
  const [testInCorso, setTestInCorso] = useState(false);
  // v4.128: il rapporto della prova — righe in parole umane, popolate dopo
  // l'attesa dell'arrivo (8 secondi) leggendo la memoria dell'app e le
  // condizioni locali (interruttore, permesso, versione).
  const [esitoTest, setEsitoTest] = useState<Array<{ testo: string; forte?: boolean }> | null>(null);
  const timerProva = useRef<ReturnType<typeof setTimeout> | null>(null);

  // v4.131: i tasti rapidi del rapporto. batteriaProtettaRapporto: il
  // rapporto ha letto batteria CON restrizioni -> il tasto apre la finestra
  // ufficiale di Android (decide il tocco dell'utente, mai l'app).
  // mostraAvvioAutomatico: batteria protetta o telefono di un marchio con
  // filtri propri (realme/OPPO/Xiaomi/Huawei...) -> tasto per la pagina
  // "Avvio automatico". rigaBatteriaRilettura: dopo "Consenti" il rientro
  // in app rilegge il PowerManager e aggiorna il rapporto senza rifare la
  // prova. batteriaInCorso: blocca i doppi tocchi mentre Android apre.
  const [batteriaProtettaRapporto, setBatteriaProtettaRapporto] = useState(false);
  const [mostraAvvioAutomatico, setMostraAvvioAutomatico] = useState(false);
  const [rigaBatteriaRilettura, setRigaBatteriaRilettura] = useState<string | null>(null);
  const [batteriaInCorso, setBatteriaInCorso] = useState(false);
  // v4.141: il soccorso manuale dell'aggiornamento (la tacca di versione
  // diventa tappabile). Durante il controllo la tacca dice "Controllo
  // aggiornamenti…" e il tocco e' disabilitato: un controllo per volta.
  const [verificaAggiornamento, setVerificaAggiornamento] = useState(false);

  // v4.141: IL SOCCORSO MANUALE. Il controllo automatico puo' restare muto
  // (check appeso a rete lenta, API 403 su rete mobile — il caso reale del
  // 31/12/2026: la 1.88.39 era pubblicata e giusta ma il pannello non e'
  // MAI comparso). Un tocco sulla tacca forza il controllo SENZA cache:
  // se esce una versione piu' nuova emette 'pfc-apri-aggiornamento' e
  // App.tsx apre il pannello SUBITO, senza freni; se siamo gia' all'ultima
  // versione lo dice con un avviso leggero; se la rete manca, lo dice
  // senza far credere che sia tutto aggiornato.
  const controllaAggiornamentiAdesso = () => {
    if (verificaAggiornamento) return; // un controllo per volta
    setVerificaAggiornamento(true);
    void (async () => {
      try {
        const esito = await checkForUpdates();
        if (esito.status === 'available') {
          DeviceEventEmitter.emit('pfc-apri-aggiornamento', {
            latest: esito.latest,
          });
          toast.info(
            'Aggiornamento pronto',
            'Chiudi le impostazioni: il pannello ti porta all\'installazione.',
          );
        } else {
          toast.info(
            'Sei già aggiornato',
            `L'app installata è l'ultima pubblicata (v${esito.current}).`,
          );
        }
      } catch {
        toast.error(
          'Controllo non riuscito',
          'Controlla la connessione e ritocca la tacca di versione.',
        );
      } finally {
        setVerificaAggiornamento(false);
      }
    })();
  };

  // v4.128: se il pannello si smonta mentre aspetta l'arrivo, il timer non
  // deve scrivere su un componente morto.
  useEffect(() => {
    return () => {
      if (timerProva.current) clearTimeout(timerProva.current);
    };
  }, []);

  async function leggiStatoNotifiche() {
    promemoriaAttivi().then(setNotificheOn);
    const Notifications = await caricaModuloNotifiche();
    if (!Notifications) {
      setPermessoSistema(null);
      setDiagnostica(null);
      return;
    }
    try {
      const perm = await Notifications.getPermissionsAsync();
      setPermessoSistema(Boolean(perm.granted));
    } catch {
      setPermessoSistema(null);
    }
    // v4.123: il numero ora conta le SCADENZE, non gli allarmi: la sveglia
    // del giorno stesso + i preallarmi (-p1/-p3/-p10) facevano salire il
    // numero fino a 4x e l'utente lo confrontava a occhio con la lista
    // delle scadenze trovandolo sbagliato. Una scadenza = 1.
    const promemoria = await contaScadenzeConPromemoria();
    setDiagnostica({
      token: Boolean(pushState.token),
      registrato: pushState.registered,
      errore: pushState.error,
      promemoria,
    });
  }

  useEffect(() => {
    if (!visible) return;
    // v4.128: il rapporto di una prova precedente non resta appeso: ogni
    // apertura del pannello riparte pulito.
    setEsitoTest(null);
    // v4.131: anche i tasti rapidi e la rilettura batteria ripartono puliti.
    setBatteriaProtettaRapporto(false);
    setMostraAvvioAutomatico(false);
    setRigaBatteriaRilettura(null);
    void leggiStatoNotifiche();
  }, [visible]);

  // v4.121: il pannello NON resta più appeso allo stato di minuti prima.
  // Due casi reali: (1) l'utente tocca "Apri impostazioni", concede il
  // permesso e torna: il rientro è un evento 'active' e qui lo stato si
  // rilegge, così la pillola passa subito a "Permesso concesso" senza
  // chiudere e riaprire il pannello (prima leggiStatoNotifiche girava SOLO
  // all'apertura: il pannello diceva "Permesso negato" anche dopo averlo
  // concesso); (2) la diagnostica si aggiorna da sola anche se lo stato
  // cambia mentre il pannello sta aperto.
  useEffect(() => {
    if (!visible) return;
    const sub = AppState.addEventListener('change', (stato) => {
      if (stato === 'active') void leggiStatoNotifiche();
    });
    return () => sub.remove();
  }, [visible]);

  // v4.131: dopo "Consenti batteria libera" l'utente risponde alla finestra
  // di Android e torna: al rientro (AppState active) la rilettura del
  // PowerManager dice la verità nuova — il rapporto si aggiorna da solo,
  // senza rifare la prova, e se è «Consenti» il tasto sparisce.
  useEffect(() => {
    if (!visible || !batteriaProtettaRapporto) return;
    const sub = AppState.addEventListener('change', (stato) => {
      if (stato !== 'active') return;
      void (async () => {
        const st = await leggiStatoSistemaNotifiche();
        if (!st) return;
        if (st.batteriaProtetta) {
          setRigaBatteriaRilettura(
            'Batteria (rilettura): ancora CON restrizioni — strada manuale: Impostazioni → Applicazioni → Portale → Batteria → «Senza restrizioni».',
          );
        } else {
          setRigaBatteriaRilettura(
            'Batteria (rilettura): SENZA restrizioni — fatto. Rifai la prova: deve arrivare e suonare.',
          );
          setBatteriaProtettaRapporto(false);
        }
      })();
    });
    return () => sub.remove();
  }, [visible, batteriaProtettaRapporto]);

  // v4.118: invia una notifica DI PROVA dal server (endpoint esistente,
  // usato finora solo dalla diagnostica web): la prova vera e propria
  // che il telefono è agganciato e che la push arriva fin qui.
  async function inviaNotificaDiTest() {
    haptics.tap();
    setTestInCorso(true);
    try {
      const res = await api.push.fcmTest();
      if (res.ok) {
        toast.success(
          'Notifica di test inviata',
          'Arriva in pochi secondi: guarda la barra di stato.',
        );
        // v4.128: il verde dice solo che il SERVER ha spedito. Il rapporto
        // qui sotto dice COSA è successo sul telefono: aspetta l'arrivo
        // (8 secondi), poi legge la memoria dell'app e racconta tutto.
        setEsitoTest([
          { testo: 'Attendo l\'arrivo sul telefono (fino a 8 secondi)…', forte: true },
        ]);
        if (timerProva.current) clearTimeout(timerProva.current);
        timerProva.current = setTimeout(() => {
          void costruisciRapportoProva(res.sent ?? 0, res.tokenCount ?? 0);
        }, 8000);
      } else {
        toast.warning(
          'Notifica non inviata',
          res.msg || 'Il telefono non risulta registrato per le notifiche.',
        );
        // v4.128: anche il rifiuto del server merita il rapporto: di' cosa
        // fare invece di lasciare il cliente davanti a un avviso ambiguo.
        setEsitoTest([
          { testo: 'La prova NON è partita: il server non ha nessun telefono per questo account nel registro.', forte: true },
          { testo: res.msg || 'Accendi l\'interruttore "Ricevi gli avvisi dello studio" qui sopra e riapri l\'app: si registra da sola.' },
        ]);
      }
    } catch (err) {
      toast.error(
        'Errore',
        err instanceof Error ? err.message : 'Invio di prova non riuscito',
      );
      setEsitoTest([
        { testo: 'La prova non è partita: errore di rete verso il server.', forte: true },
        { testo: err instanceof Error ? err.message : 'Controlla la connessione e riprova.' },
      ]);
    } finally {
      setTestInCorso(false);
    }
  }

  // v4.128: il rapporto della prova. Legge la memoria dell'ultima push
  // ricevuta (push.ts) e le condizioni locali, e le racconta in righe
  // corte: prima la CONCLUSIONE, poi i fatti. Nessun gergo, nessun token.
  async function costruisciRapportoProva(sent: number, tokenCount: number) {
    const attivi = await promemoriaAttivi();
    let permesso: boolean | null = null;
    const Notifications = await caricaModuloNotifiche();
    if (Notifications) {
      try {
        permesso = Boolean((await Notifications.getPermissionsAsync()).granted);
      } catch {
        permesso = null;
      }
    }
    const ultima = leggiUltimaPushRicevuta();
    // v4.130: gli interruttori che solo Android conosce, letti dal nativo
    // UNA volta per rapporto (null su vecchie copie/iOS: gate silenzioso).
    const statoSistema = await leggiStatoSistemaNotifiche();
    // v4.131: i tasti rapidi ripartono puliti a ogni prova e appaiono SOLO
    // se il rapporto nomina l'interruttore loro (batteria protetta; marchi
    // con filtri propri: realme/OPPO/OnePlus/Xiaomi/Redmi/POCO/Huawei/
    // Honor/vivo/iQOO — il rapporto v4.130 li nomina nella frase-FACTS).
    setBatteriaProtettaRapporto(Boolean(statoSistema?.batteriaProtetta));
    setMostraAvvioAutomatico(
      Boolean(
        statoSistema &&
          (statoSistema.batteriaProtetta ||
            /realme|oppo|oneplus|xiaomi|redmi|poco|huawei|honor|vivo|iqoo/i.test(
              statoSistema.fabbrica || '',
            )),
      ),
    );
    setRigaBatteriaRilettura(null);
    const righe: Array<{ testo: string; forte?: boolean }> = [];
    if (!ultima) {
      righe.push({
        testo: 'Il telefono NON ha ricevuto la push entro 8 secondi.',
        forte: true,
      });
    } else if (ultima.mostrata) {
      righe.push({
        testo: `La push è ARRIVATA e l'app l'ha mostrata alle ${oraCorta(ultima.quando)}.`,
        forte: true,
      });
    } else {
      righe.push({
        testo: `La push è ARRIVATA ma l'app l'ha NASCOSTA (${ultima.motivoSilenzio ?? 'motivo non noto'}).`,
        forte: true,
      });
    }
    // v4.129: il canale degli avvisi NON si dà più per scontato. Prima di
    // giudicare "mostrata" l'app verifica lo stato REALE del canale Android
    // e lo risistema se è spento o muto (cancellato e ricreato: Android
    // accetta le impostazioni nuove), poi controlla se la notifica è
    // DAVVERO nella barra: un canale spento fa sparire l'avviso senza
    // lasciare traccia, e il permesso d'app non dice niente sul canale.
    if (ultima) {
      const canale = await garantisciCanaleAvvisi();
      if (canale.sistemato || prendiRiparazioneCanaleDaSegnalare()) {
        righe.push({
          testo:
            'Il canale degli avvisi del telefono era SPENTO o muto: l\'app l\'ha risistemato da sola. Gli avvisi di prima spariscono per questo motivo. Rifai la prova: deve comparire e suonare.',
          forte: true,
        });
      } else if (
        canale.disponibile &&
        canale.esiste &&
        canale.importanzaAlta &&
        canale.conSuono
      ) {
        righe.push({
          testo:
            'Canale degli avvisi ("Avvisi e sveglie del telefono"): attivo, importanza alta, suono presente.',
        });
      } else if (!canale.disponibile) {
        righe.push({
          testo:
            'Canale degli avvisi: non verificabile su questa copia dell\'app.',
        });
      } else {
        righe.push({
          testo:
            'Canale degli avvisi ancora SPENTO o muto: apri le impostazioni del telefono → Applicazioni → Portale → Notifiche e riattiva il canale "Avvisi e sveglie del telefono".',
          forte: true,
        });
      }
      const inBarra = await notificaInBarra(ultima.titolo);
      if (inBarra === true) {
        righe.push({
          testo: `La notifica è DAVVERO nella barra del telefono ("${ultima.titolo}"): se non l'hai vista, tira giù la barra dall'alto per rivederla. Se non ha suonato, resta solo il volume Notifiche a zero o Non disturbare attivo.`,
        });
      } else if (inBarra === false) {
        // v4.130: BASTA col "chiudi e riapri" (il cliente l'ha fatto e la
        // notifica non è ancora comparsa): adesso il nativo dice QUALE
        // interruttore è ancora chiuso, in ordine di probabilità. La prima
        // domanda è: Android ha le notifiche attive? (v4.129 l'ha già
        // dimostrato NO con il canale sano: resta il resto).
        if (statoSistema) {
          const nativa = await notificaPresenteNativa(ultima.titolo);
          if (nativa === true) {
            righe.push({
              testo:
                'L\'ultima lettura diretta di Android trova la notifica: tira giù la barra dall\'alto e cerca l\'avviso di Portale (se c\'è, il ritardo era della lettura, non del telefono).',
            });
          } else if (statoSistema.dndAttivo) {
            righe.push({
              testo:
                `Non disturbare è ACCESO (${nomeFiltroDnd(statoSistema.filtroDnd)}): Android sta zittendo TUTTI gli avvisi del telefono, ecco perché non arriva nulla e non suona nulla. Tira giù la tendina dall\'alto e tocca «Non disturbare» per spegnerlo; se si riaccende da solo, controlla Impostazioni → Suoni e vibrazione → Non disturbare → Programmi. Poi rifai la prova.`,
              forte: true,
            });
          } else if (statoSistema.notificheInPausa) {
            righe.push({
              testo:
                'Android tiene le notifiche IN PAUSA in questo momento (un orario di silenzio o un\'impostazione di sistema): gli avvisi vengono tenuti nascosti. Controlla «Non disturbare» e i suoi programmi, poi rifai la prova.',
              forte: true,
            });
          } else if (statoSistema.batteriaProtetta) {
            righe.push({
              testo:
                'Il telefono limita il lavoro di Portale per risparmiare batteria: su alcuni telefoni questo blocca anche gli avvisi. Apri Impostazioni Android → Applicazioni → Portale → Batteria → «Senza restrizioni», poi rifai la prova.',
              forte: true,
            });
          } else {
            righe.push({
              testo:
                `Android non dà alcun motivo: Non disturbare spento, volume notifiche presente, batteria libera. Il blocco è tra i filtri del produttore del telefono (i telefoni ${statoSistema.fabbrica || 'di alcuni marchi'} aggiungono filtri propri): apri Impostazioni Android → Applicazioni → Portale → Batteria → «Senza restrizioni» e, se c\'è, «Avvio automatico» / «Consenti avvisi sempre attivi». Poi rifai la prova.`,
              forte: true,
            });
          }
          if (!statoSistema.dndAttivo && (statoSistema.ringer === 0 || statoSistema.ringer === 1 || statoSistema.volumeNotifiche === 0)) {
            righe.push({
              testo:
                'Per il SUONO, separato dalla comparsa: ' +
                (statoSistema.ringer === 0
                  ? 'il telefono è in SILENZIOSO'
                  : statoSistema.ringer === 1
                    ? 'il telefono è in VIBRAZIONE'
                    : 'il volume delle Notifiche è a zero') +
                '. Con questi interruttori l\'avviso può comparire ma senza suono.',
            });
          }
        } else {
          righe.push({
            testo:
              'Il telefono NON tiene l\'avviso nella barra: bloccato a monte (canale o impostazioni di sistema). Chiudi l\'app del tutto, riaprila e rifai la prova.',
            forte: true,
          });
        }
      }
    }
    if (statoSistema) {
      righe.push({ testo: descriviStatoSistema(statoSistema) });
    }
    righe.push({ testo: `Versione dell'app: ${APP_VERSION}` });
    righe.push({
      testo: attivi
        ? 'Interruttore "Ricevi gli avvisi dello studio": ATTIVO'
        : 'Interruttore "Ricevi gli avvisi dello studio": SPENTO — l\'app nasconde gli arrivi di proposito: accendilo qui sopra',
    });
    righe.push({
      testo:
        permesso === null
          ? 'Permesso di notifica di Android: sconosciuto'
          : permesso
            ? 'Permesso di notifica di Android: concesso'
            : 'Permesso di notifica di Android: NEGATO — tocca "Apri impostazioni" qui sopra',
    });
    righe.push({
      testo: `Registro del server: ${tokenCount} telefono/i registrato/i, push spedita da Firebase: ${sent > 0 ? 'sì' : 'no'}`,
    });
    if (!ultima) {
      righe.push({
        testo: sent > 0
          ? 'Il server ha spedito ma qui non è arrivata nulla: o il telefono ha ancora una vecchia versione dell\'app (aggiorna dal pannello che compare aprendo l\'app), o il telefono blocca gli arrivi (risparmio energetico/connessione), o il registro del server punta a un telefono vecchio (chiudi l\'app del tutto e riaprila: si ripresenta da sola).'
          : 'La push non è nemmeno partita dal server: controlla l\'interruttore qui sopra e la registrazione ("Telefono registrato: sì").',
      });
    }
    setEsitoTest(righe);
  }

  function oraCorta(quando: number): string {
    try {
      return new Date(quando).toLocaleTimeString('it-IT', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  // v4.130: il nome in parole del filtro "Non disturbare" (valori nativi:
  // 0 tutto libero, 1 solo priorita', 2 silenzio totale, 3 solo sveglie,
  // 4 ignoto — vedi DiagnosticaNotificheModule.kt).
  function nomeFiltroDnd(filtro: number): string {
    switch (filtro) {
      case 1:
        return 'solo priorità';
      case 2:
        return 'silenzio totale';
      case 3:
        return 'solo sveglie';
      default:
        return 'modalità ignota';
    }
  }

  // v4.131: UN TOCCO per l'interruttore che il rapporto ha nominato. La
  // finestra la mostra ANDROID (ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
  // i bottoni "Consenti" / "Non consentire"): l'app non cambia niente da
  // sola, decide il tocco dell'utente. Su una skin senza la finestra il
  // nativo apre i dettagli dell'app; se l'app era GIA' libera il rapporto
  // si aggiorna e il tasto sparisce.
  async function handleConsentiBatteria() {
    haptics.tap();
    setBatteriaInCorso(true);
    try {
      const esito = await richiediBatteriaLibera();
      if (esito === 'libera') {
        setBatteriaProtettaRapporto(false);
        setRigaBatteriaRilettura(
          'Batteria (rilettura): SENZA restrizioni — fatto. Rifai la prova: deve arrivare e suonare.',
        );
        toast.success('Batteria già libera', 'Il telefono non limita Portale: rifai la prova.');
      } else if (esito === 'richiesta') {
        setRigaBatteriaRilettura(
          'Batteria (rilettura al rientro): tocca «Consenti» nella finestra di Android…',
        );
        toast.info(
          'Finestra di Android aperta',
          'Tocca «Consenti»: Portale esce dal risparmio energetico.',
        );
      } else if (esito === 'dettagli') {
        setRigaBatteriaRilettura(
          'Batteria (rilettura al rientro): apri Batteria → «Senza restrizioni»…',
        );
        toast.info('Impostazioni aperte', 'Batteria → «Senza restrizioni», poi torna qui.');
      } else {
        toast.warning(
          'Non aperto',
          'Strada manuale: Impostazioni → Applicazioni → Portale → Batteria → «Senza restrizioni».',
        );
      }
    } finally {
      setBatteriaInCorso(false);
    }
  }

  // v4.131: la pagina "Avvio automatico" del produttore (realme UI/ColorOS,
  // OPPO, MIUI, EMUI): l'interruttore che NESSUNA API legge — sul caso
  // realme Batteria "Senza restrizioni" non basta se l'Avvio automatico
  // resta chiuso. Se la skin ha spostato la pagina, il fallback apre i
  // dettagli dell'app (voce Batteria/Avvio automatico dentro).
  async function handleApriAvvioAutomatico() {
    haptics.tap();
    const esito = await apriAvvioAutomatico();
    if (esito === 'dettagli') {
      toast.info('Dettagli app aperti', 'Cerca «Batteria» e «Avvio automatico» nella pagina di Portale.');
    } else if (esito === 'impossibile' || esito === null) {
      toast.warning(
        'Non aperto',
        'Strada manuale: Impostazioni del telefono → cerca «Avvio automatico».',
      );
    }
  }

  function handleThemeSelect(m: ThemeMode) {
    haptics.tap();
    setThemeMode(m);
  }

  // v4.13: l'interruttore comanda TUTTE le notifiche, con effetto SUBITO.
  async function handleNotificheToggle(valore: boolean) {
    haptics.tap();
    setNotificheOn(valore);
    await setPromemoriaAttivi(valore);

    // Allarmi locali del giorno di scadenza: creati o cancellati SUBITO
    // (la libreria legge l'interruttore appena salvato).
    await aggiornaPromemoriaScadenze();

    if (valore) {
      // v4.112: riaccendere cancella l'eventuale promemoria di
      // deregistrazione pendente (il telefono deve STARE nel registro).
      await annullaDeregistrazionePendente();
      // Riaggancia il telefono al registro del server (token FCM): da
      // questo momento arrivano TUTTI gli avvisi come da logica.
      // v4.112: ORA SI SA se e' riuscita (registerPush ritorna l'esito):
      // prima il toast diceva "Notifiche attive" anche con permesso negato
      // o rete giu'. Gli allarmi locali della scadenza sono comunque a
      // posto (aggiornaPromemoriaScadenze qui sopra); la riparazione
      // silenziosa riprovera' da sola al prossimo avvio/foreground.
      const registrato = await registerPushForCurrentUser();
      if (registrato) {
        toast.success(
          'Notifiche attive',
          'Arriveranno documenti, messaggi e scadenze dello studio.',
        );
      } else {
        toast.warning(
          'Notifiche non ancora attive',
          `${pushState.error || 'Registrazione allo studio non riuscita'}. Riproveremo da soli al prossimo avvio.`,
        );
      }
    } else {
      // Toglie il telefono dal registro del server (endpoint esistente,
      // nessuna modifica al backend): da adesso non arriva piu' niente,
      // nemmeno a app chiusa. Gli allarmi locali sono gia' stati tolti.
      // v4.112: deregistraPushDaServer usa anche il TOKEN DI RISERVA
      // (chiesto a Firebase se la memoria lo ha perso al riavvio) e se la
      // chiamata fallisce (offline) lascia un PROMEMORIA PERSISTENTE su
      // disco: l'uscita dal registro si completera' da sola al ritorno
      // della rete (prima il telefono RESTAVA nel registro: le push
      // continuavano ad arrivare a interruttore spento).
      const uscito = await deregistraPushDaServer();
      toast.info(
        'Notifiche spente',
        uscito
          ? 'Non arriveranno più avvisi su questo telefono.'
          : 'Spente su questo telefono: l\'uscita dal registro dello studio si completerà appena torna la rete.',
      );
    }

    // v4.121: la diagnostica si RILEGGE dopo il toggle: prima restava il
    // vecchio esito ("Telefono registrato: no" anche dopo una riuscita,
    // pillola del permesso ferma al vecchio stato) e il pannello sembrava
    // dire che nulla funzionava anche quando invece era andato tutto a
    // posto. Il rientro 'active' (effetto qui sotto) non basta: il pannello
    // resta 'active' durante il toggle.
    void leggiStatoNotifiche();
  }

  // v4.83: riapre la guida introduttiva (la intro della prima volta),
  // chiudendo prima il pannello. Al termine il cliente riprende da dove
  // era: nessun login, nessun dato toccato.
  function apriGuidaIntro() {
    haptics.tap();
    setVisible(false);
    setIntroRipassoOpen(true);
  }

  async function handleLogout() {
    // v4.4: al logout NON si cancella piu' il token FCM dal server (la
    // vecchia unregisterPush e' stata tolta): il telefono resta agganciato
    // all'account e le notifiche continuano ad arrivare anche con la
    // sessione chiusa, come su WhatsApp. Il backend riassocia da solo il
    // token se sul telefono entra un altro cliente; se l'app viene
    // disinstallata, il server ripulisce il token da solo.
    resetStatoPushLocale();
    try {
      await api.auth.logout();
    } catch {
      // ignore
    }
    setVisible(false);
    setUser(null);
    // v4.116: la cache dei documenti NON resta piu' sul telefono dopo
    // l'uscita (telefono condiviso): PDF in cache e copie pronte per la
    // condivisione vengono cancellati qui, senza bloccare l'uscita
    // (la funzione e' tutta best-effort).
    void puliziaCacheUtente();
    // v4.118: gli ALLARMI LOCALI di scadenza fanno la stessa fine
    // (appartengono all'account uscito; LoginScreen li cancella comunque
    // al rientro, qui è la via diretta). I segnali anti-doppione si
    // puliscono da soli alla prima sync dell'account nuovo.
    void cancellaPromemoriaLocali();
  }

  // v4.12: conferma prima di uscire (come l'AlertDialog della app v4)
  function chiediConfermaLogout() {
    haptics.tap();
    confirmDialog({
      title: 'Conferma disconnessione',
      message: 'Sei sicuro di voler uscire dal Portale Studio?',
      confirmText: 'Esci',
      cancelText: 'Annulla',
      destructive: true,
      onConfirm: handleLogout,
    });
  }

  const nomeBello = (user?.name?.trim() || user?.username || 'Cliente PFC').trim();
  const iniziali = (user?.name?.trim() || user?.username || 'PF')
    .replace(/^pf/i, '')
    .trim()
    .slice(0, 2)
    .toUpperCase() || 'PF';

  // v4.118: la pillola ora dice la verità: "Permesso negato" quando il
  // telefono blocca le notifiche anche a interruttore acceso (null =
  // stato non conoscibile: restiamo sul vecchio comportamento).
  const pillolaNegato = notificheOn && permessoSistema === false;
  const pillolaOk = notificheOn && permessoSistema !== false;

  return (
    <Modal visible={visible} onClose={() => setVisible(false)} style={{ paddingBottom: 0 }}>
      {/* Un solo ScrollView, altezza calcolata (v4.2), niente zone morte
       * (v4.12). v4.13: lo scroll scorre davvero, perche' il componente
       * Modal non avvolge piu' la lista in un toccabile. */}
      <ScrollView
        style={{ maxHeight: maxLista }}
        contentContainerStyle={styles.content}
        nestedScrollEnabled
        showsVerticalScrollIndicator
        overScrollMode="never"
      >
        <Text style={styles.title}>Impostazioni</Text>

        {/* --- Card PROFILO (v4.13: via lo @username) --- */}
        <View style={styles.card}>
          <View style={styles.profileRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{iniziali}</Text>
            </View>
            <View style={styles.profileText}>
              <Text style={styles.profileName} numberOfLines={1}>
                {nomeBello}
              </Text>
              <View
                style={[
                  styles.ruoloPill,
                  user?.role === 'admin' ? styles.ruoloPillAdmin : styles.ruoloPillCliente,
                ]}
              >
                <Text
                  style={[
                    styles.ruoloText,
                    user?.role === 'admin' ? styles.ruoloTextAdmin : styles.ruoloTextCliente,
                  ]}
                >
                  {user?.role === 'admin' ? 'Amministratore' : 'Cliente Attivo'}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* --- Card NOTIFICHE: l'interruttore comanda TUTTO (v4.13) --- */}
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionLabel}>NOTIFICHE</Text>
            <View
              style={[
                styles.statusPill,
                pillolaOk
                  ? styles.statusPillOk
                  : pillolaNegato
                    ? styles.statusPillDanger
                    : styles.statusPillWarn,
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  pillolaOk
                    ? styles.statusDotOk
                    : pillolaNegato
                      ? styles.statusDotDanger
                      : styles.statusDotWarn,
                ]}
              />
              <Text
                style={[
                  styles.statusPillText,
                  pillolaOk
                    ? styles.statusPillTextOk
                    : pillolaNegato
                      ? styles.statusPillTextDanger
                      : styles.statusPillTextWarn,
                ]}
              >
                {pillolaNegato ? 'Permesso negato' : notificheOn ? 'Attivo' : 'Non attivo'}
              </Text>
            </View>
          </View>

          <Text style={styles.helpText}>
            {!notificheOn
              ? 'Nessun avviso arriverà su questo telefono finché non riaccendi l\'interruttore.'
              : pillolaNegato
                ? 'Il telefono NEGA il permesso di mostrare notifiche: finché non riattivato non ne arriva nessuna, anche con l\'interruttore acceso.'
                : 'Il telefono è agganciato all\'account: gli avvisi arrivano anche a app chiusa.'}
          </Text>

          {/* v4.118: quando il permesso è NEGATO, la via d'uscita diretta:
              un tocco apre le impostazioni notifiche dell'app nel sistema. */}
          {pillolaNegato && (
            <Pressable
              onPress={() => {
                haptics.tap();
                Linking.openSettings().catch(() => {
                  toast.error('Errore', 'Impossibile aprire le impostazioni del telefono');
                });
              }}
              style={styles.apriImpostazioni}
              accessibilityRole="button"
              accessibilityLabel="Apri le impostazioni del telefono"
            >
              <Ionicons name="settings-outline" size={18} color={colors.danger} />
              <View style={styles.switchText}>
                <Text style={[styles.switchTitle, { color: colors.danger }]}>
                  Apri impostazioni
                </Text>
                <Text style={styles.switchSub}>
                  Notifiche → attiva "Tutte le notifiche"
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </Pressable>
          )}

          <View style={styles.divider} />
          <View style={styles.switchRow}>
            <View style={styles.switchIconBox}>
              <Ionicons name="notifications-outline" size={18} color={colors.primaryText} />
            </View>
            <View style={styles.switchText}>
              <Text style={styles.switchTitle}>Ricevi gli avvisi dello studio</Text>
              <Text style={styles.switchSub}>Documenti, messaggi e scadenze</Text>
            </View>
            <Switch
              value={notificheOn}
              onValueChange={handleNotificheToggle}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor="#FFFFFF"
              ios_backgroundColor={colors.border}
              accessibilityLabel="Notifiche attive o spente"
            />
          </View>

          {/* v4.118: blocco diagnostica discreto: dice la VERITÀ su token,
              ultima registrazione e promemoria programmati (prima era
              tutto invisibile: "attivo" anche quando non lo era). */}
          {diagnostica && (
            <View style={styles.diagBox}>
              <Text style={styles.diagRiga}>
                Telefono registrato: {diagnostica.registrato ? 'sì' : 'no'}
                {!diagnostica.registrato && diagnostica.errore
                  ? ` (${diagnostica.errore})`
                  : ''}
              </Text>
              <Text style={styles.diagRiga}>
                Token di notifica: {diagnostica.token ? 'presente' : 'assente'}
              </Text>
              <Text style={styles.diagRiga}>
                Scadenze con promemoria programmati:{' '}
                {diagnostica.promemoria === null ? 'sconosciuto' : diagnostica.promemoria}
              </Text>
              <Pressable
                onPress={inviaNotificaDiTest}
                disabled={testInCorso}
                style={({ pressed }) => [
                  styles.testBtn,
                  pressed && styles.testBtnPressed,
                  testInCorso && { opacity: 0.6 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Invia una notifica di prova"
              >
                <Ionicons name="paper-plane-outline" size={16} color={colors.primaryText} />
                <Text style={styles.testBtnText}>
                  {testInCorso ? 'Invio…' : 'Invia notifica di prova'}
                </Text>
              </Pressable>
              {/* v4.127: le DUE prove non sono lo stesso pulsante (il
                  titolare del 13/12: "la stessa cosa sta in impostazioni").
                  Questa e' la prova del GIRO COMPLETO: server → Firebase →
                  telefono. La "Prova suono" della campanella controlla solo
                  il telefono. Scritto qui in pagina per non confonderle più. */}
              <Text style={styles.diagRiga}>
                Qui si prova tutto il giro: dal server fino a questo telefono.
              </Text>
              <Text style={styles.diagRiga}>
                La "Prova suono" nella campanella controlla solo il telefono.
              </Text>
              {/* v4.128: il rapporto della prova — cosa è successo davvero,
                  raccontato dall'app: arrivata, nascosta, o mai arrivata. */}
              {esitoTest && esitoTest.length > 0 && (
                <View style={styles.esitoBox}>
                  {esitoTest.map((r, i) => (
                    <Text key={i} style={r.forte ? styles.esitoForte : styles.diagRiga}>
                      {r.testo}
                    </Text>
                  ))}
                </View>
              )}
              {/* v4.131: l'interruttore che il rapporto nomina ha il SUO tasto:
                  "Consenti batteria libera" apre la finestra ufficiale di
                  Android (decide il tocco dell'utente, mai l'app); "Avvio
                  automatico" apre la pagina del produttore (realme/OPPO e
                  compagnia) con fallback ai dettagli dell'app. La rilettura
                  al rientro aggiorna il rapporto senza rifare la prova. */}
              {batteriaProtettaRapporto && (
                <Pressable
                  onPress={handleConsentiBatteria}
                  disabled={batteriaInCorso}
                  style={({ pressed }) => [
                    styles.tastoRapido,
                    pressed && styles.testBtnPressed,
                    batteriaInCorso && { opacity: 0.6 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Consenti batteria libera"
                >
                  <Ionicons name="battery-half-outline" size={18} color={colors.warning} />
                  <View style={styles.switchText}>
                    <Text style={[styles.switchTitle, { color: colors.warning }]}>
                      {batteriaInCorso ? 'Apro Android…' : 'Consenti batteria libera — un tocco'}
                    </Text>
                    <Text style={styles.switchSub}>
                      Finestra di Android: tocca «Consenti»
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                </Pressable>
              )}
              {mostraAvvioAutomatico && (
                <Pressable
                  onPress={handleApriAvvioAutomatico}
                  style={({ pressed }) => [
                    styles.tastoRapido,
                    pressed && styles.testBtnPressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Apri la pagina Avvio automatico del telefono"
                >
                  <Ionicons name="rocket-outline" size={18} color={colors.primaryText} />
                  <View style={styles.switchText}>
                    <Text style={[styles.switchTitle, { color: colors.primaryText }]}>
                      Apri «Avvio automatico»
                    </Text>
                    <Text style={styles.switchSub}>
                      Il filtro del produttore che il codice non vede
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                </Pressable>
              )}
              {rigaBatteriaRilettura && (
                <Text style={styles.rigaRilettura}>{rigaBatteriaRilettura}</Text>
              )}
            </View>
          )}

        </View>

        {/* --- Card ASPETTO (v4.13: tolta la riga versione) --- */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>ASPETTO</Text>
          <View style={styles.themeRow}>
            {THEME_OPTIONS.map((o) => {
              const active = themeMode === o.value;
              return (
                <Pressable
                  key={o.value}
                  onPress={() => handleThemeSelect(o.value)}
                  style={[styles.themeBtn, active && styles.themeBtnActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Tema ${o.label}`}
                >
                  <Ionicons
                    name={o.icon}
                    size={18}
                    color={active ? colors.accentDark : colors.textSecondary}
                  />
                  <Text style={[styles.themeLabel, active && styles.themeLabelActive]}>
                    {o.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.helpText}>
            Con "Sistema" l'app segue automaticamente il tema del telefono.
          </Text>
        </View>

        {/* --- Card GUIDA (v4.83: rivedere l'introduzione) --- */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>GUIDA</Text>
          <Pressable
            onPress={apriGuidaIntro}
            style={({ pressed }) => [styles.guidaRow, pressed && styles.guidaRowPressed]}
            accessibilityRole="button"
            accessibilityLabel="Rivedi la guida introduttiva"
          >
            <View style={styles.switchIconBox}>
              <Ionicons name="school-outline" size={18} color={colors.primaryText} />
            </View>
            <View style={styles.switchText}>
              <Text style={styles.switchTitle}>Rivedi la guida introduttiva</Text>
              <Text style={styles.switchSub}>Come funziona l'app, in tre schermate</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
          </Pressable>
          <Text style={styles.helpText}>
            E' la stessa guida che hai visto alla prima apertura dell'app.
          </Text>
        </View>

        {/* --- Esci dall'account (con conferma) --- */}
        <Pressable
          onPress={chiediConfermaLogout}
          style={({ pressed }) => [styles.logoutBtn, pressed && styles.logoutBtnPressed]}
          accessibilityLabel="Esci dall'account"
        >
          <Ionicons name="log-out-outline" size={18} color={colors.danger} />
          <Text style={styles.logoutText}>Esci dall'account</Text>
        </Pressable>

        {/* v4.89: tacca di versione spostata qui da MessaggiScreen
         * (richiesta del titolare): sotto "Esci dall'account" si vede a
         * colpo d'occhio quale build gira davvero, senza appesantire la
         * lista dei messaggi. Il numero arriva da updates.ts (fonte unica). */}
        {/* v4.141: LA TACCA DIVENTA IL BOTTONE DI SOCCORSO. Il controllo
         * automatico dell'aggiornamento puo' restare muto (check appeso a
         * rete lenta, API 403 su rete mobile: il caso reale del 31/12/2026
         * con la 1.88.39 pubblicata e giusta ma il pannello mai comparso).
         * Un tocco qui forza il controllo a mano: se c'e' una versione
         * piu' nuova il pannello apre SUBITO (evento 'pfc-apri-aggiorna-
         * mento' che App.tsx riceve senza freni); se tutto e' aggiornato
         * lo dice qui, con un avviso leggero. */}
        <Pressable
          onPress={controllaAggiornamentiAdesso}
          disabled={verificaAggiornamento}
          accessibilityLabel="Controlla aggiornamenti"
        >
          <Text style={styles.versioneTag}>
            {verificaAggiornamento
              ? 'Controllo aggiornamenti…'
              : `v${APP_VERSION} · js${CODICE_INTERFACCIA}`}
          </Text>
          {!verificaAggiornamento && (
            <Text style={styles.versioneHint}>
              Tocca per cercare aggiornamenti
            </Text>
          )}
        </Pressable>
      </ScrollView>
    </Modal>
  );
}

const makeStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    content: { padding: spacing.xl, paddingTop: spacing.md, gap: spacing.lg, paddingBottom: spacing.xxxl },
    title: { ...typography.h4, color: colors.textPrimary, fontWeight: '700' },

    // v4.89: tacca di versione sotto "Esci dall'account" (stesso stile di
    // quella che era in MessaggiScreen): piccola, discreta, veritiera.
    versioneTag: { textAlign: 'center', fontSize: 11, color: colors.textTertiary, paddingBottom: spacing.xs, letterSpacing: 0.3 },
    // v4.141: la riga-hint sotto la tacca (ora tappabile): discreta,
    // stesso colore tenue della tacca, un tono piu' piccolo.
    versioneHint: { textAlign: 'center', fontSize: 9, color: colors.textTertiary, opacity: 0.7, paddingBottom: spacing.xs },

    // v4.12 — card in stile v4: fondo soft, raggio 18, bordo sottile
    card: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    sectionLabel: { ...typography.labelSmall, color: colors.textTertiary, fontWeight: '700' },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },

    // Profilo
    profileRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    avatar: {
      width: 54,
      height: 54,
      borderRadius: 27,
      backgroundColor: colors.primary,
      borderWidth: 2,
      borderColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { color: '#FFFFFF', fontSize: 18, fontWeight: '900', letterSpacing: 0.5 },
    profileText: { flex: 1, gap: 2 },
    profileName: { ...typography.body, color: colors.textPrimary, fontWeight: '700', fontSize: 15 },
    ruoloPill: {
      alignSelf: 'flex-start',
      marginTop: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
    },
    ruoloPillCliente: { backgroundColor: colors.infoSoft },
    ruoloPillAdmin: { backgroundColor: colors.warningSoft },
    ruoloText: { fontSize: 10, fontWeight: '700' },
    ruoloTextCliente: { color: colors.primaryText },
    ruoloTextAdmin: { color: colors.warning },

    // Stato notifiche
    statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: 999 },
    statusPillOk: { backgroundColor: colors.successSoft },
    statusPillWarn: { backgroundColor: colors.warningSoft },
    statusPillDanger: { backgroundColor: colors.dangerSoft },
    statusDot: { width: 6, height: 6, borderRadius: 3 },
    statusDotOk: { backgroundColor: colors.success },
    statusDotWarn: { backgroundColor: colors.warning },
    statusDotDanger: { backgroundColor: colors.danger },
    statusPillText: { ...typography.labelSmall, fontSize: 10.5, fontWeight: '800' },
    statusPillTextOk: { color: colors.success },
    statusPillTextWarn: { color: colors.warning },
    statusPillTextDanger: { color: colors.danger },

    // v4.118 — riga "Apri impostazioni" quando il permesso è negato
    apriImpostazioni: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 54,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.danger,
      paddingHorizontal: spacing.md,
    },
    // v4.131 — tasti rapidi del rapporto (batteria / avvio automatico):
    // stessa forma della riga permesso negato, in tinta ammonimento (non
    // pericolo: non c'è niente di rotto, c'è un interruttore da girare).
    tastoRapido: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 54,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.warning,
      paddingHorizontal: spacing.md,
      marginTop: 8,
    },
    // v4.131 — la riga della rilettura batteria dopo "Consenti" (stessa
    // voce del rapporto, staccata dai tasti).
    rigaRilettura: { ...typography.caption, color: colors.textSecondary, marginTop: 6 },
    // v4.118 — blocco diagnostica + notifica di prova
    diagBox: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: spacing.md,
      gap: 4,
    },
    diagRiga: { ...typography.caption, color: colors.textSecondary },
    // v4.128 — il rapporto della prova: separato dalle spiegazioni, con la
    // conclusione in risalto e i fatti sotto in tinta attenuata.
    esitoBox: {
      marginTop: 6,
      paddingTop: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      gap: 4,
    },
    esitoForte: { ...typography.caption, color: colors.textPrimary, fontWeight: '700' },
    testBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 42,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      marginTop: 6,
    },
    testBtnPressed: { opacity: 0.8, transform: [{ scale: 0.99 }] },
    testBtnText: { ...typography.caption, color: colors.primaryText, fontWeight: '800' },

    // Interruttore / righe
    divider: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: spacing.xs },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    switchIconBox: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
    switchText: { flex: 1, gap: 1 },
    switchTitle: { ...typography.body, color: colors.textPrimary, fontWeight: '600', fontSize: 14 },
    switchSub: { ...typography.caption, color: colors.textTertiary },

    // Tema
    themeRow: { flexDirection: 'row', gap: spacing.sm },
    themeBtn: {
      flex: 1,
      height: 56,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
    },
    themeBtnActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    themeLabel: { ...typography.caption, color: colors.textSecondary, fontWeight: '600' },
    themeLabelActive: { color: colors.accentDark },

    helpText: { ...typography.caption, color: colors.textTertiary, lineHeight: 16 },

    // v4.83 — Guida (riga tappabile per rivedere la intro)
    guidaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 56,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.md,
    },
    guidaRowPressed: { opacity: 0.8, transform: [{ scale: 0.99 }] },

    // Esci
    logoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 54,
      borderRadius: 999,
      borderWidth: 1.5,
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
    },
    logoutBtnPressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
    logoutText: { ...typography.body, color: colors.danger, fontWeight: '800' },
  });
