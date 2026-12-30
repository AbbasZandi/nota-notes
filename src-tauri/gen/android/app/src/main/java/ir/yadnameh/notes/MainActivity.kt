package ir.yadnameh.notes

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.Settings
import android.util.Base64
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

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

class NotaFileBridge(private val activity: MainActivity) {
  @JavascriptInterface
  fun saveFileBase64(fileName: String?, mimeType: String?, base64Data: String?, requestId: String?) {
    val safeName = if (fileName.isNullOrBlank()) "nota-backup.json" else fileName
    val safeMime = if (mimeType.isNullOrBlank()) "application/octet-stream" else mimeType
    val reqId = requestId ?: ""
    val data = base64Data ?: ""
    activity.runOnUiThread {
      activity.startSafCreateDocument(safeName, safeMime, data, reqId)
    }
  }
}

class NotaUpdateBridge(private val activity: MainActivity) {
  private val prefs by lazy {
    activity.getSharedPreferences("nota_updater_prefs", Context.MODE_PRIVATE)
  }

  @JavascriptInterface
  fun downloadAndInstallApk(apkUrl: String?, versionLabel: String?) {
    val cleanUrl = apkUrl?.trim() ?: return
    if (!cleanUrl.startsWith("https://") && !cleanUrl.startsWith("http://")) return

    activity.runOnUiThread {
      Toast.makeText(
        activity,
        "در حال دریافت خودکار نسخه جدید نوتا ${versionLabel ?: ""}...",
        Toast.LENGTH_SHORT
      ).show()
    }

    Thread {
      try {
        var currentUrl = cleanUrl
        var redirects = 0
        var conn: HttpURLConnection
        while (true) {
          conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15000
            readTimeout = 60000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "Nota-Android-Updater")
          }
          conn.connect()
          val code = conn.responseCode
          if (code in 300..399 && redirects < 6) {
            val loc = conn.getHeaderField("Location") ?: break
            conn.disconnect()
            currentUrl = loc
            redirects++
          } else {
            break
          }
        }

        if (conn.responseCode !in 200..299) {
          throw Exception("HTTP ${conn.responseCode}")
        }

        val updatesDir = File(activity.cacheDir, "updates")
        if (!updatesDir.exists()) updatesDir.mkdirs()
        val outFile = File(updatesDir, "nota-update.apk")

        conn.inputStream.use { input ->
          FileOutputStream(outFile).use { output ->
            val buf = ByteArray(16 * 1024)
            while (true) {
              val read = input.read(buf)
              if (read <= 0) break
              output.write(buf, 0, read)
            }
            output.flush()
          }
        }
        conn.disconnect()

        if (outFile.length() < 100_000L) {
          throw Exception("Incomplete APK")
        }

        prefs.edit().putString("pending_apk_path", outFile.absolutePath).apply()
        activity.runOnUiThread {
          launchPackageInstaller(outFile)
        }
      } catch (e: Exception) {
        activity.runOnUiThread {
          Toast.makeText(
            activity,
            "خطا در دریافت خودکار به‌روزرسانی: ${e.message}",
            Toast.LENGTH_LONG
          ).show()
          activity.notifyJsUpdateResult(false, e.message ?: "error")
        }
      }
    }.start()
  }

  fun resumePendingInstallIfPermitted() {
    val path = prefs.getString("pending_apk_path", null) ?: return
    val file = File(path)
    if (!file.exists()) {
      prefs.edit().remove("pending_apk_path").apply()
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && activity.packageManager.canRequestPackageInstalls()) {
      prefs.edit().remove("pending_apk_path").apply()
      launchPackageInstaller(file)
    }
  }

  private fun launchPackageInstaller(apkFile: File) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
        Toast.makeText(
          activity,
          "لطفاً مجوز نصب به‌روزرسانی نوتا را فعال کنید.",
          Toast.LENGTH_LONG
        ).show()
        val permIntent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${activity.packageName}")
        )
        activity.startActivity(permIntent)
        return
      }

      prefs.edit().remove("pending_apk_path").apply()
      val apkUri = FileProvider.getUriForFile(
        activity,
        "${activity.packageName}.fileprovider",
        apkFile
      )
      val installIntent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(apkUri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      activity.startActivity(installIntent)
      activity.notifyJsUpdateResult(true, "launched")
    } catch (e: Exception) {
      Toast.makeText(
        activity,
        "خطا در اجرای نصاب اندروید: ${e.message}",
        Toast.LENGTH_LONG
      ).show()
      activity.notifyJsUpdateResult(false, e.message ?: "error")
    }
  }
}

