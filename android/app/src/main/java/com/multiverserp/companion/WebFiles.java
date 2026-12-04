package com.multiverserp.companion;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Process;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.function.Predicate;

final class WebFiles {
    private static final int OPEN_DOCUMENT = 4101;
    private static final int SAVE_DOCUMENT = 4102;
    private static final int CHUNK_BYTES = 96 * 1024;

    private final Activity activity;
    private final WebView webView;
    private final Predicate<Uri> permitDownload;
    private final Consumer<String> report;
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private ValueCallback<Uri[]> fileChooser;
    private Download pendingDownload;
    private volatile boolean closed;

    private static final class Download {
        final Uri source;
        final String mime;
        final String title;
        final String userAgent;
        final String blobKey;
        long length;

        Download(Uri source, String mime, String title, String userAgent, String blobKey, long length) {
            this.source = source;
            this.mime = mime;
            this.title = title;
            this.userAgent = userAgent;
            this.blobKey = blobKey;
            this.length = length;
        }
    }

    WebFiles(Activity activity, WebView webView, Predicate<Uri> permitDownload, Consumer<String> report) {
        this.activity = activity;
        this.webView = webView;
        this.permitDownload = permitDownload;
        this.report = report;
    }

    boolean choose(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (closed || fileChooser != null || pendingDownload != null) {
            callback.onReceiveValue(null);
            return true;
        }
        int mode = params.getMode();
        if (mode != WebChromeClient.FileChooserParams.MODE_OPEN
                && mode != WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
            callback.onReceiveValue(null);
            report.accept("Choose files from the Android file picker.");
            return true;
        }
        Set<String> mimeTypes = new LinkedHashSet<>();
        for (String accepted : params.getAcceptTypes()) {
            for (String entry : accepted.split(",")) {
                String mime = entry.trim().toLowerCase(Locale.ROOT);
                if (mime.startsWith(".")) {
                    mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(mime.substring(1));
                }
                if (mime != null && mime.contains("/")) mimeTypes.add(mime);
            }
        }
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
                .setType(mimeTypes.size() == 1 ? mimeTypes.iterator().next() : "*/*");
        if (mimeTypes.size() > 1 && !mimeTypes.contains("*/*")) {
            picker.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes.toArray(new String[0]));
        }
        fileChooser = callback;
        try {
            activity.startActivityForResult(picker, OPEN_DOCUMENT);
        } catch (ActivityNotFoundException e) {
            fileChooser = null;
            callback.onReceiveValue(null);
            report.accept("Android could not open a file picker.");
        }
        return true;
    }

    void download(String url, String userAgent, String disposition, String mimeType, long size) {
        if (closed || url == null) return;
        if (pendingDownload != null || fileChooser != null) {
            report.accept("Finish the current file operation first.");
            return;
        }
        Uri source = Uri.parse(url);
        boolean blob = url.startsWith("blob:");
        Uri address = blob ? Uri.parse(url.substring(5)) : source;
        if (!webAddress(address) || !permitDownload.test(address)
                || (blob && !sameOrigin(address, Uri.parse(webView.getUrl() == null ? "" : webView.getUrl())))) {
            report.accept("This download isn’t from the connected Multiverse server.");
            return;
        }
        String mime = mimeType == null ? "" : mimeType.split(";", 2)[0].trim();
        if (!mime.matches("[A-Za-z0-9!#$&^_.+-]+/[A-Za-z0-9!#$&^_.+-]+")) {
            mime = "application/octet-stream";
        }
        String title = blob && (disposition == null || disposition.trim().isEmpty())
                ? defaultExportName(mime) : URLUtil.guessFileName(url, disposition, mime);
        Download download = new Download(source, mime, safeName(title), userAgent,
                blob ? "__multiverseExport_" + UUID.randomUUID().toString().replace("-", "") : null, size);
        pendingDownload = download;
        if (blob) prepareBlob(download);
        else chooseDestination(download);
    }

    private void prepareBlob(Download download) {
        String key = JSONObject.quote(download.blobKey);
        String source = JSONObject.quote(download.source.toString());
        // Fetch immediately because the page revokes its object URLs shortly after the click.
        // Retain the resulting Blob inside this page while Android's Save As picker is open.
        String script = "(()=>{const s={status:'pending'};window[" + key + "]=s;fetch(" + source
                + ").then(r=>r.blob()).then(b=>{s.blob=b;s.status=String(b.size);})"
                + ".catch(()=>{s.status='expired';});return true;})()";
        webView.evaluateJavascript(script, started -> {
            if (closed || pendingDownload != download) return;
            if (!"true".equals(started)) {
                finish(download, "Couldn’t open the export. Try again from the story menu.");
                return;
            }
            files.execute(() -> waitForBlob(download, key));
        });
    }

    private void waitForBlob(Download download, String key) {
        try {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(8);
            String status = "pending";
            while ("pending".equals(status) && System.nanoTime() < deadline) {
                status = readJavaScript("window[" + key + "]?.status ?? 'expired'");
                if ("pending".equals(status)) Thread.sleep(60);
            }
            download.length = Long.parseLong(status);
            if (download.length < 0 || download.length > 9_007_199_254_740_991L) throw new IOException("Invalid size");
            activity.runOnUiThread(() -> chooseDestination(download));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            activity.runOnUiThread(() -> finish(download, "Couldn’t open the export. Try again from the story menu."));
        }
    }

    private void chooseDestination(Download download) {
        if (closed || pendingDownload != download) return;
        Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                .setType(download.mime)
                .putExtra(Intent.EXTRA_TITLE, download.title);
        try {
            activity.startActivityForResult(save, SAVE_DOCUMENT);
        } catch (ActivityNotFoundException e) {
            finish(download, "Android could not open a Save As picker.");
        }
    }

    boolean onActivityResult(int request, int result, Intent data) {
        if (request == OPEN_DOCUMENT) {
            ValueCallback<Uri[]> callback = fileChooser;
            fileChooser = null;
            if (callback == null) return true;
            Set<Uri> uris = new LinkedHashSet<>();
            if (result == Activity.RESULT_OK && data != null) {
                Uri single = data.getData();
                if (grantedDocument(single, Intent.FLAG_GRANT_READ_URI_PERMISSION)) uris.add(single);
                ClipData clips = data.getClipData();
                if (clips != null) {
                    for (int i = 0; i < clips.getItemCount(); i++) {
                        Uri uri = clips.getItemAt(i).getUri();
                        if (grantedDocument(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)) uris.add(uri);
                    }
                }
            }
            callback.onReceiveValue(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
            return true;
        }
        if (request != SAVE_DOCUMENT) return false;
        Download download = pendingDownload;
        if (download == null || closed) return true;
        Uri destination = data == null ? null : data.getData();
        if (result != Activity.RESULT_OK) finish(download, null);
        else if (!grantedDocument(destination, Intent.FLAG_GRANT_WRITE_URI_PERMISSION)) {
            finish(download, "Android did not grant access to the selected destination.");
        } else {
            report.accept("Saving " + download.title + "…");
            files.execute(() -> save(download, destination));
        }
        return true;
    }

    private boolean grantedDocument(Uri uri, int flags) {
        if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null
                || uri.getAuthority().startsWith(activity.getPackageName())
                || !DocumentsContract.isDocumentUri(activity, uri)) return false;
        return activity.checkUriPermission(uri, Process.myPid(), Process.myUid(), flags)
                == PackageManager.PERMISSION_GRANTED;
    }

    private void save(Download download, Uri destination) {
        String message;
        try {
            if (download.blobKey == null) saveHttp(download, destination);
            else saveBlob(download, destination);
            message = "Saved " + download.title;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            message = "Save interrupted. The file may be incomplete.";
        } catch (Exception e) {
            message = "Couldn’t finish saving the file. The file may be incomplete.";
        }
        String result = message;
        activity.runOnUiThread(() -> finish(download, result));
    }

    private void saveHttp(Download download, Uri destination) throws Exception {
        URI address = new URI(download.source.toString());
        if (!download.source.getHost().equalsIgnoreCase(address.getHost()) || address.getUserInfo() != null) {
            throw new IOException("Invalid download address");
        }
        HttpURLConnection connection = (HttpURLConnection) address.toURL().openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(30_000);
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (download.userAgent != null) connection.setRequestProperty("User-Agent", download.userAgent);
            // Backup links carry their own one-use ticket. Never forward WebView cookies or API keys.
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                throw new IOException("Download did not return a file");
            }
            long expected = connection.getContentLengthLong();
            if (expected < 0 && download.length > 0) expected = download.length;
            long count = 0;
            try (InputStream input = connection.getInputStream(); OutputStream output = openOutput(destination)) {
                byte[] buffer = new byte[CHUNK_BYTES];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    if (closed || Thread.currentThread().isInterrupted()) throw new InterruptedException();
                    output.write(buffer, 0, read);
                    count += read;
                }
                if (expected >= 0 && count != expected) throw new IOException("Incomplete download");
            }
        } finally {
            connection.disconnect();
        }
    }

    private void saveBlob(Download download, Uri destination) throws Exception {
        String key = JSONObject.quote(download.blobKey);
        try (OutputStream output = openOutput(destination)) {
            for (long offset = 0; offset < download.length; offset += CHUNK_BYTES) {
                long end = Math.min(offset + CHUNK_BYTES, download.length);
                // FileReader's callback is asynchronous, so poll the completion of this small slice.
                String start = "(()=>{const s=window[" + key + "];if(!s?.blob)return false;"
                        + "s.chunk=null;const f=new FileReader();f.onload=()=>{s.chunk=String(f.result).split(',')[1];};"
                        + "f.onerror=()=>{s.chunk='!';};f.readAsDataURL(s.blob.slice(" + offset + "," + end + "));return true;})()";
                if (!"true".equals(evaluate(start))) throw new IOException("Export expired");
                String chunk = null;
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                while (chunk == null && System.nanoTime() < deadline) {
                    chunk = readJavaScript("window[" + key + "]?.chunk ?? null");
                    if (chunk == null) Thread.sleep(15);
                }
                if (chunk == null || chunk.length() > (CHUNK_BYTES * 4 / 3) + 4) throw new IOException("Invalid chunk");
                byte[] bytes = Base64.decode(chunk, Base64.DEFAULT);
                if (bytes.length != end - offset) throw new IOException("Incomplete export");
                output.write(bytes);
            }
        }
    }

    private OutputStream openOutput(Uri destination) throws IOException {
        OutputStream output = activity.getContentResolver().openOutputStream(destination, "w");
        if (output == null) throw new IOException("Storage is unavailable");
        return output;
    }

    private String readJavaScript(String script) throws Exception {
        String value = evaluate(script);
        if (value == null || "null".equals(value)) return null;
        Object decoded = new JSONTokener(value).nextValue();
        return decoded instanceof String ? (String) decoded : null;
    }

    private String evaluate(String script) throws Exception {
        CompletableFuture<String> result = new CompletableFuture<>();
        activity.runOnUiThread(() -> {
            if (closed) result.completeExceptionally(new IOException("App closed"));
            else webView.evaluateJavascript(script, result::complete);
        });
        return result.get(5, TimeUnit.SECONDS);
    }

    private void finish(Download download, String message) {
        if (closed || pendingDownload != download) return;
        pendingDownload = null;
        if (download.blobKey != null) {
            webView.evaluateJavascript("delete window[" + JSONObject.quote(download.blobKey) + "]", null);
        }
        if (message != null) report.accept(message);
    }

    private static boolean webAddress(Uri uri) {
        return uri.getHost() != null && uri.getUserInfo() == null
                && ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()));
    }

    private static boolean sameOrigin(Uri a, Uri b) {
        return webAddress(a) && webAddress(b) && a.getScheme().equalsIgnoreCase(b.getScheme())
                && a.getHost().equalsIgnoreCase(b.getHost()) && port(a) == port(b);
    }

    private static int port(Uri uri) {
        if (uri.getPort() >= 0) return uri.getPort();
        return "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
    }

    private static String defaultExportName(String mime) {
        String extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
        return "multiverse-export." + (extension == null ? "bin" : extension);
    }

    private static String safeName(String file) {
        String name = file.replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]", "_").trim();
        return name.isEmpty() ? "multiverse-download" : name.substring(0, Math.min(120, name.length()));
    }

    void close() {
        closed = true;
        files.shutdownNow();
        if (fileChooser != null) fileChooser.onReceiveValue(null);
        fileChooser = null;
        pendingDownload = null;
    }
}
