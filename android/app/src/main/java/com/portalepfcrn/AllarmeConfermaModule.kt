package com.portalepfcrn

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * v4.138 — IL MODULO CHE PROGRAMMA LA CONFERMA DELLO SCATTO.
 *
 * Il JavaScript arma la sveglia expo alle 08:30 e qui arma il "ping" alle
 * 08:32 (due minuti dopo: il tempo di dare all'Android il momento per
 * pubblicare la notifica in barra). Il ping sopravvive al processo
 * killato (AlarmManager esatto, come le sveglie expo: stessi permessi
 * USE_EXACT_ALARM/SCHEDULE_EXACT_ALARM gia' in manifest) e al momento
 * giusto sveglia ConfermaAllarmeReceiver, che verifica la barra e
 * conferma al server SENZA JavaScript e SENZA l'utente.
 *
 * I tre metodi (tutti best-effort: rispondono false/null su ogni errore,
 * regola v3.4 — mai un errore al JavaScript):
 *   - programmaConferma(codice, quandoMs, titolo, testo, giorno, url,
 *     cookie, corpo): mette l'allarme esatto; se l'esatto rifiuta
 *     (SecurityException su Android 12 senza via), prova l'inexact
 *     setAndAllowWhileIdle (arriva entro pochi minuti: la conferma resta
 *     valida, il giro del server corre dopo le 10:00 italiane);
 *   - cancellaConferma(codice): spegne il ping (sveglia cancellata,
 *     scadenza pagata, promemoria spenti);
 *   - svegliaScattata(codice): legge il segno "scattato/<codice>" scritto
 *     dal receiver (giorno ISO) — la sync JavaScript lo usa per NON
 *     ripetere l'avviso alla prima apertura del mattino;
 *   - cancellaTutteConferme(): logout e cambio account (privacy: i ping
 *     del vecchio account scendono tutti).
 *
 * Il codice e' l'identificativo della sveglia ("id" o "id-pN", lo stesso
 * che usano i segnali ARMATO/EROGATO): requestCode stabile = i programmi
 * ripetuti della sync RIMPIAZZANO il ping (FLAG_UPDATE_CURRENT), mai
 * duplicarlo.
 */
class AllarmeConfermaModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AllarmeConferma"

    @ReactMethod
    fun programmaConferma(
        codice: String,
        quandoMs: Double,
        titolo: String,
        testo: String,
        giorno: String,
        url: String,
        cookie: String,
        corpo: String,
        promise: Promise,
    ) {
        try {
            val am = reactContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
            if (am == null) {
                promise.resolve(false)
                return
            }
            val intent = Intent(reactContext, ConfermaAllarmeReceiver::class.java)
                .putExtra(ConfermaAllarmeReceiver.EXTRA_CODICE, codice)
                .putExtra(ConfermaAllarmeReceiver.EXTRA_TITOLO, titolo)
                .putExtra(ConfermaAllarmeReceiver.EXTRA_TESTO, testo)
                .putExtra(ConfermaAllarmeReceiver.EXTRA_GIORNO, giorno)
                .putExtra(ConfermaAllarmeReceiver.EXTRA_URL, url)
                .putExtra(ConfermaAllarmeReceiver.EXTRA_COOKIE, cookie)
                .putExtra(ConfermaAllarmeReceiver.EXTRA_CORPO, corpo)
            val pi = PendingIntent.getBroadcast(
                reactContext,
                codice.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val quando = quandoMs.toLong()
            val ok = try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi)
                true
            } catch (_: Exception) {
                // Android 12 senza permesso esatto (o skin che rifiuta):
                // l'inexact arriva entro pochi minuti, la conferma resta
                // valida perche' il giro del server corre dopo le 10:00.
                try {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi)
                    true
                } catch (_: Exception) {
                    false
                }
            }
            if (ok) {
                try {
                    val prefs = reactContext.getSharedPreferences(
                        ConfermaAllarmeReceiver.PREFS,
                        Context.MODE_PRIVATE,
                    )
                    val armati = prefs.getStringSet(SET_ARMATI, emptySet())?.toMutableSet()
                        ?: mutableSetOf()
                    armati.add(codice)
                    prefs.edit().putStringSet(SET_ARMATI, armati).apply()
                } catch (_: Exception) {
                }
            }
            promise.resolve(ok)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun cancellaConferma(codice: String, promise: Promise) {
        try {
            val am = reactContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
            if (am != null) {
                val intent = Intent(reactContext, ConfermaAllarmeReceiver::class.java)
                val pi = PendingIntent.getBroadcast(
                    reactContext,
                    codice.hashCode(),
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                try {
                    am.cancel(pi)
                } catch (_: Exception) {
                }
            }
            try {
                val prefs = reactContext.getSharedPreferences(
                    ConfermaAllarmeReceiver.PREFS,
                    Context.MODE_PRIVATE,
                )
                prefs.edit().remove("scattato/$codice").remove("confermato/$codice").apply()
                val armati = prefs.getStringSet(SET_ARMATI, emptySet())?.toMutableSet()
                if (armati != null) {
                    armati.remove(codice)
                    prefs.edit().putStringSet(SET_ARMATI, armati).apply()
                }
            } catch (_: Exception) {
            }
            promise.resolve(true)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun svegliaScattata(codice: String, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(
                ConfermaAllarmeReceiver.PREFS,
                Context.MODE_PRIVATE,
            )
            promise.resolve(prefs.getString("scattato/$codice", null))
        } catch (_: Exception) {
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun cancellaTutteConferme(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(
                ConfermaAllarmeReceiver.PREFS,
                Context.MODE_PRIVATE,
            )
            val armati = prefs.getStringSet(SET_ARMATI, emptySet())?.toList() ?: emptyList()
            val am = reactContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
            for (codice in armati) {
                try {
                    if (am != null) {
                        val intent = Intent(reactContext, ConfermaAllarmeReceiver::class.java)
                        val pi = PendingIntent.getBroadcast(
                            reactContext,
                            codice.hashCode(),
                            intent,
                            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                        )
                        am.cancel(pi)
                    }
                } catch (_: Exception) {
                }
            }
            prefs.edit().clear().apply()
            promise.resolve(true)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    companion object {
        const val SET_ARMATI = "armati"
    }
}
