package ir.yadnameh.notes

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.print.PrintAttributes
import android.print.PrintManager
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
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

class NotaUpdateBridge(private val activity: MainActivity) {
  @Volatile
  private var pendingApkFile: File? = null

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

        pendingApkFile = outFile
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
        }
      }
    }.start()
  }

  fun resumePendingInstallIfPermitted() {
    val file = pendingApkFile ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && activity.packageManager.canRequestPackageInstalls()) {
      pendingApkFile = null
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

      pendingApkFile = null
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
    } catch (e: Exception) {
      Toast.makeText(
        activity,
        "خطا در اجرای نصاب اندروید: ${e.message}",
        Toast.LENGTH_LONG
      ).show()
    }
  }
}

class MainActivity : TauriActivity() {
  private var updateBridge: NotaUpdateBridge? = null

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

  override fun onResume() {
    super.onResume()
    updateBridge?.resumePendingInstallIfPermitted()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    val updater = NotaUpdateBridge(this)
    updateBridge = updater
    webView.addJavascriptInterface(NotaPrintBridge(this), "NotaAndroidPrint")
    webView.addJavascriptInterface(updater, "NotaAndroidUpdater")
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
