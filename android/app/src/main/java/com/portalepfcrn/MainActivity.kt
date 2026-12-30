package com.portalepfcrn
import expo.modules.ReactActivityDelegateWrapper

import android.app.NotificationChannel
import android.app.NotificationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

    override fun getMainComponentName(): String? = "PortalePFCRN"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        createNotificationChannel()
    }

    /**
     * v4.118 — IL CANALE GIUSTO, A PROCESSO AVVIATO.
     *
     * Prima qui nasceva il canale "pfc-notifications" ("Avvisi Portale
     * PFC"), che NESSUNO usava: il server e il manifest puntano a
     * "pfc-alerts-v2", che nasceva solo da JavaScript e solo dopo il
     * permesso. Conseguenza reale: alla PRIMA notifica dopo l'install
     * (o senza permesso), il canale giusto non esisteva ancora e Android
     * usava il canale di riserva con importanza normale: niente popup,
     * niente vibrazione, e nelle impostazioni di sistema comparivano
     * DUE canali di cui uno morto.
     *
     * v4.126 — SUONO GARANTITO: NASCE "pfc-alerts-v3".
     *
     * Perche' un canale nuovo: Android CONGELA le impostazioni di un
     * canale alla sua PRIMA creazione (sul telefono) e ogni create
     * successivo non cambia piu' niente. Un canale nato con impostazioni
     * diverse (versione vecchia dell'app) o toccato a mano in Impostazioni
     * resta cosi' PER SEMPRE: nessun codice puo' risistemarlo, l'unica
     * via e' un canale con un ID nuovo, che nasce con le impostazioni
     * scritte QUI. "pfc-alerts-v3" nasce con:
     * - IMPORTANCE_HIGH (popup a schermo acceso, arriva anche con schermo
     *   spento sulla lock screen);
     * - vibrazione + luce;
     * - suono ESPLICITO = suono di notifica scelto dal telefono
     *   (RingtoneManager TYPE_NOTIFICATION): prima non veniva scritto e
     *   ci si fidava del default di sistema; ora e' scritto, cosi' il
     *   suono non dipende da niente che sia cambiato sul telefono.
     *
     * Chi lo usa: le sveglie delle scadenze (scadenze-locali.ts, le 08:30
     * a app chiusa), gli avvisi mostrati dall'app a app APERTA
     * (mostraAvvisoLocale) e il pulsante "Prova suono" della campanella.
     *
     * "pfc-alerts-v2" RESTA IDENTICO e continua a esistere: e' il canale
     * che il SERVER indica nei messaggi FCM (nuovi documenti, messaggi,
     * scadenze) quando l'app e' CHIUSA e Android le mostra da solo. Non
     * si cambia, perche' i telefoni NON aggiornati non avrebbero il canale
     * nuovo e le loro push cadrebbero nel canale di riserva di Firebase
     * (importanza bassa, quasi muta). Anche qui il suono ora e' esplicito
     * (vale per le installazioni nuove: sui telefoni esistenti le
     * impostazioni vecchie restano congelate, come per regola Android).
     *
     * I canali MORTI delle versioni precedenti vengono cancellati:
     * "pfc-notifications" (mai usato) e "download" (della funzione
     * notificaDownload, rimossa come codice morto in v4.118).
     * deleteNotificationChannel su un canale inesistente e' un no-op
     * silenzioso, quindi nessun problema sulle copie pulite.
     *
     * v4.138 — NASCE "pfc-alerts-v4" (e v3 resta vivo solo per la
     * transizione). CASO REALE del 24/12/2026: sveglia delle 08:30
     * arrivata PUNTUALE e col testo giusto ma MUTA, primo mattino dopo
     * l'aggiornamento 1.88.37. Il realme dell'utente riarma le
     * restrizioni batteria a OGNI installazione di un APK (v4.131) e
     * dopo l'aggiornamento puo' toccare anche i canali notifiche; Android
     * congela le impostazioni alla prima creazione, quindi nessun create
     * successivo puo' risistemare v3. La difesa e' l'ID NUOVO: v4 non
     * esiste ancora su NESSUN telefono, quindi nasce SEMPRE con le
     * impostazioni scritte qui (importanza alta, vibrazione, suono
     * esplicito). Il canale v3 viene ANCORA creato (create su esistente
     * = no-op) per la transizione: le sveglie armate dalle versioni
     * precedenti puntano ancora a v3 e fino alla prima sync dell'app
     * aggiornata devono trovare il canale esistente. Una volta che
     * l'app e' aggiornata e ha riarato tutto su v4, JavaScript cancella
     * v3 (resto morto). La stessa coppia v4+v3 viene inoltre CANCELLATA
     * E RICREATA a OGNI aggiornamento dell'APK da
     * CanaliRinnovatiReceiver.kt (MY_PACKAGE_REPLACED): e' lo strato che
     * copre anche chi aggiorna e non riapre l'app.
     */
    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val notificationManager = getSystemService(NotificationManager::class.java)

            // v4.126: il suono di notifica DEL TELEFONO, scritto esplicitamente
            val suonoAvvisi = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val attributiSuono = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()

            // v4.138 — CANALE NUOVO DELLE SVEGLIE (v4). Nasce QUI prima
            // ancora che JavaScript parta, con le stesse impostazioni
            // garantite di v3: importanza alta, vibrazione, luce e suono
            // ESPLICITO del telefono. Nessun telefono lo ha ancora: nasce
            // sempre esattamente cosi'.
            val canaleAvvisiV4 = NotificationChannel(
                "pfc-alerts-v4",
                "Avvisi e sveglie del telefono",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Sveglie delle scadenze (08:30) e avvisi mostrati dall'app"
                enableVibration(true)
                enableLights(true)
                setSound(suonoAvvisi, attributiSuono)
            }
            notificationManager?.createNotificationChannel(canaleAvvisiV4)

            // v4.126 — canale v3 (TRANSIZIONE v4.138): le sveglie armate
            // dalle versioni precedenti puntano ancora a "pfc-alerts-v3";
            // finche' l'app aggiornata non riarma tutto su v4, il canale
            // deve ESISTERE (create su esistente = no-op silenzioso).
            // JavaScript lo cancella al primo giro dopo l'aggiornamento.
            val canaleAvvisi = NotificationChannel(
                "pfc-alerts-v3",
                "Avvisi e sveglie del telefono",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Sveglie delle scadenze (08:30) e avvisi mostrati dall'app"
                enableVibration(true)
                enableLights(true)
                setSound(suonoAvvisi, attributiSuono)
            }
            notificationManager?.createNotificationChannel(canaleAvvisi)

            // Canale delle PUSH DEL SERVER (a app chiusa e' Android a mostrarle,
            // col canale che il server indica nel messaggio): resta com'era.
            val canaleServer = NotificationChannel(
                "pfc-alerts-v2",
                "Avvisi del portale",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Nuovi documenti, messaggi e scadenze dello studio"
                enableVibration(true)
                enableLights(true)
                setSound(suonoAvvisi, attributiSuono)
            }
            notificationManager?.createNotificationChannel(canaleServer)

            notificationManager?.deleteNotificationChannel("pfc-notifications")
            notificationManager?.deleteNotificationChannel("download")
        }
    }

    override fun createReactActivityDelegate(): ReactActivityDelegate =
        ReactActivityDelegateWrapper(this, BuildConfig.IS_NEW_ARCHITECTURE_ENABLED, DefaultReactActivityDelegate(this, mainComponentName!!, fabricEnabled = DefaultNewArchitectureEntryPoint.fabricEnabled))
}
