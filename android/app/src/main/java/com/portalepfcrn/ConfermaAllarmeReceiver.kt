package com.portalepfcrn

import android.app.Notification
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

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
 * Come funziona (scatta alle finestre programmate da AllarmeConfermaModule
 * con AlarmManager esatto: stesso mondo delle sveglie expo, sopravvive al
 * processo killato):
 *   1. LA PROVA: legge la barra di Android (getActiveNotifications:
 *      solo le notifiche della nostra app) e cerca la sveglia per TITOLO
 *      E TESTO esatti (passati dal JavaScript all'armatura: stessa
 *      copia del testo v4.136).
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
 *
 * v4.142 — DUE INDURIMENTI (caso reale 01/01/2027: sveglia arrivata e
 * suonata ma conferma mai partita, riserva alle ~10:20 come seconda
 * notifica):
 *   1. SE IL LAVORO E' GIA' FATTO, ESCE SUBITO: se "confermato/<codice>"
 *      porta gia' il giorno di oggi, il receiver non rifà barra né POST
 *      (con le CINQUE finestre di riprova del modulo, le successive
 *      diventano un'uscita a costo zero invece di chiamate doppie).
 *   2. LA PROVA SI VEDE DAVVERO: il confronto del corpo accetta sia
 *      EXTRA_TEXT sia EXTRA_BIG_TEXT (expo scrive lo stesso testo in
 *      entrambi: ExpoNotificationBuilder fa setContentText(text) E
 *      BigTextStyle().bigText(text); su alcune skin/Android il framework
 *      sposta il corpo lungo in BIG_TEXT lasciando EXTRA_TEXT corto o
 *      nullo). Titolo sempre ESATTO, corpo ESATTO su una delle due chiavi:
 *      mai confondere la sveglia con un'altra scadenza o una push.
 *
 * v4.143 — LA CONFERMA NON DIPENDE PIU' DALLA BARRA (caso reale
 * 02/01/2027: sveglia arrivata e suonata alle 08:30, riserva del server
 * partita lo stesso alle ~10:20 NONOSTANTE le cinque finestre della
 * v4.142). PERCHE': tutte e cinque le finestre richiedevano che la
 * notifica fosse ANCORA in barra al momento del controllo; l'utente che
 * svazza la sveglia nei primi 45 secondi (il gesto piu' naturale del
 * mondo: e' una sveglia) la faceva sparire PRIMA della prima finestra e
 * TUTTE le successive trovavano la barra vuota: nessuna prova, riserva
 * alle 10:15. MA svazzare la notifica e' DI PER SE' la prova che l'utente
 * l'aveva: e' scattata, ha suonato, lui l'ha guardata e tolta. DA OGGI:
 * se la barra non ha la sveglia MA il momento della sveglia (EXTRA_SCATTO,
 * passato dall'armatura) e' GIA' PASSATO, la conferma parte LO STESSO:
 * una sveglia ARMATA dal nostro modulo il cui momento e' passato e' una
 * sveglia erogata (dopo la v4.140 i canali sono garantiti col suono a
 * ogni install e a ogni processo: il caso "scattata e mai comparsa" e'
 * chiuso per costruzione). Il filo di sicurezza resta INTERO per i casi
 * veri: finestre MAI armate (app non aperta da giorni, sync mai riuscita)
 * = receiver che NON scatta = nessuna conferma = la riserva parla
 * (principio v4.118 intatto); allarmi esatti mangiati dalla skin =
 * le finestre si mangiano anche loro = la riserva parla. Cambia SOLO il
 * caso "utente ha svazzato / la skin ha promosso la notifica": da
 * SECONDA NOTIFICA a prova.
 *   IL RAPPORTO: ogni finestra che lavora scrive in SharedPreferences
 *   ("rapporto": ultime 10 righe) DATA+ORA, finestra (W1..W5), cosa ha
 *   visto (barra=si/no, momento-passato) e esito POST: leggibile col
 *   metodo rapportoConferma del modulo per capire SENZA indovinare.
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
            val scatto = intent.getLongExtra(EXTRA_SCATTO, 0L)
            val finestra = intent.getIntExtra(EXTRA_FINESTRA, -1)

            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

            // v4.142 — SE IL LAVORO E' GIA' FATTO, ESCE SUBITO: una finestra
            // precedente ha gia' trovato la notifica e portato la prova al
            // server (2xx). Le riprove successive non rifanno ne' barra ne'
            // rete.
            try {
                if (prefs.getString("confermato/$codice", null) == giorno) return
            } catch (_: Exception) {
            }

            val nm = context.getSystemService(NotificationManager::class.java)
                ?: return

            // 1) LA PROVA: la sveglia e' DAVVERO in barra (titolo ESATTO e
            //    corpo ESATTO su EXTRA_TEXT o EXTRA_BIG_TEXT: per non
            //    confonderla con un'altra scadenza o con una push del server)?
            var presente = false
            try {
                for (sbn in nm.activeNotifications) {
                    val t = sbn.notification.extras.getCharSequence(Notification.EXTRA_TITLE)
                        ?: continue
                    val x = sbn.notification.extras.getCharSequence(Notification.EXTRA_TEXT)
                    val big = sbn.notification.extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
                    if (
                        t.toString() == titolo &&
                        (x?.toString() == testo || big?.toString() == testo)
                    ) {
                        presente = true
                        break
                    }
                }
            } catch (_: Exception) {
                // v4.143: barra non leggibile NON e' piu' il silenzio:
                // presente resta false e decide il momento (sotto).
            }

            // v4.143 — LA DECISIONE: la barra basta (prova piena), ma se la
            // barra NON ce l'ha la sveglia conferma lo stesso QUANDO IL SUO
            // MOMENTO E' PASSATO (scatto = l'ora della sveglia, passato dal
            // JS all'armatura con EXTRA_SCATTO): una sveglia armata dal
            // nostro modulo il cui momento e' passato e' stata erogata; la
            // barra vuota dopo il suo momento e' l'utente che l'ha svazzata
            // o la skin che l'ha mossa, non la mancanza dell'avviso. Se il
            // momento NON e' ancora passato (orologi strani, copie vecchie
            // senza EXTRA_SCATTO: scatto=0) resta il comportamento v4.142:
            // senza barra nessuna conferma.
            val momentoPassato = scatto > 0L && System.currentTimeMillis() >= scatto
            if (!presente && !momentoPassato) {
                registraRapporto(prefs, finestra, "barra=no momento=futuro: nessun-POST")
                return
            }
            val dove = if (presente) "barra=si" else "barra=no momento-passato"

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
                registraRapporto(prefs, finestra, dove + " POST=" + esito)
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
                // silenzio: principio v4.118 intatto). Le finestre
                // successive a +10/+30/+60 min RIPROVANO (v4.142).
                registraRapporto(prefs, finestra, dove + " POST=errore")
            } finally {
                conn?.disconnect()
            }
        } catch (_: Exception) {
            // qualunque cosa: questo receiver non puo' mai lanciare
        }
    }

    /**
     * v4.143 — IL RAPPORTO: una riga per finestra che lavora, ultime 10
     * conservate. Esito leggibile via rapportoConferma() del modulo nativo:
     * la diagnosi del mattino si LEGGE, non si indovina.
     */
    private fun registraRapporto(prefs: SharedPreferences, finestra: Int, esito: String) {
        try {
            val ora = SimpleDateFormat("dd/MM HH:mm:ss", Locale.ITALY).format(Date())
            val nome = if (finestra >= 0) "W" + (finestra + 1) else "W?"
            val vecchie = prefs.getString(RAPPORTO, null)
                ?.split('\n')
                ?.takeLast(9)
                ?: emptyList()
            prefs.edit()
                .putString(RAPPORTO, (vecchie + (ora + " " + nome + " " + esito)).joinToString("\n"))
                .apply()
        } catch (_: Exception) {
            // il rapporto e' una diagnostica: mai un errore al chiamante
        }
    }

    companion object {
        const val PREFS = "pfc-conferma-allarmi"
        const val RAPPORTO = "rapporto"
        const val EXTRA_CODICE = "pfcCodice"
        const val EXTRA_TITOLO = "pfcTitolo"
        const val EXTRA_TESTO = "pfcTesto"
        const val EXTRA_GIORNO = "pfcGiorno"
        const val EXTRA_URL = "pfcUrl"
        const val EXTRA_COOKIE = "pfcCookie"
        const val EXTRA_CORPO = "pfcCorpo"

        /**
         * v4.143 — IL MOMENTO DELLA SVEGLIA (epoch ms), passato dal modulo
         * all'armatura: e' la soglia che autorizza la conferma SENZA barra
         * (System.currentTimeMillis() >= scatto). EXTRA_FINESTRA (0..4) dice
         * QUALE finestra sta lavorando, solo per il rapporto.
         */
        const val EXTRA_SCATTO = "pfcScatto"
        const val EXTRA_FINESTRA = "pfcFinestra"

        /**
         * v4.142 — LE CINQUE FINESTRE DI CONFERMA, come OFFSET dal momento
         * base passato dal JavaScript (sveglia + 2 minuti). Il modulo arma
         * un allarme per OGNI offset (requestCode = hash(codice) + indice):
         * sveglia+45s, +2m, +10m, +30m, +60m. La +45s accorcia la finestra
         * di svaz (chi svazza dopo 45 secondi ha gia' la prova presa); le
         * riprove a +10m/+30m/+60m salvano il caso "POST morto in doze" e
         * "allarme perso" — il telefono a quell'ora e' gia' sveglio (l'utente
         * ha avuto la sveglia) e la rete respira. v4.143: con la conferma
         * al momento passato, la +45s prende ANCHE chi svazza nei primi 45
         * secondi (la barra vuota non e' piu' il silenzio).
         */
        val FINESTRE_OFFSET_MS = longArrayOf(
            -75_000L, // sveglia + 45 secondi
            0L,       // sveglia + 2 minuti (la finestra storica v4.138)
            480_000L, // sveglia + 10 minuti
            1_680_000L, // sveglia + 30 minuti
            3_480_000L, // sveglia + 60 minuti
        )
    }
}
