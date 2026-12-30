package com.portalepfcrn

import android.app.Notification
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.net.HttpURLConnection
import java.net.URL

/**
 * v4.138 — LA CONFERMA CHE NON HA BISOGNO DI NESSUNO.
 *
 * Perche' esiste: il caso reale del 30/12/2026. La sveglia delle 08:30
 * arriva PUNTUALE in barra, il telefono non apre l'app e non tocca
 * niente (il realme l'aveva killata di notte): nessun JavaScript vivo =
 * nessun segno EROGATO = nessuna conferma al server, e alle 10:05+
 * la push di riserva del server parte UGUALE: seconda notifica
 * davanti all'utente. Finora la conferma (allarme_locale_il) esisteva
 * SOLO a app aperta o al tocco dell'utente: il buco era esattamente
 * "la sveglia e' arrivata e l'utente non ha fatto niente", il caso
 * PIU' COMUNE di tutti.
 *
 * Come funziona (scatta a 08:32, due minuti dopo la sveglia, programmato
 * da AllarmeConfermaModule con AlarmManager esatto: stesso mondo delle
 * sveglie expo, sopravvive al processo killato):
 *   1. LA PROVA: legge la barra di Android (getActiveNotifications:
 *      solo le notifiche della nostra app) e cerca la sveglia per TITOLO
 *      E TESTO esatti (passati dal JavaScript all'armatura: stessa
 *      copia del testo v4.136). Se la notifica NON c'e' (allarme perso,
 *      Android l'ha scartata, utente l'ha svazzata nei due minuti) NON
 *      conferma niente: la riserva del server resta la rete di sicurezza
 *      (mai il silenzio, principio v4.118 intatto).
 *   2. IL SEGNO: scrive "scattato/<codice>" = giorno nei SharedPreferences:
 *     la prova locale che la sync JavaScript leggera' alla prima apertura
 *     (svegliaScattata) per non ripetere l'avviso neanche li'.
 *   3. LA CONFERMA: POST diretto all'endpoint allarme-confermato col
 *      cookie di sessione passato all'armatura (il session cookie v4.133
 *      dura 180 giorni rinnovati a ogni apertura: all'armatura e' fresco).
 *      Rete giu' al momento dello scatto: il segno resta (l'app confermera'
 *      alla prima apertura), la push di riserva al peggio parte: mai il
 *      silenzio.
 *
 * Regole: NESSUN permesso nuovo, NESSUNA UI, NESSUN lavoro pesante
 * (timeout 4+4 secondi: il flag e' scritto PRIMA della chiamata, quindi
 * anche un ANR teorico non perderebbe la prova). Ogni errore e' ingoiato:
 * questo receiver NON puo' mai rompere la sveglia che gia' e' suonata.
 */
class ConfermaAllarmeReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        try {
            val codice = intent.getStringExtra(EXTRA_CODICE) ?: return
            val titolo = intent.getStringExtra(EXTRA_TITOLO) ?: return
            val testo = intent.getStringExtra(EXTRA_TESTO) ?: return
            val giorno = intent.getStringExtra(EXTRA_GIORNO) ?: return
            val url = intent.getStringExtra(EXTRA_URL) ?: return
            val cookie = intent.getStringExtra(EXTRA_COOKIE)
            val corpo = intent.getStringExtra(EXTRA_CORPO) ?: return

            val nm = context.getSystemService(NotificationManager::class.java)
                ?: return

            // 1) LA PROVA: la sveglia e' DAVVERO in barra (titolo E testo
            //    esatti, per non confonderla con un'altra scadenza o con
            //    una push del server)?
            var presente = false
            try {
                for (sbn in nm.activeNotifications) {
                    val t = sbn.notification.extras.getCharSequence(Notification.EXTRA_TITLE)
                        ?: continue
                    val x = sbn.notification.extras.getCharSequence(Notification.EXTRA_TEXT)
                    if (t.toString() == titolo && x?.toString() == testo) {
                        presente = true
                        break
                    }
                }
            } catch (_: Exception) {
                // barra non leggibile: senza prova non si conferma
                return
            }
            if (!presente) return

            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

            // 2) IL SEGNO: prima della rete, cosi' la prova non si perde mai.
            try {
                prefs.edit().putString("scattato/$codice", giorno).apply()
            } catch (_: Exception) {
            }

            // 3) LA CONFERMA: al server, direttamente da qui (JavaScript e'
            //    morto e nessun utente ha toccato niente).
            var conn: HttpURLConnection? = null
            try {
                conn = URL(url).openConnection() as HttpURLConnection
                conn.requestMethod = "POST"
                conn.connectTimeout = 4000
                conn.readTimeout = 4000
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.setRequestProperty("Accept", "application/json")
                if (!cookie.isNullOrEmpty()) {
                    conn.setRequestProperty("Cookie", cookie)
                }
                conn.outputStream.use { out ->
                    out.write(corpo.toByteArray(Charsets.UTF_8))
                }
                val esito = conn.responseCode
                if (esito in 200..299) {
                    try {
                        prefs.edit().putString("confermato/$codice", giorno).apply()
                    } catch (_: Exception) {
                    }
                }
            } catch (_: Exception) {
                // rete giu' o sessione scaduta: il segno "scattato" resta e
                // l'app confermera' alla prima apertura; la riserva del
                // server al peggio parte (al peggio un doppione, MAI il
                // silenzio: principio v4.118 intatto).
            } finally {
                conn?.disconnect()
            }
        } catch (_: Exception) {
            // qualunque cosa: questo receiver non puo' mai lanciare
        }
    }

    companion object {
        const val PREFS = "pfc-conferma-allarmi"
        const val EXTRA_CODICE = "pfcCodice"
        const val EXTRA_TITOLO = "pfcTitolo"
        const val EXTRA_TESTO = "pfcTesto"
        const val EXTRA_GIORNO = "pfcGiorno"
        const val EXTRA_URL = "pfcUrl"
        const val EXTRA_COOKIE = "pfcCookie"
        const val EXTRA_CORPO = "pfcCorpo"
    }
}
