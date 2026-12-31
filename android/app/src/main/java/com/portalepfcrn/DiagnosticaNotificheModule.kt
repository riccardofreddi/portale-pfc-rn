package com.portalepfcrn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableNativeMap

/**
 * v4.130 — IL MEDICO LEGGE ANCHE GLI INTERRUTTORI CHE SOLO ANDROID CONOSCE.
 *
 * Perche' esiste: il caso reale del 13/12 — la prova in Impostazioni dice
 * "push arrivata, mostrata dall'app" e il canale e' SANO (importanza alta,
 * suono presente, verificati da JavaScript in v4.129), il permesso e'
 * concesso, l'interruttore e' attivo... e la notifica NON si vede NE'
 * suona. Con la verifica in barra (v4.129, getPresentedNotificationsAsync
 * -> NotificationManager.getActiveNotifications) e' arrivata la conferma:
 * Android STESSO non ha la notifica nella lista attiva. Nessun codice JS
 * puo' leggere i motivi restanti: Non disturbare (filtro zen), telefono in
 * silenzioso/vibrazione, volume delle notifiche a zero, restrizioni di
 * batteria, filtri del produttore (Xiaomi/Huawei/Honor/Samsung).
 *
 * Questo modulo NON cambia niente: LEGGE e risponde al JavaScript. Il
 * rapporto della prova (SettingsModal) usa questi fatti per dire IN PAROLE
 * quale interruttore e' ancora chiuso, invece del generico "chiudi e
 * riapri l'app" che e' ormai dimostrato inutile.
 *
 * Cosa legge:
 * - filtroDnd/dndAttivo: NotificationManager.currentInterruptionFilter
 *   (ALL=0 tutto libero, PRIORITY=1 solo priorita', NONE=2 silenzio
 *   totale, ALARMS=3 solo sveglie, UNKNOWN=4 ignoto). Con DND attivo
 *   notify() riesce, il canale legge sano e l'avviso NON compare E NON
 *   suona: e' esattamente il quadro del cliente.
 * - notificheInPausa: NotificationManager.areNotificationsPaused (API 24+).
 * - ringer: AudioManager.ringerMode (0 silenzioso, 1 vibrazione, 2 normale).
 * - volumeNotifiche/volumeMassimo: getStreamVolume(STREAM_NOTIFICATION).
 * - batteriaProtetta: NOT PowerManager.isIgnoringBatteryOptimizations.
 * - fabbrica/modello: Build.MANUFACTURER/Build.MODEL (i filtri OEM hanno
 *   nomi diversi per produttore: la diagnosi puo' nominarli).
 * - canale*: lettura NATIVA del canale "pfc-alerts-v3" (importanza e suono
 *   reali di Android, seconda opinione sulla lettura di expo).
 *
 * notificaPresente(titolo): seconda opinione nativa sulla ricerca in barra
 * (stesso giro di expo ma con i extras grezzi di Android: se expo dice
 * assente e qui presente, la colpa e' della lettura; se assente anche
 * qui, Android l'ha davvero scartata).
 *
 * Novita' v4.131 — IL MEDICO NON SOLO LEGGE, APRE ANCHE LA STRADA: il
 * caso reale del 14/12 (realme RMX3363) ha provato che il giro FCM e'
 * a posto (push arrivata e mostrata alle 22:24, canale sano, DND spento,
 * volume presente) e resta UN solo interruttore chiuso: batteria con
 * restrizioni — che realme riattiva a OGNI reinstallazione/aggiornamento
 * dell'APK (ecco perche' "prima funzionava"). Cercare "Batteria" nei
 * menu e' la parte che l'utente non deve piu' fare: due nuovi metodi
 * APRONO la strada, senza mai cambiare nulla da soli:
 * - apriBatteria(): se l'app e' gia' senza restrizioni risolve "libera";
 *   altrimenti apre la FINESTRA UFFICIALE di Android
 *   (ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, richiede il permesso
 *   in manifest v4.131): decide SEMPRE il tocco dell'utente
 *   ("Consenti"). Se la skin non ha la finestra, fallback alla pagina
 *   dettagli dell'app (esito "dettagli"); mai piu' su, esito
 *   "impossibile".
 * - apriAvvioAutomatico(): prova le pagine "Avvio automatico" note dei
 *   produttori (ColorOS/realme UI, OPPO, MIUI, EMUI) e alla prima che
 *   parte si ferma (esito "aperto"); nessuna esiste -> pagina dettagli
 *   dell'app (esito "dettagli"); questi nomi cambiano a ogni versione
 *   di skin, il fallback e' LA via normale, non un caso raro.
 *
 * Regole del modulo:
 * - MAI eccezioni al ponte: ogni metodo prova/cattura e risponde sempre
 *   (o rifiuta: il lato JS ha il suo gate e digerisce anche l'assenza del
 *   modulo, su vecchie copie dell'app e su iOS resta semplicemente null).
 * - Letture sempre, DECISIONI mai: i due metodi nuovi aprono pagine e
 *   finestre di sistema; nessun interruttore cambia senza il tocco
 *   dell'utente su una finestra DI ANDROID.
 *
 * v4.140 — UNA SOLA SCRITTURA, su un canale CHE E' DELL'APP: ricrea-
 * CanaliSveglie (richiesto dal JavaScript col suo gate). E' lo stesso
 * gesto che MainActivity.kt compie a ogni processo, qui chiamabile a
 * JS vivo: cancella e ricrea "pfc-alerts-v4" col suono ESPLICITO del
 * telefono e, se manca, crea "pfc-alerts-v3" sano. Perche' NATIVO:
 * le create di expo senza il campo sound nascono MUTE (e Android
 * congela: il caso 31/12/2026 — la ricreazione JS della v4.138 aveva
 * lasciato il canale senza suono e, cancellando v3, aveva lasciato le
 * sveglie armate puntate a un canale che non esisteva piu'). Il canale
 * v3 NON viene MAI cancellato qui: e' la rete delle sveglie orfane.
 */
class DiagnosticaNotificheModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "DiagnosticaNotifiche"

    @ReactMethod
    fun statoSistema(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager

            val filtro = try {
                nm.currentInterruptionFilter
            } catch (e: Exception) {
                NotificationManager.INTERRUPTION_FILTER_UNKNOWN
            }
            val dndAttivo =
                filtro == NotificationManager.INTERRUPTION_FILTER_PRIORITY ||
                    filtro == NotificationManager.INTERRUPTION_FILTER_NONE ||
                    filtro == NotificationManager.INTERRUPTION_FILTER_ALARMS

            val mappa = WritableNativeMap().apply {
                putInt("filtroDnd", filtro)
                putBoolean("dndAttivo", dndAttivo)
                putBoolean(
                    "notificheInPausa",
                    try {
                        nm.areNotificationsPaused()
                    } catch (e: Exception) {
                        false
                    },
                )
                putInt(
                    "ringer",
                    try {
                        am.ringerMode
                    } catch (e: Exception) {
                        -1
                    },
                )
                putInt(
                    "volumeNotifiche",
                    try {
                        am.getStreamVolume(AudioManager.STREAM_NOTIFICATION)
                    } catch (e: Exception) {
                        -1
                    },
                )
                putInt(
                    "volumeMassimo",
                    try {
                        am.getStreamMaxVolume(AudioManager.STREAM_NOTIFICATION)
                    } catch (e: Exception) {
                        -1
                    },
                )
                putBoolean(
                    "batteriaProtetta",
                    try {
                        !pm.isIgnoringBatteryOptimizations(ctx.packageName)
                    } catch (e: Exception) {
                        false
                    },
                )
                putString("fabbrica", Build.MANUFACTURER ?: "")
                putString("modello", Build.MODEL ?: "")

                // Lettura NATIVA del canale degli avvisi (seconda opinione
                // sulla lettura di expo; API 26+: sotto, campi null).
                // v4.138: il canale delle sveglie ora e' "pfc-alerts-v4".
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    val canale = nm.getNotificationChannel("pfc-alerts-v4")
                    putBoolean("canaleEsiste", canale != null)
                    putInt(
                        "canaleImportanza",
                        canale?.importance ?: NotificationManager.IMPORTANCE_NONE,
                    )
                    putBoolean("canaleSuono", canale?.sound != null)
                } else {
                    putBoolean("canaleEsiste", false)
                    putInt("canaleImportanza", NotificationManager.IMPORTANCE_NONE)
                    putBoolean("canaleSuono", false)
                }
            }
            promise.resolve(mappa)
        } catch (e: Exception) {
            promise.reject("ERR_STATO_SISTEMA", e.message, e)
        }
    }

    @ReactMethod
    fun notificaPresente(titolo: String, promise: Promise) {
        try {
            val nm = reactApplicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val cercato = titolo.trim()
            if (cercato.isEmpty()) {
                promise.resolve(false)
                return
            }
            var trovata = false
            for (sbn in nm.activeNotifications) {
                val t = try {
                    sbn.notification.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
                } catch (e: Exception) {
                    null
                }
                if (t != null && t.trim() == cercato) {
                    trovata = true
                    break
                }
            }
            promise.resolve(trovata)
        } catch (e: Exception) {
            promise.reject("ERR_NOTIFICA_PRESENTE", e.message, e)
        }
    }

    /**
     * v4.131 — UN TOCCO per l'interruttore che il rapporto nomina.
     *
     * Risposte (stringhe semplici, il gate JS valida):
     * - "libera": PowerManager dice che l'app e' GIA' esclusa dall'ottimi-
     *   zzazione: niente finestra, il rapporto si aggiorna da solo.
     * - "richiesta": la finestra UFFICIALE di Android e' partita (decide
     *   il tocco dell'utente: "Consenti").
     * - "dettagli": la finestra non esiste su questa skin (ActivityNot-
     *   FoundException) -> aperta la pagina dettagli dell'app, dove la
     *   voce Batteria porta a "Senza restrizioni".
     * - "impossibile": nemmeno i dettagli partono (non dovrebbe accadere:
     *   e' la pagina che l'app stessa usa dal permesso v4.100).
     */
    @ReactMethod
    fun apriBatteria(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
            val giaLibera = try {
                pm.isIgnoringBatteryOptimizations(ctx.packageName)
            } catch (e: Exception) {
                false
            }
            if (giaLibera) {
                promise.resolve("libera")
                return
            }
            try {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                    .setData(Uri.parse("package:" + ctx.packageName))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                ctx.startActivity(intent)
                promise.resolve("richiesta")
                return
            } catch (e: Exception) {
                // Skin senza la finestra ufficiale: si scende al fallback.
            }
            try {
                val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                    .setData(Uri.parse("package:" + ctx.packageName))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                ctx.startActivity(intent)
                promise.resolve("dettagli")
            } catch (e: Exception) {
                promise.resolve("impossibile")
            }
        } catch (e: Exception) {
            promise.reject("ERR_APRI_BATTERIA", e.message, e)
        }
    }

    /**
     * v4.131 — La pagina "Avvio automatico" del produttore, dove l'inter-
     * ruttore che NESSUNA API legge si nasconde (il caso realme: Batteria
     * "Senza restrizioni" non basta se l'Avvio automatico resta chiuso).
     *
     * I nomi delle activity cambiano a ogni versione di skin: si prova la
     * lista nota e alla prima che PARTE si ferma ("aperto"); se nessuna
     * esiste (o sono state spostate) si apre la pagina dettagli dell'app
     * ("dettagli") — la via normale, non un caso raro. Mai errori.
     */
    @ReactMethod
    fun apriAvvioAutomatico(promise: Promise) {
        val candidati = listOf(
            ComponentName(
                "com.coloros.safecenter",
                "com.coloros.safecenter.permission.startup.StartupManagerActivity",
            ),
            ComponentName(
                "com.oppo.safe",
                "com.oppo.safe.permission.startup.StartupManagerActivity",
            ),
            ComponentName(
                "com.miui.securitycenter",
                "com.miui.permcenter.autostart.AutoStartManagementActivity",
            ),
            ComponentName(
                "com.huawei.systemmanager",
                "com.huawei.systemmanager.startupmgr.StartupMgrActivity",
            ),
        )
        for (nome in candidati) {
            try {
                val intent = Intent()
                    .setComponent(nome)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                reactApplicationContext.startActivity(intent)
                promise.resolve("aperto")
                return
            } catch (e: Exception) {
                // Questa skin non ha (o ha spostato) quella pagina: il prossimo.
            }
        }
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                .setData(Uri.parse("package:" + reactApplicationContext.packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactApplicationContext.startActivity(intent)
            promise.resolve("dettagli")
        } catch (e: Exception) {
            promise.resolve("impossibile")
        }
    }

    /**
     * v4.140 — LA RIPARAZIONE NATIVA DEI CANALI DELLE SVEGLIE.
     *
     * Chiamata dal JavaScript (gate diagnostica-notifiche.ts) in DUE punti:
     * preparaNotifiche quando la versione installata e' cambiata (aggiorna-
     * mento appena fatto: uno NON si fida, v4.131) e garantisciCanaleAvvisi
     * quando il canale letto risulta assente, spento o MUTO.
     *
     * Cosa fa (idempotente, senza UI, senza permessi):
     * - "pfc-alerts-v4": CANCELLATO E RICREATO con importanza alta, vibrazione,
     *   luce e suono ESPLICITO (RingtoneManager TYPE_NOTIFICATION, identico a
     *   MainActivity.kt e a CanaliRinnovatiReceiver.kt). Solo il nativo puo'
     *   scrivere il suono: la create di expo senza il campo sound nasce muta
     *   e Android congela (il caso reale del 31/12/2026: la ricreazione JS
     *   della v4.138 aveva sostituito il canale sano con uno muto).
     * - "pfc-alerts-v3": NON VIENE MAI CANCELLATO. Se manca viene CREATO sano
     *   (stesse impostazioni); se esiste resta com'e'. Motivo: le sveglie
     *   armate dalle versioni precedenti — o rimaste orfane di una
     *   sincronizzazione interrotta — puntano ancora a v3, e Android
     *   LASCIA CADERE IN SILENZIO le notifiche su un canale che non esiste
     *   (il caso reale del 31/12/2026: sveglia delle 08:30 mai comparsa).
     * - Nessun altro canale si tocca ("pfc-alerts-v2" resta intatto: le push
     *   del server a app chiusa lo usano).
     *
     * Risponde true se il giro e' arrivato in fondo, false su ogni problema
     * (regola del modulo: mai un errore al ponte; il JS gestisce false come
     * "fai la tua riparazione di riserva").
     */
    @ReactMethod
    fun ricreaCanaliSveglie(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                promise.resolve(false)
                return
            }
            val nm = reactApplicationContext
                .getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            if (nm == null) {
                promise.resolve(false)
                return
            }
            val suonoAvvisi =
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val attributiSuono = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()

            try {
                nm.deleteNotificationChannel("pfc-alerts-v4")
            } catch (_: Exception) {
            }
            nm.createNotificationChannel(
                NotificationChannel(
                    "pfc-alerts-v4",
                    "Avvisi e sveglie del telefono",
                    NotificationManager.IMPORTANCE_HIGH,
                ).apply {
                    description = "Sveglie delle scadenze (08:30) e avvisi mostrati dall'app"
                    enableVibration(true)
                    enableLights(true)
                    setSound(suonoAvvisi, attributiSuono)
                },
            )

            // v3: crea-se-assente, MAI cancella (la rete delle sveglie orfane).
            if (nm.getNotificationChannel("pfc-alerts-v3") == null) {
                nm.createNotificationChannel(
                    NotificationChannel(
                        "pfc-alerts-v3",
                        "Avvisi e sveglie del telefono",
                        NotificationManager.IMPORTANCE_HIGH,
                    ).apply {
                        description = "Sveglie delle scadenze (08:30) e avvisi mostrati dall'app"
                        enableVibration(true)
                        enableLights(true)
                        setSound(suonoAvvisi, attributiSuono)
                    },
                )
            }
            promise.resolve(true)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }
}
