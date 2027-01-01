/**
 * Root App component.
 *
 * 1. Bootstrap: check sessione persistente (cookie salvato in AsyncStorage)
 * 2. Setup push listeners → imposta pendingDeepLink nel store
 * 3. Polling notifiche + messaggi non letti ogni 30s
 * 4. Render NavigationContainer + Toaster globale
 * 5. v4.3: promemoria scadenze LOCALI (arrivano anche a app chiusa)
 * 6. v4.5: i badge si aggiornano SUBITO quando arriva una push (a app
 *    aperta) e quando si torna sull'app, senza aspettare il polling
 */
import React, { useEffect, useRef, useState } from 'react';
import { AppState, DeviceEventEmitter } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { api, ApiError } from '@/api/client';
import { useAppStore } from '@/store/auth';
import { riRegistraPushSilenziosa, setupPushListeners } from '@/lib/push';
// v4.121: entra promemoriaAttivi (il toast "notifiche spente" al login).
import {
  aggiornaPromemoriaScadenze,
  promemoriaAttivi,
} from '@/lib/scadenze-locali';
import { AppNavigator } from '@/navigation/AppNavigator';
import { Toaster, toast } from '@/components/Toaster';
import { ThemeProvider } from '@/theme/ThemeContext';
import {
  aggiornamentoDisponibileAllAvvio,
  propostaDaRiaprire,
  registraPropostaAggiornamento,
} from '@/lib/updates';
import { AggiornamentoModal } from '@/screens/AggiornamentoModal';

