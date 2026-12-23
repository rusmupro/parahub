package ru.parahub.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * PARAHUB for Android — a native WebView shell over the live production web app.
 * Web content is always loaded from https://parahub.ru, so site releases are
 * picked up without rebuilding the APK. Native code only handles permissions,
 * external links, back navigation, insets and the offline retry screen.
 */
public class MainActivity extends Activity {
    private static final String START_URL = "https://parahub.ru/app?from=android_app";
    private static final int PAPER = Color.rgb(243, 238, 227);
    private static final int INK = Color.rgb(17, 21, 19);
    private static final int REQ_MEDIA = 7001;
    private static final int REQ_FILE = 7002;

    private WebView webView;
    private FrameLayout root;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingPermissionRequest;
    private String[] pendingPermissionNames;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureWindow();

        root = new FrameLayout(this);
        root.setBackgroundColor(PAPER);
        root.setFitsSystemWindows(true);
        applyInsets(root);

        webView = new WebView(this);
        webView.setBackgroundColor(PAPER);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        configureWebView();
        webView.setWebViewClient(new ParahubWebViewClient());
        webView.setWebChromeClient(new ParahubChromeClient());
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) -> openExternal(Uri.parse(url)));

        Uri incoming = getIntent() != null ? getIntent().getData() : null;
        String target = START_URL;
        if (incoming != null && incoming.getHost() != null && incoming.getHost().endsWith("parahub.ru")) {
            target = incoming.toString();
        }
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(target);
        }
    }

    private void configureWindow() {
        Window window = getWindow();
        window.setStatusBarColor(PAPER);
        window.setNavigationBarColor(PAPER);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Keep the web content out from under system bars, including on Android 15.
            window.setDecorFitsSystemWindows(true);
        }
        int flags = 0;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        if (flags != 0) window.getDecorView().setSystemUiVisibility(flags);
    }

    private void applyInsets(FrameLayout view) {
        view.setOnApplyWindowInsetsListener((target, insets) -> {
            int left = 0, top = 0, right = 0, bottom = 0;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                left = bars.left; top = bars.top; right = bars.right; bottom = bars.bottom;
            } else {
                left = insets.getSystemWindowInsetLeft();
                top = insets.getSystemWindowInsetTop();
                right = insets.getSystemWindowInsetRight();
                bottom = insets.getSystemWindowInsetBottom();
            }
            target.setPadding(left, top, right, bottom);
            return insets;
        });
    }

    @SuppressWarnings("deprecation")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setUserAgentString(settings.getUserAgentString() + " PARAHUBAndroid/1.0");
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, false);
    }

    private static final String[] AUTH_SUFFIXES = {
            ".yandex.ru", ".yandex.com", ".vk.com", ".vk.ru", ".vk.me", ".mail.ru"
    };

    private boolean isInternal(Uri uri) {
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        if (host.equals("parahub.ru") || host.endsWith(".parahub.ru")) return true;
        for (String suffix : AUTH_SUFFIXES) {
            if (host.equals(suffix.substring(1)) || host.endsWith(suffix)) return true;
        }
        return false;
    }

    private class ParahubWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return handleUri(request.getUrl());
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return handleUri(Uri.parse(url));
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                showOffline(error.getDescription() == null ? "Нет соединения" : error.getDescription().toString());
            }
        }

        @SuppressWarnings("deprecation")
        @Override
        public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) showOffline(description);
        }
    }

    private boolean handleUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (scheme.equals("http") || scheme.equals("https")) {
            if (isInternal(uri)) return false;
            openExternal(uri);
            return true;
        }
        if (scheme.equals("intent")) {
            try {
                Intent intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                intent.setComponent(null);
                startActivity(intent);
            } catch (Exception ignored) {
                Toast.makeText(this, "Не удалось открыть приложение", Toast.LENGTH_SHORT).show();
            }
            return true;
        }
        openExternal(uri);
        return true;
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, "Приложение для этой ссылки не найдено", Toast.LENGTH_SHORT).show();
        }
    }

    private void showOffline(String reason) {
        String html = "<!doctype html><html lang='ru'><head><meta charset='utf-8'>"
                + "<meta name='viewport' content='width=device-width,initial-scale=1'><title>Нет сети — PARAHUB</title>"
                + "<style>body{margin:0;display:grid;min-height:100vh;place-items:center;background:#f3eee3;color:#111513;"
                + "font:600 18px -apple-system,Segoe UI,sans-serif;padding:32px;box-sizing:border-box;text-align:center}"
                + "a{display:inline-block;margin-top:22px;padding:14px 24px;border:2px solid #111513;border-radius:999px;"
                + "background:#ffd34d;color:#111513;text-decoration:none;font-weight:800}</style></head><body><div>"
                + "<div style='font-size:56px'>Ой.</div><h1>Нет связи с PARAHUB</h1>"
                + "<p>Проверь интернет — и возвращайся в кадр.</p>"
                + "<a href='" + START_URL + "'>Повторить</a></div></body></html>";
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    private class ParahubChromeClient extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(() -> {
                String[] resources = request.getResources();
                List<String> wanted = new ArrayList<>();
                boolean needsCamera = false;
                boolean needsMic = false;
                for (String resource : resources) {
                    if (resource.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) needsCamera = true;
                    if (resource.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) needsMic = true;
                }
                if (needsCamera && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    wanted.add(Manifest.permission.CAMERA);
                }
                if (needsMic && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    wanted.add(Manifest.permission.RECORD_AUDIO);
                }
                if (wanted.isEmpty()) {
                    request.grant(resources);
                    return;
                }
                if (pendingPermissionRequest != null) pendingPermissionRequest.deny();
                pendingPermissionRequest = request;
                pendingPermissionNames = wanted.toArray(new String[0]);
                requestPermissions(pendingPermissionNames, REQ_MEDIA);
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                startActivityForResult(Intent.createChooser(intent, "Выбрать изображение"), REQ_FILE);
                return true;
            } catch (Exception error) {
                fileCallback = null;
                return false;
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_MEDIA) return;
        PermissionRequest request = pendingPermissionRequest;
        pendingPermissionRequest = null;
        pendingPermissionNames = null;
        if (request == null) return;
        boolean grantedAll = grantResults.length > 0;
        for (int result : grantResults) grantedAll &= result == PackageManager.PERMISSION_GRANTED;
        if (grantedAll) request.grant(request.getResources()); else request.deny();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE && fileCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            // Ask the PWA service worker to check for fresh web assets on return.
            webView.evaluateJavascript(
                    "(function(){try{if(navigator.serviceWorker&&navigator.serviceWorker.getRegistration){navigator.serviceWorker.getRegistration().then(function(r){if(r)r.update();});}}catch(e){}})()",
                    null);
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
