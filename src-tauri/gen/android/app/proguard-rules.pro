# Keep Tauri & Nota WebView JavascriptInterface bridges from R8 stripping/obfuscation
-keepclassmembers class ir.yadnameh.notes.NotaPrintBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class ir.yadnameh.notes.NotaFileBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class ir.yadnameh.notes.NotaUpdateBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes *Annotation*