export default function App() {
  const setUser = useAppStore((s) => s.setUser);
  const setLoadingUser = useAppStore((s) => s.setLoadingUser);
  const setPendingDeepLink = useAppStore((s) => s.setPendingDeepLink);
  const user = useAppStore((s) => s.user);
  const setNNotifiche = useAppStore((s) => s.setNNotifiche);
  const setNMessaggiNonLetti = useAppStore((s) => s.setNMessaggiNonLetti);

  // Bootstrap: verifica sessione persistente
  useEffect(() => {
    async function bootstrap() {
      // v4.119 (audit): preparaNotifiche() ALL'AVVIO NON ESISTE PIU'. Prima
      // faceva due danni: (1) creava i canali solo da JavaScript (ora li
      // crea MainActivity.kt a processo avviato: copertura totale); (2)
      // sulla schermata di LOGIN faceva comparire subito il dialogo di
      // sistema "Consenti notifiche" PRIMA che il cliente sapesse nemmeno
      // a chi stava dando il permesso: la richiesta giusta arriva col
      // login (registerPushForCurrentUser dopo l'accesso riuscito).
      try {
        const me = await api.auth.me();
        if (me.user && me.user.role === 'client') {
          setUser(me.user);
          // v4.51: sessione ripristinata => l'app si ri-presenta al server
          // da sola (token FCM aggiornato, zero prompt, zero schermate).
          // v4.119 (audit): la chiamata QUI è STATA TOLTA: l'effetto su
          // [user] sotto fa la stessa cosa (prima le due chiamate partivano
          // insieme: due POST identici a ogni avvio con sessione valida).
        } else {
          setUser(null);
        }
      } catch (err) {
        // v4.112: PRIMA il catch ingoiava tutto e mandava al login allo
        // stesso modo: sessione scaduta e RETE ASSENTE sembravano la stessa
        // cosa (il cliente si rilogga pensando di essere stato sloggato).
        // Ora: 401 = sessione VERAMENTE scaduta (login giusto); qualunque
        // altro errore (rete giu', timeout v4.112) = la sessione NON e'
        // persa (il cookie resta al suo posto): si va al login ma lo si
        // DICE. Chiusa e riaperta l'app con la rete tornata, la sessione
        // si ripristina da sola come sempre.
        setUser(null);
        if (!(err instanceof ApiError && err.status === 401)) {
          toast.info(
            'Connessione assente',
            "L'app non raggiunge lo studio adesso. La sessione NON è persa: rientra quando la rete torna.",
          );
        }
      } finally {
        setLoadingUser(false);
      }
    }
    bootstrap();
  }, [setUser, setLoadingUser]);

  // Push listeners → impostano pendingDeepLink nel store
  useEffect(() => {
    const unsub = setupPushListeners((target) => {
      console.log('[App] tap notifica, target:', target);
      setPendingDeepLink(target);
    });
    return unsub;
  }, [setPendingDeepLink]);

  // Polling notifiche + messaggi non letti ogni 30s (quando l'utente è loggato)
  // v4.5: pollRef rende poll richiamabile anche da fuori (eventi push e
  // ritorno sull'app) senza dover ricreare i listener.
  const pollRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!user) return;
    const username = user.username;

    let cancelled = false;
    // v4.116: due giri in fila possono superare i 30 s (richieste da 20 s
    // su rete lenta): senza guardia i giri si accavallavano e un esito
    // VECCHIO poteva sovrascrivere uno piu' nuovo. Uno alla volta.
    let inCorso = false;

    async function poll() {
      if (cancelled || inCorso) return;
      inCorso = true;
      try {
        const notifRes = await api.notifiche.list();
        if (cancelled) return;
        const unreadNotif = notifRes.notifiche.filter((n) => !n.letta).length;
        setNNotifiche(unreadNotif);

        const msgRes = await api.messaggi.list(username);
        if (cancelled) return;
        const unreadMsg = msgRes.messaggi.filter(
          (m) => !m.letto && !m.archiviato,
        ).length;
        setNMessaggiNonLetti(unreadMsg);
      } catch {
        // silent
      } finally {
        inCorso = false;
      }
    }

    pollRef.current = poll;
    poll();
    // v4.116: niente richieste a app in BACKGROUND (batteria e traffico
    // inutili): al ritorno in primo piano l'ascoltatore 'active' gia'
    // presente in App lancia il giro suo. Il ritmo resta 30 s, ma solo
    // quando l'app e' davvero davanti all'utente.
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void poll();
    }, 30_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
      // v4.116: smontato l'effetto, pollRef non deve puntare a un poll
      // morto (cambiate uscita/entrata: chi lo chiama fuori trova la no-op,
      // non una closure con le sue variabili smontate).
      pollRef.current = async () => {};
    };
  }, [user, setNNotifiche, setNMessaggiNonLetti]);

  // v4.5: notifica push ricevuta con l'app aperta => badge aggiornati
  // IMMEDIATAMENTE (campanella e tab Messaggi), non dopo 30 secondi.
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('pfc-push-ricevuta', () => {
      pollRef.current();
    });
    return () => sub.remove();
  }, []);

  // v4.5: ritorno sull'app (era in background) => lista e badge freschi
  // subito (e MessaggiScreen ricarica da sola): niente piu' "trascinare
  // in giu' per ricaricare" per vedere un messaggio arrivato fuori app.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (stato) => {
      if (stato === 'active') {
        pollRef.current();
        DeviceEventEmitter.emit('pfc-app-risentita');
      }
    });
    return () => sub.remove();
  }, []);

  // v4.3: promemoria scadenze LOCALI. Al login e ogni volta che l'utente
  // torna sull'app (max 1 volta ogni 30 minuti) riallineiamo i promemoria
  // all'orologio interno di Android: scattano anche a app CHIUSA. Se una
  // scadenza e' stata pagata il suo promemoria sparisce, se ne e' arrivata
  // una nuova viene aggiunta. Tutto silenzioso: se qualcosa fallisce
  // semplicemente si riprova alla prossima apertura.
  const ultimaSyncScadenze = useRef(0);
  const syncScadenzeInCorso = useRef(false);
  useEffect(() => {
    if (!user) return;

    const sincronizza = () => {
      const ora = Date.now();
      if (ora - ultimaSyncScadenze.current < 30 * 60 * 1000) {
        // v4.121: il freno di 30 minuti NON deve far dormire il recupero
        // della sveglia persa. Caso reale: aperta alle 08:10 (sync partita),
        // sveglia delle 08:30 persa da Android, riaperta alle 08:35: il
        // freno (scaduto alle 08:40) taceva e l'avviso "Scade oggi" recuperato
        // ritardava fino a mezz'ora — proprio nella finestra che conta. Se
        // tra l'ultima sync e adesso è PASSATO il confine delle 08:30 di
        // oggi, il giro parte lo stesso (poi il freno torna a valere:
        // il confine non si ripassa due volte nello stesso giorno).
        const confine = new Date();
        confine.setHours(8, 30, 0, 0);
        if (
          !(
            ultimaSyncScadenze.current < confine.getTime() &&
            ora >= confine.getTime()
          )
        ) {
          return;
        }
      }
      // v4.118 — CONTATORE ONESTO: prima il momento veniva segnato PRIMA di
      // chiamare la sync, che e' asincrona e non veniva attesa: una sync
      // lunga (rete lenta) spostava la successiva a "30 minuti + durata
      // sync", e un telefono tornato a riposo durante la sync risultava
      // sincronizzato senza esserlo. Ora il momento sale quando la sync e'
      // FINITA, e un flag impedisce a due sync di correre insieme.
      if (syncScadenzeInCorso.current) return;
      syncScadenzeInCorso.current = true;
      aggiornaPromemoriaScadenze().finally(() => {
        syncScadenzeInCorso.current = false;
        ultimaSyncScadenze.current = Date.now();
      });
    };

    // Al login: sync immediata (prima volta: nessun limite).
    ultimaSyncScadenze.current = 0;
    sincronizza();

    // Al ritorno sull'app: sync se sono passati almeno 30 minuti.
    const sub = AppState.addEventListener('change', (stato) => {
      if (stato === 'active') sincronizza();
    });
    return () => sub.remove();
  }, [user]);

  // v4.121: L'INTERRUTTORE NOTIFICHE È DEL TELEFONO, NON DELL'ACCOUNT
  // (scelta v4.12/v4.13: una sola chiave su AsyncStorage, nessun tracciamento
  // per utente). Contropartita: se A lo spegne e poi entra B sullo stesso
  // telefono, B non riceve niente SENZA saperne il motivo (la registrazione
  // al login salta in silenzio). Ora al login (e al ripristino di sessione)
  // l'app lo DICE: un toast, una volta per sessione, solo se l'interruttore
  // è spento. Il permesso negato invece NON viene anticipato qui: al login
  // la finestra di sistema sta per comparire — scriverlo prima sarebbe solo
  // rumore (lo stato vero resta leggibile in Impostazioni, ormai live).
  const toastSpenteMostrato = useRef(false);
  useEffect(() => {
    if (!user) {
      toastSpenteMostrato.current = false;
      return;
    }
    // Piccola pausa: il toast di benvenuto ha già la scena (due toast
    // sovrapposti si coprono a vicenda e l'importante resta invisibile).
    // v4.124: il segno "già mostrato" sta DENTRO il timer: prima veniva
    // alzato PRIMA di programmarlo e il cleanup dell'effetto (rerun
    // ravvicinato di [user]) cancellava il timer lasciando il segno acceso:
    // il toast non sarebbe più partito in tutta la sessione.
    const timer = setTimeout(() => {
      if (toastSpenteMostrato.current) return;
      toastSpenteMostrato.current = true;
      void promemoriaAttivi().then((attivi) => {
        if (!attivi) {
          toast.info(
            'Notifiche spente su questo telefono',
            'Se ti aspettavi avvisi dello studio, riaccendile in Impostazioni → Notifiche.',
          );
        }
      });
    }, 2500);
    return () => clearTimeout(timer);
  }, [user]);

  // v4.51: auto-riparazione notifiche. Al login e a ogni ritorno sull'app
  // (max 1 volta ogni 10 minuti) l'app ridice al server "l'indirizzo di
  // questo telefono e' questo". Silenziosa: se il permesso non c'e' gia',
  // non chiede nulla; se l'interruttore Notifiche e' spento non fa nulla;
  // se la chiamata fallisce riprovera' alla prossima apertura. E' la
  // copertura del caso "Google rinnova il token mentre l'app e' chiusa":
  // alla riapertura il server si aggiorna da solo, senza tocchi.
  const ultimaRiRegistrazione = useRef(0);
  useEffect(() => {
    if (!user) return;

    const riprova = () => {
      const ora = Date.now();
      if (ora - ultimaRiRegistrazione.current < 10 * 60 * 1000) return;
      ultimaRiRegistrazione.current = ora;
      void riRegistraPushSilenziosa();
    };

    // Al login: subito (se il permesso e' gia' dato, sistema l'indirizzo
    // anche quando LoginScreen sta ancora mostrando la richiesta).
    ultimaRiRegistrazione.current = 0;
    riprova();

    // Al ritorno sull'app: ri-registrazione se sono passati 10 minuti.
    const sub = AppState.addEventListener('change', (stato) => {
      if (stato === 'active') riprova();
    });
    return () => sub.remove();
  }, [user]);

  // v4.87: sblocco biometrico. Quando l'app torna in primo piano dopo
  // almeno 60 secondi in background (anche solo con lo schermo bloccato)
  // emette l'evento "pfc-app-rilock": il navigator, se c'e' una sessione
  // e una biometria configurata, ri-chiede impronta o volto. Entro 60
  // secondi non arriva nessun evento: l'app si riapre com'era.
  const sfondoDa = useRef(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (stato) => {
      if (stato === 'background' || stato === 'inactive') {
        sfondoDa.current = Date.now();
        return;
      }
      if (
        stato === 'active' &&
        sfondoDa.current > 0 &&
        Date.now() - sfondoDa.current >= 60_000
      ) {
        sfondoDa.current = 0;
        DeviceEventEmitter.emit('pfc-app-rilock');
      }
    });
    return () => sub.remove();
  }, []);

  // v4.86: aggiornamento guidato. A ogni avvio (con utente collegato,
  // dopo una piccola pausa per non fare rumore col resto del bootstrap)
  // l'app chiede a GitHub Releases se esiste una versione piu' recente:
  // se c'e', compare il dialog non chiudibile che porta al download
  // dell'APK. Qualsiasi errore resta silenzioso: nessun dialog e si
  // riprova al prossimo avvio. Il controllo non parte dal login: solo
  // con la sessione ripristinata (l'aggiornamento resta fuori dal login).
  //
  // v4.93: qui teniamo la versione proposta (versioneLatest) da passare
  // al modal e chiudiamo il dialog quando l'utente preme il bottone
  // (onAggiora): l'app resta subito utilizzabile.
  //
  // v4.100: il dialog si ripresenta a ogni avvio finche' la release
  // proposta e' piu' nuova dell'app installata (nessuna memoria v4.93:
  // se il cliente annulla l'installer, l'aggiornamento riparte). Dal
  // bottone in poi e' tutto automatico: download dentro l'app con
  // percentuale e apertura da sola dell'installer di Android; al
  // cliente resta solo la conferma di sistema "Aggiorna app?".
  //
  // v4.102: il controllo riparte ANCHE al RITORNO sull'app, non solo
  // all'avvio a freddo. Prima viveva solo nel useEffect su user: se
  // l'app restava in background (il caso piu' comune: Android la tiene
  // viva per ore) e veniva riaperta, il controllo NON ripartiva e il
  // pannello non compariva mai finche' l'app non veniva chiusa per
  // davvero - e' cosi' che la prova della 1.88.4 e' andata vuota.
  // Se il pannello e' gia' aperto, riaprirlo non fa nulla.
  //
  // v4.104: al ritorno il controllo e' SUBITO e SENZA cache (saltaCache:
  // via del file senza tetto di richieste): i doppi freni da 10 minuti
  // (soglia + cache) facevano si' che riaprendo l'app prima dei dieci
  // minuti niente partisse e la prova dal vivo sembrasse fallita. Ora
  // il freno e' solo un minuto contro i passaggi rapidi app/schermo.
  //
  // v4.106: il pannello compare UNA VOLTA PER VERSIONE in questa
  // sessione (releasePropostaRef). Il ritorno dal background non riapre
  // mai il pannello gia' visto: lo stesso riconoscimento del dito
  // genera lui stesso un passaggio background/primo piano (il prompt
  // biometrico e' un overlay di sistema) e con la regola v4.104 il
  // pannello saltava fuori in mezzo al lavoro, e di nuovo a ogni
  // rientro, finche' l'installazione non era finita. Una release
  // DIVERSA da quella gia' proposta (vera novita' pubblicata mentre
  // l'app era in background) riapre il pannello come sempre. Se il
  // cliente annulla l'installer, la proposta riparte al prossimo avvio
  // vero dell'app: nuova sessione, memoria azzerata.
  const [aggiornamentoOpen, setAggiornamentoOpen] = useState(false);
  const [versioneLatest, setVersioneLatest] = useState<string | null>(null);
  const ultimoControlloAgg = useRef(0);
  // v4.106: la versione per cui il pannello e' gia' comparso in questa
  // sessione (null = nessuna ancora). In memoria, NON su disco: chiusa
  // l'app (o finito l'aggiornamento) la proposta riparte legittimamente.
  const releasePropostaRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user) return;
    let cancellato = false;

    const eseguiControllo = (saltaCache = false) => {
      ultimoControlloAgg.current = Date.now();
      void (async () => {
        try {
          const { daFare, latest } =
            await aggiornamentoDisponibileAllAvvio(saltaCache);
          if (!cancellato && daFare && latest) {
            // v4.106: stessa versione gia' proposta in sessione = il
            // pannello NON si ripropone (il riconoscimento del dito
            // genera lui stesso passaggi background/primo piano e la
            // proposta saltava fuori a ogni sblocco). v4.141: MA la
            // sessione puo' vivere GIORNI (il realme tiene il processo
            // vivo) e un pannello mancato o annullato spariva PER SEMPRE:
            // la memoria della proposta ora vive SU DISCO e la STESSA
            // versione torna ogni 6 ore; una versione NUOVA apre sempre
            // subito (regola v4.100: tutti devono finire sull'ultima).
            if (releasePropostaRef.current === latest) {
              if (!(await propostaDaRiaprire(latest))) return;
              await registraPropostaAggiornamento(latest); // riarmo le 6 ore
            } else {
              await registraPropostaAggiornamento(latest);
            }
            releasePropostaRef.current = latest;
            setVersioneLatest(latest);
            setAggiornamentoOpen(true);
          }
        } catch {
          // silenzio: si riprova al prossimo avvio o ritorno sull'app
        }
      })();
    };

    // All'avvio: dopo una piccola pausa per non fare rumore col resto
    // del bootstrap. Con la cache del controllo (10 min) come freno.
    const timer = setTimeout(() => eseguiControllo(), 8_000);

    // Al ritorno sull'app (era in background): v4.104 - SI CONTROLLA
    // SUBITO, saltando la cache, se dal precedente controllo e' passata
    // almeno un MINUTO (il freno serve solo per i passaggi rapidi
    // app/schermo, non per i ritorni veri). Prima (v4.102) qui c'era la
    // stessa finestra della cache (10 min) E il controllo la rispettava:
    // doppi freni - riaprendo prima dei dieci minuti il controllo non
    // partiva affatto e la release nuova restava invisibile. Ora la
    // richiesta va diretta al file versione.txt (senza tetto dell'API):
    // una richiesta leggerissima per riapertura, e il pannello compare
    // appena una release esce, comunque sia tornati sull'app.
    // v4.106: il check qui resta (e' lui che scopre la release nuova),
    // ma la comparsa del pannello la decide releasePropostaRef: stessa
    // versione gia' vista in sessione = nessun pannello, per nessun
    // motivo (rientro vero, dito, cambio app e ritorno...).
    const sub = AppState.addEventListener('change', (stato) => {
      if (
        stato === 'active' &&
        Date.now() - ultimoControlloAgg.current >= 60_000
      ) {
        eseguiControllo(true);
      }
    });

    return () => {
      cancellato = true;
      clearTimeout(timer);
      sub.remove();
    };
  }, [user]);

  // v4.141: IL SOCCORSO MANUALE. La tacca di versione in Impostazioni
  // emette questo evento: il controllo automatico puo' restare muto
  // (check appeso a rete lenta, API 403 su rete mobile — il caso reale
  // del 31/12/2026 con la 1.88.39 pubblicata e giusta), ma quando e'
  // L'UTENTE a chiedere il pannello apre SUBITO, senza freni: nessuna
  // memoria "gia' visto" puo' negare un aggiornamento richiesto a mano.
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(
      'pfc-apri-aggiornamento',
      (payload?: { latest?: string | null }) => {
        const latest =
          payload && typeof payload.latest === 'string' ? payload.latest : null;
        if (latest) {
          releasePropostaRef.current = latest;
          void registraPropostaAggiornamento(latest);
        }
        setVersioneLatest(latest);
        setAggiornamentoOpen(true);
      },
    );
    return () => sub.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppNavigator />
        <Toaster />
        <AggiornamentoModal
          visible={aggiornamentoOpen}
          versioneLatest={versioneLatest}
          onAggiora={() => setAggiornamentoOpen(false)}
        />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
