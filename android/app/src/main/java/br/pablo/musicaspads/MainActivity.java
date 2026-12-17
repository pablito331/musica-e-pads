package br.pablo.musicaspads;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private static final int FILE_REQ = 1001;
    private static final int SAVE_REQ = 1002;
    private final Map<String, File> exportFiles = new ConcurrentHashMap<>();
    private final Map<String, String> exportMimes = new ConcurrentHashMap<>();
    private File pendingSaveFile;
    private String pendingImportJson = "";
    private final ExecutorService io = Executors.newFixedThreadPool(3);
    private final Map<String, Boolean> cancelled = new ConcurrentHashMap<>();

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        // Seed audios (assets) are read via fetch/XHR from file://
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        web.addJavascriptInterface(new DriveBridge(), "AndroidDrive");
        web.addJavascriptInterface(new ShareBridge(), "AndroidShare");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                // Arquivos baixados do Drive público ficam no armazenamento
                // interno e são servidos ao JS por esta URL virtual, sem CORS.
                if ("drivecache.local".equals(uri.getHost()) || "importcache.local".equals(uri.getHost())) {
                    String name = uri.getLastPathSegment();
                    if (name != null) {
                        File f = new File("importcache.local".equals(uri.getHost())
                                ? new File(getCacheDir(), "imports")
                                : new File(getFilesDir(), "drive-cache"), name);
                        if (f.isFile()) {
                            try {
                                String mime = name.endsWith(".json") ? "application/json"
                                        : name.endsWith(".opus") || name.endsWith(".ogg") ? "audio/ogg"
                                        : "application/octet-stream";
                                return new WebResourceResponse(mime, "utf-8", new FileInputStream(f));
                            } catch (Exception ignored) { }
                        }
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null,
                            new ByteArrayInputStream(new byte[0]));
                }
                return super.shouldInterceptRequest(view, request);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                String[] mimes = {"application/json", "audio/*", "application/octet-stream", "*/*"};
                intent.putExtra(Intent.EXTRA_MIME_TYPES, mimes);
                try {
                    startActivityForResult(Intent.createChooser(intent, "Selecione os arquivos"), FILE_REQ);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        handleIncomingIntent(getIntent());
        setContentView(web);
        if (saved != null) web.restoreState(saved);
        else web.loadUrl("file:///android_asset/index.html");
    }

    private void jsCallback(String fn, String id, boolean ok, String payload) {
        String script = "window." + fn + "&&window." + fn + "(" + JSONObject.quote(id) + "," + ok + ","
                + JSONObject.quote(payload == null ? "" : payload) + ")";
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(script, null); });
    }

    private void jsProgress(String id, long done, long total) {
        String script = "window.__driveProgress&&window.__driveProgress(" + JSONObject.quote(id) + "," + done + "," + total + ")";
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(script, null); });
    }

    private HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Android) MusicasEPads/1.4");
        return c;
    }

    private String friendlyError(Exception e, int code) {
        if (code == 401 || code == 403) return "O Drive recusou o acesso. Confira se a pasta está pública (qualquer pessoa com o link pode ver).";
        if (code == 404) return "Não achei esse arquivo ou pasta no Drive. Confira o link.";
        if (e instanceof java.net.UnknownHostException || e instanceof java.net.ConnectException
                || e instanceof java.net.SocketTimeoutException)
            return "Sem internet ou a conexão caiu. Confira a conexão e tente de novo.";
        return "Falhou a leitura do Drive: " + (e.getMessage() == null ? e.toString() : e.getMessage());
    }

    /** Ponte nativa para a pasta pública do Google Drive (sem login). */
    public class DriveBridge {
        @JavascriptInterface public void fetchText(String id, String url) {
            io.execute(() -> {
                int code = 0;
                try {
                    HttpURLConnection c = open(url);
                    code = c.getResponseCode();
                    InputStream in = code >= 200 && code < 300 ? c.getInputStream() : c.getErrorStream();
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384]; int n;
                    if (in != null) while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    String text = out.toString(StandardCharsets.UTF_8.name());
                    if (code < 200 || code >= 300) throw new Exception("HTTP " + code);
                    jsCallback("__driveCb", id, true, text);
                } catch (Exception e) {
                    jsCallback("__driveCb", id, false, friendlyError(e, code));
                }
            });
        }

        @JavascriptInterface public void download(String id, String url, String fileName) {
            cancelled.put(id, false);
            io.execute(() -> {
                int code = 0;
                String safe = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                File dir = new File(getFilesDir(), "drive-cache");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                File dest = new File(dir, safe);
                File tmp = new File(dir, safe + ".part");
                try {
                    HttpURLConnection c = open(url);
                    code = c.getResponseCode();
                    if (code < 200 || code >= 300) throw new Exception("HTTP " + code);
                    long total = c.getContentLengthLong();
                    long done = 0; long lastReport = 0;
                    try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                        byte[] buf = new byte[32768]; int n;
                        while ((n = in.read(buf)) > 0) {
                            if (Boolean.TRUE.equals(cancelled.get(id))) throw new Exception("__cancelado__");
                            out.write(buf, 0, n); done += n;
                            if (done - lastReport > 131072) { lastReport = done; jsProgress(id, done, total); }
                        }
                    }
                    if (dest.exists() && !dest.delete()) throw new Exception("Não consegui substituir o arquivo baixado.");
                    if (!tmp.renameTo(dest)) throw new Exception("Não consegui guardar o arquivo baixado.");
                    jsProgress(id, done, total > 0 ? total : done);
                    jsCallback("__driveCb", id, true, "https://drivecache.local/files/" + safe);
                } catch (Exception e) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                    if ("__cancelado__".equals(e.getMessage())) jsCallback("__driveCb", id, false, "__cancelado__");
                    else jsCallback("__driveCb", id, false, friendlyError(e, code));
                } finally {
                    cancelled.remove(id);
                }
            });
        }

        @JavascriptInterface public void cancel(String id) { cancelled.put(id, true); }
    }


    /** Ponte nativa para exportar preset: compartilhar ou salvar arquivo. */
    public class ShareBridge {
        @JavascriptInterface public void openUrl(String url) {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
            runOnUiThread(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
                catch (Exception ignored) { }
            });
        }

        @JavascriptInterface public void begin(String id, String fileName, String mime) {
            try {
                File dir = new File(getCacheDir(), "shared");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                String safe = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                File f = new File(dir, safe);
                try (FileOutputStream out = new FileOutputStream(f)) { /* trunca */ }
                exportFiles.put(id, f);
                exportMimes.put(id, mime == null ? "application/octet-stream" : mime);
            } catch (Exception ignored) { }
        }

        @JavascriptInterface public void append(String id, String base64) {
            File f = exportFiles.get(id);
            if (f == null) return;
            try (FileOutputStream out = new FileOutputStream(f, true)) {
                out.write(Base64.decode(base64, Base64.DEFAULT));
            } catch (Exception ignored) { }
        }

        @JavascriptInterface public void share(String id) {
            File f = exportFiles.remove(id);
            String mime = exportMimes.remove(id);
            if (f == null || !f.isFile()) return;
            runOnUiThread(() -> {
                Uri uri = Uri.parse("content://br.pablo.musicaspads.files/shared/" + Uri.encode(f.getName()));
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime == null ? "application/octet-stream" : mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_SUBJECT, f.getName());
                send.setClipData(ClipData.newRawUri(f.getName(), uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivity(Intent.createChooser(send, "Compartilhar preset"));
                } catch (Exception ignored) { }
            });
        }

        @JavascriptInterface public void save(String id) {
            File f = exportFiles.remove(id);
            String mime = exportMimes.remove(id);
            if (f == null || !f.isFile()) return;
            pendingSaveFile = f;
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(mime == null ? "application/octet-stream" : mime);
                intent.putExtra(Intent.EXTRA_TITLE, f.getName());
                try {
                    startActivityForResult(intent, SAVE_REQ);
                } catch (Exception ignored) { }
            });
        }

        /** Arquivo de preset aberto/compartilhado para o app (uma vez). */
        @JavascriptInterface public String takePending() {
            String json = pendingImportJson;
            pendingImportJson = "";
            return json;
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
        if (web != null) web.evaluateJavascript(
                "window.checkSharedPresetImport&&window.checkSharedPresetImport()", null);
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) uri = intent.getData();
        else if (Intent.ACTION_SEND.equals(action))
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null) return;
        try {
            String name = "preset.preset.json";
            try (Cursor c = getContentResolver().query(uri, null, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (i >= 0 && c.getString(i) != null) name = c.getString(i);
                }
            }
            File dir = new File(getCacheDir(), "imports");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
            File dest = new File(dir, safe);
            try (InputStream in = getContentResolver().openInputStream(uri);
                 FileOutputStream out = new FileOutputStream(dest)) {
                if (in == null) return;
                byte[] buf = new byte[32768]; int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            JSONObject info = new JSONObject();
            info.put("name", name);
            info.put("url", "https://importcache.local/files/" + safe);
            pendingImportJson = info.toString();
        } catch (Exception ignored) { }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == SAVE_REQ) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingSaveFile != null) {
                File src = pendingSaveFile;
                Uri dest = data.getData();
                io.execute(() -> {
                    try (InputStream in = new FileInputStream(src);
                         java.io.OutputStream out = getContentResolver().openOutputStream(dest)) {
                        if (out == null) return;
                        byte[] buf = new byte[32768]; int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    } catch (Exception ignored) { }
                });
            }
            pendingSaveFile = null;
            return;
        }
        if (requestCode != FILE_REQ || fileCallback == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                result = new Uri[n];
                for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(result);
        fileCallback = null;
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
