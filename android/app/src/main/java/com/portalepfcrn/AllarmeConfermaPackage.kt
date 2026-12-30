package com.portalepfcrn

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * v4.138 — il pacchetto che porta "AllarmeConferma" (il modulo che arma
 * il ping nativo delle 08:32: verifica della barra e conferma al server
 * anche a JavaScript morto e utente assente) nella lista dei moduli
 * nativi. Registrato in MainApplication.kt accanto ai pacchetti
 * autolinked, come DiagnosticaNotifichePackage (v4.130).
 */
class AllarmeConfermaPackage : ReactPackage {
    override fun createNativeModules(
        reactContext: ReactApplicationContext,
    ): List<NativeModule> = listOf(AllarmeConfermaModule(reactContext))

    override fun createViewManagers(
        reactContext: ReactApplicationContext,
    ): List<ViewManager<*, *>> = emptyList()
}