class MainActivity : TauriActivity() {
  companion object {
    private const val REQ_CREATE_DOCUMENT = 9401
  }

  private var updateBridge: NotaUpdateBridge? = null
  private var pendingSaveBase64: String? = null
  private var pendingSaveRequestId: String? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      window.attributes = window.attributes.apply {
        layoutInDisplayCutoutMode =
          WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
      }
    }
    @Suppress("DEPRECATION")
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    applyImmersiveFullscreen()

    val root = window.decorView.findViewById<android.view.View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
      // Keep Android system bars hidden (true fullscreen) while still lifting content above the soft keyboard (IME)
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      v.setPadding(0, 0, 0, ime.bottom)
      insets
    }
  }

  private fun applyImmersiveFullscreen() {
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.systemBarsBehavior =
      WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    controller.hide(WindowInsetsCompat.Type.systemBars())
  }

  override fun onResume() {
    super.onResume()
    applyImmersiveFullscreen()
    updateBridge?.resumePendingInstallIfPermitted()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      applyImmersiveFullscreen()
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.settings.builtInZoomControls = false
    webView.settings.displayZoomControls = false
    webView.settings.setSupportZoom(false)
    val updater = NotaUpdateBridge(this)
    updateBridge = updater
    webView.addJavascriptInterface(NotaPrintBridge(this), "NotaAndroidPrint")
    webView.addJavascriptInterface(NotaFileBridge(this), "NotaAndroidFiles")
    webView.addJavascriptInterface(updater, "NotaAndroidUpdater")
  }

  fun startSafCreateDocument(fileName: String, mimeType: String, base64Data: String, requestId: String) {
    pendingSaveBase64 = base64Data
    pendingSaveRequestId = requestId
    try {
      val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = mimeType
        putExtra(Intent.EXTRA_TITLE, fileName)
      }
      @Suppress("DEPRECATION")
      startActivityForResult(intent, REQ_CREATE_DOCUMENT)
    } catch (e: Exception) {
      pendingSaveBase64 = null
      val req = pendingSaveRequestId ?: ""
      pendingSaveRequestId = null
      notifyJsSaveResult(req, false)
    }
  }

  @Suppress("DEPRECATION")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode == REQ_CREATE_DOCUMENT) {
      val reqId = pendingSaveRequestId ?: ""
      val b64 = pendingSaveBase64
      pendingSaveBase64 = null
      pendingSaveRequestId = null
      val uri = if (resultCode == Activity.RESULT_OK) data?.data else null
      if (uri == null || b64 == null) {
        notifyJsSaveResult(reqId, false)
        return
      }
      Thread {
        val ok = try {
          val bytes = Base64.decode(b64, Base64.DEFAULT)
          contentResolver.openOutputStream(uri)?.use { out ->
            out.write(bytes)
            out.flush()
          }
          true
        } catch (e: Exception) {
          runOnUiThread {
            Toast.makeText(this, "خطا در ذخیره فایل: ${e.message}", Toast.LENGTH_LONG).show()
          }
          false
        }
        runOnUiThread {
          notifyJsSaveResult(reqId, ok)
        }
      }.start()
    }
  }

  fun notifyJsSaveResult(requestId: String, ok: Boolean) {
    val webView = findWebView(window.decorView) ?: return
    val safeReq = requestId.replace("'", "")
    webView.evaluateJavascript(
      "window.dispatchEvent(new CustomEvent('nota:android-save-result',{detail:{requestId:'$safeReq',ok:$ok}}));",
      null
    )
  }

  fun notifyJsUpdateResult(ok: Boolean, status: String) {
    val webView = findWebView(window.decorView) ?: return
    val safeStatus = status.replace("'", "")
    webView.evaluateJavascript(
      "window.dispatchEvent(new CustomEvent('nota:android-update-result',{detail:{ok:$ok,status:'$safeStatus'}}));",
      null
    )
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
