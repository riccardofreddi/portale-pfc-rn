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

            // v4.126 — canale nuovo, impostazioni garantite (sveglie + avvisi
            // mostrati dall'app). Nasce QUI prima ancora che JavaScript parta.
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
