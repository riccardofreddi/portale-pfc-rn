package com.portalepfcrn

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * v4.130 — il pacchetto che porta "DiagnosticaNotifiche" (il modulo che
 * legge gli interruttori che solo Android conosce: Non disturbare, telefono
 * silenzioso, volume notifiche, batteria) nella lista dei moduli nativi.
 * Registrato in MainApplication.kt accanto ai pacchetti autolinked.
 */
class DiagnosticaNotifichePackage : ReactPackage {
    override fun createNativeModules(
        reactContext: ReactApplicationContext,
    ): List<NativeModule> = listOf(DiagnosticaNotificheModule(reactContext))

    override fun createViewManagers(
        reactContext: ReactApplicationContext,
    ): List<ViewManager<*, *>> = emptyList()
}
