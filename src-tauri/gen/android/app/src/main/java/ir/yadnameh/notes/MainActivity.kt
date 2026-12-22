package ir.yadnameh.notes

import android.content.Context
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class NotaPrintBridge(private val activity: MainActivity) {
  @JavascriptInterface
  fun printPage(jobName: String?) {
    activity.runOnUiThread {
      val webView = activity.findWebView(activity.window.decorView) ?: return@runOnUiThread
      val printManager = activity.getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return@runOnUiThread
      val title = if (jobName.isNullOrBlank()) "Nota-Document" else jobName
      val adapter = webView.createPrintDocumentAdapter(title)
      printManager.print(title, adapter, PrintAttributes.Builder().build())
    }
  }
}

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    WindowCompat.setDecorFitsSystemWindows(window, true)
    @Suppress("DEPRECATION")
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    val root = window.decorView.findViewById<android.view.View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      insets
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(NotaPrintBridge(this), "NotaAndroidPrint")
  }

  fun findWebView(view: android.view.View): WebView? {
    if (view is WebView) return view
    if (view is android.view.ViewGroup) {
      for (i in 0 until view.childCount) {
        val found = findWebView(view.getChildAt(i))
        if (found != null) return found
      }
    }
    return null
  }
}
