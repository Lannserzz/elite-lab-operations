package id.elite.absensi

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Bundle
import android.print.PrintManager
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File
import java.io.IOException

private const val PORTAL_HOST = "eliteabsensi.vercel.app"
private const val PORTAL = "https://eliteabsensi.vercel.app"
private const val EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
private const val MAX_EXCEL_BYTES = 8 * 1024 * 1024

class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var progress: ProgressBar
    private lateinit var errorPanel: LinearLayout
    private lateinit var errorMessage: TextView
    private var failedPortalUrl: String? = null
    private var cameraRequest: PermissionRequest? = null
    private var pendingExport: File? = null

    private val requestCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        val request = cameraRequest ?: return@registerForActivityResult
        cameraRequest = null
        if (allowed && isPortal(web.url?.let(Uri::parse))) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        } else {
            request.deny()
        }
    }

    private val saveWorkbook = registerForActivityResult(ActivityResultContracts.CreateDocument(EXCEL)) { uri ->
        val file = pendingExport ?: return@registerForActivityResult
        pendingExport = null
        if (uri == null) {
            file.delete()
            return@registerForActivityResult
        }
        try {
            val destination = contentResolver.openOutputStream(uri) ?: throw IOException()
            destination.use { output -> file.inputStream().use { it.copyTo(output) } }
            toast("Rekap Excel tersimpan.")
        } catch (_: IOException) {
            toast("Rekap Excel gagal disimpan. Coba lagi.")
        } catch (_: SecurityException) {
            toast("Lokasi penyimpanan tidak dapat diakses.")
        } finally {
            file.delete()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val background = Color.rgb(17, 24, 39)
        val root = FrameLayout(this).apply { setBackgroundColor(background) }
        val content = FrameLayout(this)
        root.addView(content, FrameLayout.LayoutParams(-1, -1))
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }

        web = WebView(this).apply {
            setBackgroundColor(Color.rgb(250, 248, 242))
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                builtInZoomControls = true
                displayZoomControls = false
            }
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(web, false)
        }
        content.addView(web, FrameLayout.LayoutParams(-1, -1))
        errorPanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            val padding = (24 * resources.displayMetrics.density).toInt()
            setPadding(padding, padding, padding, padding)
            setBackgroundColor(Color.rgb(250, 248, 242))
            errorMessage = TextView(context).apply {
                setText(R.string.portal_unavailable)
                textSize = 18f
                gravity = Gravity.CENTER
                setTextColor(background)
            }
            addView(errorMessage)
            addView(Button(context).apply {
                setText(R.string.portal_retry)
                setOnClickListener {
                    val retryUrl = failedPortalUrl ?: PORTAL
                    web.loadUrl(retryUrl)
                }
            })
            visibility = View.GONE
        }
        content.addView(errorPanel, FrameLayout.LayoutParams(-1, -1))
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        val progressHeight = (3 * resources.displayMetrics.density).toInt().coerceAtLeast(1)
        content.addView(progress, FrameLayout.LayoutParams(-1, progressHeight, Gravity.TOP))
        setContentView(root)
        ViewCompat.requestApplyInsets(root)

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame || isPortal(request.url)) return false
                val uri = request.url
                if (uri.scheme in listOf("https", "http", "mailto", "tel")) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: ActivityNotFoundException) {
                        toast("Tidak ada aplikasi untuk membuka tautan ini.")
                    }
                }
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                failedPortalUrl = null
                errorPanel.visibility = View.GONE
            }

            override fun onPageFinished(view: WebView, url: String) {
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame || !isPortal(request.url)) return
                val message = if (hasInternetConnection()) {
                    R.string.portal_unavailable
                } else {
                    R.string.portal_offline
                }
                showPortalError(request.url, message)
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                if (request.isForMainFrame && isPortal(request.url) && response.statusCode >= 500) {
                    showPortalError(request.url, R.string.portal_unavailable)
                }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
                progress.visibility = if (newProgress < 100) View.VISIBLE else View.GONE
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                val video = PermissionRequest.RESOURCE_VIDEO_CAPTURE
                if (!isPortal(request.origin) || !isPortal(web.url?.let(Uri::parse)) || video !in request.resources) {
                    request.deny()
                    return
                }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(arrayOf(video))
                } else if (cameraRequest != null) {
                    request.deny()
                } else {
                    cameraRequest = request
                    requestCamera.launch(Manifest.permission.CAMERA)
                }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (cameraRequest === request) cameraRequest = null
            }
        }
        installPortalActions()
        web.setDownloadListener { _, _, _, _, _ ->
            toast("Perbarui Android System WebView jika rekap Excel tidak dapat disimpan.")
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })

        pendingExport = savedInstanceState?.getString("exportFile")?.let { File(cacheDir, it) }
        val history = savedInstanceState?.getBundle("webHistory")
        if (history == null || web.restoreState(history) == null) web.loadUrl(PORTAL)
    }

    private fun hasInternetConnection(): Boolean {
        val connectivity = getSystemService(ConnectivityManager::class.java)
        val network = connectivity.activeNetwork ?: return false
        val capabilities = connectivity.getNetworkCapabilities(network) ?: return false
        return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    private fun showPortalError(url: Uri, message: Int) {
        failedPortalUrl = url.toString()
        errorMessage.setText(message)
        errorPanel.visibility = View.VISIBLE
    }

    private fun installPortalActions() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        ) return

        WebViewCompat.addWebMessageListener(web, "ElitePortal", setOf(PORTAL)) { _, message, origin, mainFrame, _ ->
            val data = message.data
            if (!mainFrame || !isPortal(origin) || data == null || data.length > MAX_EXCEL_BYTES * 2) {
                return@addWebMessageListener
            }

            val action = runCatching { JSONObject(data) }.getOrNull() ?: return@addWebMessageListener
            when (action.optString("type")) {
                "excel" -> exportWorkbook(action)
                "print" -> {
                    val printManager = getSystemService(PrintManager::class.java)
                    printManager.print("Rekap ELITE", web.createPrintDocumentAdapter("Rekap ELITE"), null)
                }
                "exportFailed" -> toast("Rekap Excel gagal dibuat. Coba lagi.")
            }
        }
        val script = assets.open("portal.js").bufferedReader().use { it.readText() }
        WebViewCompat.addDocumentStartJavaScript(web, script, setOf(PORTAL))
    }

    private fun exportWorkbook(action: JSONObject) {
        if (pendingExport != null) return
        val filename = action.optString("filename")
        if (!Regex("""ELITE-Absensi-[0-9]{4}-[0-9]{2}-[0-9]{2}\.xlsx""").matches(filename)) return

        val file = try {
            val bytes = Base64.decode(action.optString("data"), Base64.DEFAULT)
            if (bytes.size !in 4..MAX_EXCEL_BYTES || bytes[0] != 80.toByte() || bytes[1] != 75.toByte()) {
                throw IOException()
            }
            File.createTempFile("elite-recap-", ".xlsx", cacheDir).apply { writeBytes(bytes) }
        } catch (_: IOException) {
            toast("Rekap Excel gagal disiapkan.")
            return
        } catch (_: IllegalArgumentException) {
            toast("Format rekap Excel tidak didukung.")
            return
        }

        pendingExport = file
        try {
            saveWorkbook.launch(filename)
        } catch (_: ActivityNotFoundException) {
            file.delete()
            pendingExport = null
            toast("Pemilih lokasi penyimpanan tidak tersedia.")
        }
    }

    private fun isPortal(uri: Uri?): Boolean =
        uri?.scheme == "https" && uri.host.equals(PORTAL_HOST, ignoreCase = true) && uri.port in listOf(-1, 443)

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onPause() {
        CookieManager.getInstance().flush()
        web.onPause()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        val history = Bundle()
        web.saveState(history)
        outState.putBundle("webHistory", history)
        outState.putString("exportFile", pendingExport?.name)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        cameraRequest?.deny()
        cameraRequest = null
        (web.parent as? FrameLayout)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }
}
