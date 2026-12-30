package com.portalepfcrn

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build

/**
 * v4.138 — A OGNI AGGIORNAMENTO DELL'APK I CANALI DELLE SVEGLIE
 * VENGONO CANCELLATI E RICREATI DA ZERO.
 *
 * Caso reale del 24/12/2026: sveglia delle 08:30 arrivata PUNTUALE e col
 * testo giusto ma MUTA, primo mattino dopo l'aggiornamento 1.88.37.
 * Il telefono realme dell'utente (RMX3363) riarma le restrizioni
 * batteria a OGNI installazione di un APK (v4.131) e dopo l'aggiornamento
 * puo' toccare anche le impostazioni dei canali notifiche. Android
 * CONGELA le impostazioni di un canale alla prima creazione: nessun
 * create successivo con lo STESSO id garantisce piu' niente.
 *
 * MY_PACKAGE_REPLACED arriva dal sistema SUBITO dopo l'installazione
 * dell'aggiornamento, PRIMA ancora che l'utente riapra l'app (e anche
 * se non la riapre affatto): qui i due canali delle sveglie (il v4
 * nuovo e il v3 della transizione, su cui puntano ancora le sveglie
 * armate dalle versioni precedenti) vengono cancellati e ricreati con
 * le impostazioni garantite: importanza alta, vibrazione, luce e suono
 * ESPLICITO del telefono. Cosi' la sveglia del mattino successivo suona
 * anche se l'app aggiornata non e' mai stata aperta.
 *
 * Il canale "pfc-alerts-v2" (push del SERVER a app chiusa: e' Android a
 * mostrarle col canale che il server indica nel messaggio) NON si tocca:
 * i telefoni NON aggiornati non avrebbero un canale nuovo e le loro push
 * cadrebbero nel canale di riserva di Firebase, quasi mute.
 *
 * Nessun permesso, nessuna UI: deleteNotificationChannel su un canale
 * inesistente e create su uno esistente appena cancellato sono operazioni
 * silenziose e idempotenti. Se qualcosa andasse storto, l'app a JS vivo
 * ha le sue riparazioni (v4.129) e la ricreazione post-aggiornamento
 * (v4.138, preparaNotifiche): questo receiver e' solo il primo strato,
 * quello che funziona anche a JavaScript mai partito.
 */
class CanaliRinnovatiReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return

        val notificationManager =
            context.getSystemService(NotificationManager::class.java)

        // v4.126: il suono di notifica DEL TELEFONO, scritto esplicitamente
        // (identico a MainActivity.kt: stessa descrizione, stessi attributi).
        val suonoAvvisi =
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val attributiSuono = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        // v4 (il canale dell'app aggiornata) e v3 (il canale delle sveglie
        // armate dalle versioni precedenti, finche' non vengono riarate):
        // cancellati e ricreati con impostazioni garantite. L'ordine
        // cancella-ricrea con lo stesso id e' quello che Android accetta
        // come impostazioni NUOVE (vedi MainActivity.kt, v4.126).
        for (id in arrayOf("pfc-alerts-v4", "pfc-alerts-v3")) {
            try {
                notificationManager?.deleteNotificationChannel(id)
                val canale = NotificationChannel(
                    id,
                    "Avvisi e sveglie del telefono",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description =
                        "Sveglie delle scadenze (08:30) e avvisi mostrati dall'app"
                    enableVibration(true)
                    enableLights(true)
                    setSound(suonoAvvisi, attributiSuono)
                }
                notificationManager?.createNotificationChannel(canale)
            } catch (_: Exception) {
                // Un canale che non si ricrea non blocca l'altro: l'app a
                // JS vivo ha le sue riparazioni di riserva.
            }
        }
    }
}
