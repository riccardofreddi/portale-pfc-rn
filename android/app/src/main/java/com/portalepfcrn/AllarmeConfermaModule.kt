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
 *
 * v4.142 — CINQUE FINESTRE INVECE DI UNA. Il caso reale del 01/01/2027:
 * sveglia ARRIVATA e suonata alle 08:30, ma la conferma non e' mai
 * arrivata al server e alle ~10:20 la riserva e' partita lo stesso
 * (seconda notifica). Con UNA sola finestra (+2 min) basta un singolo
 * intoppo — telefono in doze profondo con la rete sospesa (il POST muore
 * nei 4+4 secondi di timeout), allarme esatto perso dalla skin, o
 * notifica svazzata tra la sveglia e il ping — per perdere la prova
 * PER SEMPRE: non c'era nessuna riprova. Da oggi una UNA chiamata di
 * arma CINQUE allarmi (requestCode hash+i, tutti FLAG_UPDATE_CURRENT:
 * la ri-armatura della sync li rimpiazza, mai duplicarli). La prima
 * finestra che trova la notifica in barra scrive il segno e porta la
 * prova; le successive vedono "confermato" ed escono subito.
 *
 * v4.143 — IL MOMENTO-SCATTO E IL RAPPORTO. Il caso reale del 02/01/2027:
 * sveglia suonata alle 08:30 ma utente l'ha svazzata NEI PRIMI 45 SECONDI
 * (prima della prima finestra): tutte e cinque le finestre trovavano la
 * barra vuota e non confermavano (v4.142 confermava SOLO con la notifica
 * in barra), riserva alle ~10:20 come seconda notifica. DUE CAMBI:
 *   1. extra pfcScatto = l'EPOCA della sveglia (passato dal JavaScript
 *      all'armatura, accanto al momento base): il receiver lo usa per la
 *      conferma AL MOMENTO PASSATO — barra vuota ma momento passato =
 *      sveglia erogata comunque (l'utente l'ha avuta e svazzata): la
 *      conferma parte lo stesso, la riserva tace. Il filo di sicurezza
 *      resta per i casi veri (finestre mai armate, allarmi mangiati dalla
 *      skin: il receiver non scatta e la riserva parla).
 *   2. extra pfcFinestra (0..4) e il metodo rapportoConferma(): ogni
 *      finestra che lavora lascia una riga (data+ora, W1..W5, barra=si/no,
 *      POST=esito): la diagnosi del mattino si LEGGE, non si indovina.
 * Il JavaScript cambia SOLO nel passare scattoMs (stesso contratto,
 * una chiamata sola).
 */
class AllarmeConfermaModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AllarmeConferma"

    @ReactMethod
    fun programmaConferma(
        codice: String,
        quandoMs: Double,
        scattoMs: Double,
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
            // v4.142 — armatura di TUTTE le finestre (offset dal momento base
            // passato dal JS, cioe' sveglia+2min): sveglia+45s, +2m, +10m,
            // +30m, +60m. La prima che ci riesce basta; le altre sono la rete.
            // v4.143 — ogni finestra porta i SUOI extra: pfcScatto (l'epoca
            // della sveglia: la soglia della conferma senza barra) e
            // pfcFinestra (indice, solo per il rapporto), quindi l'intent
            // nasce DENTRO il loop (un intent per finestra, stessa azione,
            // requestCode hash+i: FLAG_UPDATE_CURRENT li rimpiazza, mai
            // duplicarli).
            val base = quandoMs.toLong()
            val scatto = scattoMs.toLong()
            var armate = 0
            for (i in ConfermaAllarmeReceiver.FINESTRE_OFFSET_MS.indices) {
                val intent = Intent(reactContext, ConfermaAllarmeReceiver::class.java)
                    .putExtra(ConfermaAllarmeReceiver.EXTRA_CODICE, codice)
                    .putExtra(ConfermaAllarmeReceiver.EXTRA_TITOLO, titolo)
                    .putExtra(ConfermaAllarmeReceiver.EXTRA_TESTO, testo)
                    .putExtra(ConfermaAllarmeReceiver.EXTRA_GIORNO, giorno)
                    .putExtra(ConfermaAllarmeReceiver.EXTRA_URL, url)
                    .putExtra(ConfermaAllarmeReceiver.EXTRA_COOKIE, cookie)
                    .putExtra(ConfermaAllarmeReceiver.EXTRA_CORPO, corpo)
                    .putExtra(ConfermaAllarmeReceiver.EXTRA_SCATTO, scatto)
                    .putExtra(ConfermaAllarmeReceiver.EXTRA_FINESTRA, i)
                val pi = PendingIntent.getBroadcast(
                    reactContext,
                    codice.hashCode() + i,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                val quando = base + ConfermaAllarmeReceiver.FINESTRE_OFFSET_MS[i]
                val armata = try {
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
                if (armata) armate++
            }
            val ok = armate > 0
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
                // v4.142: spegni TUTTE le finestre, non solo la prima.
                for (i in ConfermaAllarmeReceiver.FINESTRE_OFFSET_MS.indices) {
                    val pi = PendingIntent.getBroadcast(
                        reactContext,
                        codice.hashCode() + i,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                    )
                    try {
                        am.cancel(pi)
                    } catch (_: Exception) {
                    }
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

    /**
     * v4.143 — IL RAPPORTO DELLE FINESTRE: ultime righe scritte dal
     * receiver (data+ora, W1..W5, barra=si/no momento-passato, POST=esito).
     * null = nessun rapporto (o modulo assente): mai un errore (regola v3.4).
     */
    @ReactMethod
    fun rapportoConferma(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(
                ConfermaAllarmeReceiver.PREFS,
                Context.MODE_PRIVATE,
            )
            promise.resolve(prefs.getString(ConfermaAllarmeReceiver.RAPPORTO, null))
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
                        // v4.142: spegni TUTTE le finestre di ogni sveglia.
                        for (i in ConfermaAllarmeReceiver.FINESTRE_OFFSET_MS.indices) {
                            val pi = PendingIntent.getBroadcast(
                                reactContext,
                                codice.hashCode() + i,
                                intent,
                                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                            )
                            am.cancel(pi)
                        }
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
