package com.multiverserp.companion;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final String SETTINGS = "companion";
    private static final String SERVER_URL = "website_url";
    private static final String FULLSCREEN = "fullscreen";
    private static final String KEEP_AWAKE = "keep_awake";
    private static final String SETTINGS_LINK = "multiverse-rp://android/settings";
    private static final int BACKGROUND = 0xFF0B1322;
    private static final int SECONDARY_TEXT = 0xFFBBCDEA;

    private SharedPreferences preferences;
    private ServerAddress server;
    private LinearLayout root;
    private FrameLayout content;
    private LinearLayout statusPanel;
    private TextView status;
    private Button statusAction;
    private Button statusSettings;
    private Button fallbackSettings;
    private WebView webView;
    private String compactControlsScript;
    private WebFiles webFiles;
    private View videoSurface;
    private WebChromeClient.CustomViewCallback videoCallback;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        preferences = getSharedPreferences(SETTINGS, MODE_PRIVATE);
        String savedAddress = preferences.getString(SERVER_URL, "");
        if (!savedAddress.isEmpty()) {
            try { server = ServerAddress.parse(savedAddress); }
            catch (IllegalArgumentException ignored) { /* Let the settings form correct the URL. */ }
        }

        buildLayout();
        configureInsets();
        compactControlsScript = loadCompactControlsScript();
        makeWebView();
        setContentView(root);
        applyWindowSettings();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
        if (server == null) showStatus(R.string.setup_message, R.string.connect, this::showSettings);
        else loadServer();
    }

    private void buildLayout() {
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BACKGROUND);

        content = new FrameLayout(this);
        root.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        statusPanel = new LinearLayout(this);
        statusPanel.setOrientation(LinearLayout.VERTICAL);
        statusPanel.setGravity(Gravity.CENTER);
        statusPanel.setPadding(dp(24), dp(20), dp(24), dp(20));
        statusPanel.setBackgroundColor(BACKGROUND);
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(16);
        status.setGravity(Gravity.CENTER);
        statusPanel.addView(status, new LinearLayout.LayoutParams(-1, -2));
        statusAction = new Button(this);
        statusAction.setAllCaps(false);
        LinearLayout.LayoutParams action = new LinearLayout.LayoutParams(-2, -2);
        action.topMargin = dp(12);
        statusPanel.addView(statusAction, action);
        statusSettings = new Button(this, null, android.R.attr.borderlessButtonStyle);
        statusSettings.setText(R.string.app_settings);
        statusSettings.setAllCaps(false);
        statusSettings.setOnClickListener(view -> showSettings());
        statusPanel.addView(statusSettings, new LinearLayout.LayoutParams(-2, -2));
        content.addView(statusPanel, new FrameLayout.LayoutParams(-1, -1));

        // Keep settings reachable if an older page or a default Apache page has no settings drawer.
        fallbackSettings = new Button(this);
        fallbackSettings.setText(R.string.app_settings);
        fallbackSettings.setAllCaps(false);
        fallbackSettings.setVisibility(View.GONE);
        fallbackSettings.setOnClickListener(view -> showSettings());
        FrameLayout.LayoutParams fallback = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
        fallback.topMargin = dp(8);
        fallback.setMarginEnd(dp(8));
        content.addView(fallbackSettings, fallback);
    }

    private void configureInsets() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets frame = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(frame.left, frame.top, frame.right, Math.max(frame.bottom, ime.bottom));
                return new WindowInsets.Builder(insets)
                        .setInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                                | WindowInsets.Type.ime(), Insets.NONE).build();
            });
        }
    }

    private void makeWebView() {
        webView = new WebView(this);
        webView.setBackgroundColor(BACKGROUND);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        webFiles = new WebFiles(this, webView,
                uri -> server != null && server.permitsDownload(uri.toString()), this::report);
        WebView configuredView = webView;
        WebFiles configuredFiles = webFiles;
        webView.setDownloadListener((url, userAgent, disposition, type, bytes) -> {
            if (isTrustedPage(configuredView)) configuredFiles.download(url, userAgent, disposition, type, bytes);
        });
        webView.setWebViewClient(new CompanionClient(server));
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                return isTrustedPage(view) && webFiles.choose(callback, params);
            }

            @Override public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }

            @Override public void onShowCustomView(View view, CustomViewCallback callback) {
                if (videoSurface != null || !isTrustedPage(configuredView)) {
                    callback.onCustomViewHidden();
                    return;
                }
                videoSurface = view;
                videoCallback = callback;
                content.addView(view, new FrameLayout.LayoutParams(-1, -1));
                applyWindowSettings();
            }

            @Override public void onHideCustomView() { hideVideo(); }
        });
        content.addView(webView, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private boolean isTrustedPage(WebView view) {
        return view != null && view == webView && server != null && server.permitsPage(view.getUrl());
    }

    private final class CompanionClient extends WebViewClient {
        private final ServerAddress address;
        private boolean failed;
        private int pageGeneration;

        CompanionClient(ServerAddress address) { this.address = address; }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) return false;
            if (view != webView || server == null) return true;
            String url = request.getUrl().toString();
            if (SETTINGS_LINK.equals(url)) {
                if (request.hasGesture() && "GET".equals(request.getMethod()) && isTrustedPage(view)) showSettings();
                return true;
            }
            if (server.isBackupDownload(url)) {
                webFiles.download(url, view.getSettings().getUserAgentString(),
                        "attachment; filename=multiverse-full-backup.zip", "application/zip", -1);
                return true;
            }
            if (server.permitsPage(url)) return false;
            if (request.hasGesture() && ServerAddress.webUri(url) != null) openExternal(request.getUrl());
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            // shouldOverrideUrlLoading is not called for a top-level form POST.
            if (request.isForMainFrame() && (address == null || !address.permitsPage(request.getUrl().toString()))) {
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Outside configured site",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            return null;
        }

        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            if (view != webView) return;
            ++pageGeneration;
            if (server == null || !server.permitsPage(url)) {
                view.stopLoading();
                if (server != null) {
                    failed = true;
                    showStatus(R.string.outside_site, R.string.app_settings, MainActivity.this::showSettings);
                }
                return;
            }
            failed = false;
            showStatus(R.string.loading, 0, null);
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (view == webView && !failed && server != null && server.permitsPage(url)) {
                if (compactControlsScript != null && isTrustedPage(view)) {
                    view.evaluateJavascript(compactControlsScript, null);
                }
                statusPanel.setVisibility(View.GONE);
                int generation = pageGeneration;
                addSettingsLink(view, result -> {
                    if (generation == pageGeneration && !failed && isTrustedPage(view)) {
                        fallbackSettings.setVisibility("true".equals(result) ? View.GONE : View.VISIBLE);
                    }
                });
            }
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (view == webView && request.isForMainFrame()) showPageError();
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (view == webView && request.isForMainFrame() && response.getStatusCode() != 401) showPageError();
        }

        @Override public void onReceivedSslError(WebView view, android.webkit.SslErrorHandler handler,
                                                 android.net.http.SslError error) {
            handler.cancel();
            if (view == webView && server != null && server.permitsPage(error.getUrl())) showPageError();
        }

        private void showPageError() {
            failed = true;
            showStatus(R.string.unavailable, R.string.retry, MainActivity.this::loadServer);
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view == webView) {
                hideVideo();
                destroyWebView();
                makeWebView();
                showStatus(R.string.webview_problem, R.string.retry, MainActivity.this::loadServer);
            }
            return true;
        }
    }

    private String loadCompactControlsScript() {
        try (InputStreamReader reader = new InputStreamReader(
                getAssets().open("compact-controls.css"), StandardCharsets.UTF_8)) {
            StringBuilder css = new StringBuilder();
            char[] buffer = new char[2048];
            int count;
            while ((count = reader.read(buffer)) != -1) {
                css.append(buffer, 0, count);
            }
            return String.format(Locale.ROOT, """
                    (() => {
                        const id = 'multiverse-companion-compact-controls';
                        if (document.getElementById(id) || !document.querySelector('.studio-composer') ||
                            !document.querySelector('.mobile-bottom-nav')) return;
                        const sheet = document.createElement('style');
                        sheet.id = id;
                        sheet.textContent = %s;
                        document.head.appendChild(sheet);
                    })()
                    """, JSONObject.quote(css.toString()));
        } catch (IOException error) {
            Log.w("MultiverseRP", "Could not load compact Android controls", error);
            return null;
        }
    }

    private void addSettingsLink(WebView view, ValueCallback<String> complete) {
        String script = String.format(Locale.ROOT, """
                (() => {
                    const id = 'multiverse-android-app-settings';
                    if (document.getElementById(id)) return true;
                    const drawer = document.getElementById('workspace-panel');
                    const panel = drawer?.querySelector('#ai-panel > div')
                        ?? drawer?.querySelector('#drawer-content');
                    if (!panel) return false;
                    const row = document.createElement('div');
                    row.id = id;
                    const action = document.createElement('a');
                    action.href = %s;
                    action.textContent = %s;
                    action.className = 'setting-btn secondary';
                    action.style.display = 'inline-block';
                    row.append(action);
                    panel.prepend(row);
                    return true;
                })()
                """, JSONObject.quote(SETTINGS_LINK), JSONObject.quote(getString(R.string.app_settings)));
        view.evaluateJavascript(script, complete);
    }

    private void showSettings() {
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(24), dp(8), dp(24), dp(8));
        TextView label = new TextView(this);
        label.setText(R.string.server_url);
        form.addView(label);
        EditText address = new EditText(this);
        address.setId(View.generateViewId());
        label.setLabelFor(address.getId());
        address.setSingleLine(true);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setHint(R.string.server_url_example);
        if (server != null) address.setText(server.url());
        form.addView(address, new LinearLayout.LayoutParams(-1, -2));
        TextView help = new TextView(this);
        help.setText(R.string.server_help);
        help.setTextColor(SECONDARY_TEXT);
        help.setPadding(0, dp(4), 0, dp(12));
        form.addView(help);
        Switch fullscreen = addSwitch(form, R.string.fullscreen, FULLSCREEN);
        Switch awake = addSwitch(form, R.string.keep_awake, KEEP_AWAKE);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(form);
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle(R.string.app_settings).setView(scroll)
                .setNegativeButton(R.string.cancel, null).setPositiveButton(R.string.save_open, null).create();
        dialog.setOnShowListener(event -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            final ServerAddress selected;
            try {
                selected = ServerAddress.parse(address.getText().toString());
            } catch (ServerAddress.CleartextNotAllowed error) {
                address.setError(getString(R.string.address_requires_https));
                return;
            } catch (IllegalArgumentException error) {
                address.setError(getString(R.string.address_invalid));
                return;
            }
            Runnable save = () -> {
                boolean changed = server == null || !server.url().equals(selected.url());
                preferences.edit().putString(SERVER_URL, selected.url())
                        .putBoolean(FULLSCREEN, fullscreen.isChecked())
                        .putBoolean(KEEP_AWAKE, awake.isChecked()).apply();
                dialog.dismiss();
                if (changed) {
                    server = selected;
                    destroyWebView();
                    makeWebView();
                    loadServer();
                }
                applyWindowSettings();
            };
            if (server != null && !server.url().equals(selected.url())) {
                new AlertDialog.Builder(this).setTitle(R.string.change_site_title)
                        .setMessage(getString(R.string.change_site_message, selected.url()))
                        .setNegativeButton(R.string.cancel, null)
                        .setPositiveButton(R.string.open_site, (confirm, which) -> save.run()).show();
            } else save.run();
        }));
        dialog.show();
    }

    private Switch addSwitch(LinearLayout form, int label, String preference) {
        Switch control = new Switch(this);
        control.setText(label);
        control.setChecked(preferences.getBoolean(preference, false));
        control.setMinHeight(dp(48));
        form.addView(control, new LinearLayout.LayoutParams(-1, -2));
        return control;
    }

    private void loadServer() {
        if (server == null) { showSettings(); return; }
        showStatus(R.string.loading, 0, null);
        webView.loadUrl(server.url());
    }

    private void showStatus(int message, int action, Runnable run) {
        fallbackSettings.setVisibility(View.GONE);
        status.setText(message);
        statusAction.setVisibility(action == 0 ? View.GONE : View.VISIBLE);
        if (action != 0) statusAction.setText(action);
        statusAction.setOnClickListener(run == null ? null : view -> run.run());
        statusSettings.setVisibility(action == R.string.retry ? View.VISIBLE : View.GONE);
        statusPanel.setVisibility(View.VISIBLE);
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException error) {
            report(getString(R.string.external_browser_unavailable));
        }
    }

    private void applyWindowSettings() {
        if (preferences.getBoolean(KEEP_AWAKE, false)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        boolean immersive = videoSurface != null || preferences.getBoolean(FULLSCREEN, false);
        applySystemBars(immersive);
    }

    @SuppressWarnings("deprecation")
    private void applySystemBars(boolean immersive) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller == null) return;
            controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (immersive) controller.hide(WindowInsets.Type.systemBars());
            else controller.show(WindowInsets.Type.systemBars());
        } else {
            int flags = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
            getWindow().getDecorView().setSystemUiVisibility(immersive ? flags : 0);
        }
    }

    private void hideVideo() {
        if (videoSurface == null) return;
        content.removeView(videoSurface);
        videoSurface = null;
        WebChromeClient.CustomViewCallback callback = videoCallback;
        videoCallback = null;
        if (callback != null) callback.onCustomViewHidden();
        applyWindowSettings();
    }

    private void goBack() {
        if (videoSurface != null) { hideVideo(); return; }
        WebBackForwardList pages = webView.copyBackForwardList();
        if (server != null && pages.getCurrentIndex() > 0) {
            String previous = pages.getItemAtIndex(pages.getCurrentIndex() - 1).getUrl();
            if (server.permitsPage(previous)) { webView.goBack(); return; }
        }
        moveTaskToBack(true);
    }

    // Android 13 and later call the registered OnBackInvokedCallback.
    @Override @SuppressLint("GestureBackNavigation") @SuppressWarnings("deprecation")
    public void onBackPressed() { goBack(); }

    @Override @SuppressWarnings("deprecation") protected void onActivityResult(int request, int result, Intent data) {
        if (webFiles == null || !webFiles.onActivityResult(request, result, data)) {
            super.onActivityResult(request, result, data);
        }
    }

    private void destroyWebView() {
        if (webFiles != null) { webFiles.close(); webFiles = null; }
        if (webView == null) return;
        content.removeView(webView);
        webView.destroy();
        webView = null;
    }

    @Override protected void onDestroy() {
        hideVideo();
        destroyWebView();
        super.onDestroy();
    }

    private int dp(int units) { return Math.round(units * getResources().getDisplayMetrics().density); }

    private void report(String message) { Toast.makeText(this, message, Toast.LENGTH_LONG).show(); }
}
