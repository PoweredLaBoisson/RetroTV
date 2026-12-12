package cloud.tigrou.retrotv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Récepteur RetroTV en WebView plein écran.
 * Un appui long sur la page rouvre l'écran d'adresse du serveur.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "retrotv";
    private static final String KEY_SERVER = "server";
    private static final String DEFAULT_SERVER = "http://192.168.1.100:8099";

    private WebView web;
    private LinearLayout setup;
    private EditText input;
    private TextView setupError;
    private Button connectButton;
    private String base = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemBars();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        web = buildWebView();
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setup = buildSetup();
        setup.setVisibility(View.GONE);
        root.addView(setup, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);

        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        base = prefs.getString(KEY_SERVER, "");
        if (base.isEmpty()) {
            showSetup();
        } else {
            loadReceiver();
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView buildWebView() {
        WebView view = new WebView(this);
        view.setBackgroundColor(Color.BLACK);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        view.setVerticalScrollBarEnabled(false);
        view.setHorizontalScrollBarEnabled(false);
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);
        view.setFocusable(true);
        view.setFocusableInTouchMode(true);
        view.requestFocus();

        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return openExternally(request.getUrl());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return openExternally(Uri.parse(url));
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showOffline();
                }
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (setup != null && setup.getVisibility() != View.VISIBLE) v.requestFocus();
            }
        });
        view.setWebChromeClient(new WebChromeClient());
        view.setOnLongClickListener(v -> {
            showSetup();
            return true;
        });
        return view;
    }

    private LinearLayout buildSetup() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.rgb(14, 16, 20));
        int pad = dp(34);
        box.setPadding(pad, pad, pad, pad);

        TextView brand = new TextView(this);
        brand.setText("R.Net");
        brand.setTextColor(Color.WHITE);
        brand.setTextSize(40);
        brand.setGravity(Gravity.CENTER);
        box.addView(brand);

        TextView subtitle = new TextView(this);
        subtitle.setText("RÉCEPTEUR RETROTV");
        subtitle.setTextColor(Color.rgb(227, 6, 19));
        subtitle.setTextSize(12);
        subtitle.setLetterSpacing(0.18f);
        subtitle.setGravity(Gravity.CENTER);
        subtitle.setPadding(0, 0, 0, dp(28));
        box.addView(subtitle);

        TextView label = new TextView(this);
        label.setText("Adresse du serveur RetroTV");
        label.setTextColor(Color.rgb(180, 186, 196));
        label.setTextSize(13);
        box.addView(label);

        input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint(DEFAULT_SERVER);
        input.setTextColor(Color.WHITE);
        input.setHintTextColor(Color.rgb(110, 118, 130));
        input.setTextSize(16);
        input.setSelectAllOnFocus(true);
        input.setImeOptions(EditorInfo.IME_ACTION_GO);
        input.setPadding(dp(12), dp(10), dp(12), dp(10));
        input.setBackgroundColor(Color.rgb(26, 30, 38));
        input.setOnFocusChangeListener((v, hasFocus) ->
                v.setBackgroundColor(hasFocus ? Color.rgb(40, 48, 62) : Color.rgb(26, 30, 38)));
        input.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO) {
                connect();
                return true;
            }
            return false;
        });
        LinearLayout.LayoutParams inputParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        inputParams.topMargin = dp(6);
        box.addView(input, inputParams);

        setupError = new TextView(this);
        setupError.setTextColor(Color.rgb(255, 139, 139));
        setupError.setTextSize(12);
        setupError.setPadding(0, dp(8), 0, 0);
        box.addView(setupError);

        connectButton = new Button(this);
        connectButton.setText("Tester et se connecter");
        connectButton.setAllCaps(false);
        connectButton.setTextColor(Color.WHITE);
        connectButton.setBackgroundColor(Color.rgb(227, 6, 19));
        connectButton.setFocusable(true);
        connectButton.setFocusableInTouchMode(true);
        connectButton.setOnFocusChangeListener((v, hasFocus) ->
                v.setBackgroundColor(hasFocus ? Color.rgb(255, 54, 70) : Color.rgb(227, 6, 19)));
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        buttonParams.topMargin = dp(14);
        box.addView(connectButton, buttonParams);
        connectButton.setOnClickListener(v -> connect());

        TextView hint = new TextView(this);
        hint.setText("Le récepteur et la régie sont sur le même serveur. Pour rouvrir cet écran : maintenez Retour, appui long sur la page, ou touche Menu/Info.");
        hint.setTextColor(Color.rgb(120, 128, 140));
        hint.setTextSize(11);
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, dp(20), 0, 0);
        box.addView(hint);

        return box;
    }

    private void connect() {
        String value = input.getText().toString().trim();
        if (value.isEmpty()) {
            setupError.setText("Entrez l’adresse du serveur.");
            return;
        }
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "http://" + value;
        }
        while (value.endsWith("/")) {
            value = value.substring(0, value.length() - 1);
        }
        try {
            Uri uri = Uri.parse(value);
            if (uri.getHost() == null) throw new IllegalArgumentException("hôte manquant");
        } catch (Exception err) {
            setupError.setText("Adresse invalide. Exemple : " + DEFAULT_SERVER);
            return;
        }
        testServer(value);
    }

    /** Vérifie /api/state avant d'enregistrer l'adresse (utile sur Android TV). */
    private void testServer(String value) {
        setupError.setText("Test du serveur…");
        connectButton.setEnabled(false);
        new Thread(() -> {
            boolean ok = false;
            String detail = "";
            HttpURLConnection connection = null;
            try {
                URL url = new URL(value + "/api/state");
                connection = (HttpURLConnection) url.openConnection();
                connection.setConnectTimeout(5000);
                connection.setReadTimeout(5000);
                connection.setRequestMethod("GET");
                int code = connection.getResponseCode();
                ok = code >= 200 && code < 400;
                if (!ok) detail = "HTTP " + code;
                try (InputStream in = connection.getInputStream()) {
                    in.read();
                }
            } catch (Exception err) {
                detail = err.getMessage() == null ? "connexion refusée" : err.getMessage();
            } finally {
                if (connection != null) connection.disconnect();
            }
            final boolean success = ok;
            final String reason = detail;
            runOnUiThread(() -> {
                connectButton.setEnabled(true);
                if (!success) {
                    setupError.setText("Serveur RetroTV injoignable" + (reason.isEmpty() ? "." : " : " + reason)
                            + "\nVérifiez l’IP et le port 8099.");
                    return;
                }
                base = value;
                getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_SERVER, base).apply();
                setupError.setText("");
                hideSetup();
                loadReceiver();
            });
        }, "retrotv-server-test").start();
    }

    private void loadReceiver() {
        if (base.isEmpty()) return;
        web.loadUrl(base + "/?tv=1");
        web.requestFocus();
    }

    private boolean openExternally(Uri uri) {
        try {
            Uri root = Uri.parse(base);
            if (uri.getScheme() != null && uri.getScheme().equals(root.getScheme())
                    && uri.getHost() != null && uri.getHost().equals(root.getHost())
                    && uri.getPort() == root.getPort()) {
                return false;
            }
        } catch (Exception ignored) {
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
        }
        return true;
    }

    private void showOffline() {
        String html = "<!doctype html><html lang='fr'><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<body style='margin:0;background:#0e1014;color:#eef1f6;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh'>"
                + "<div style='text-align:center;padding:24px'><div style='font-family:Georgia,serif;font-size:44px'>R.Net</div>"
                + "<p style='color:#ff8b8b'>Serveur injoignable.</p>"
                + "<p style='color:#8f99a8;font-size:13px'>" + base + "</p>"
                + "<p style='color:#8f99a8;font-size:12px'>Vérifiez que RetroTV tourne, puis maintenez Retour, appuyez sur Menu/Info ou faites un appui long pour changer d’adresse.</p></div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    private void showSetup() {
        input.setText(base.isEmpty() ? DEFAULT_SERVER : base);
        input.setSelection(input.getText().length());
        setupError.setText("");
        setup.setVisibility(View.VISIBLE);
        setup.bringToFront();
        connectButton.requestFocus();
    }

    private void hideSetup() {
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(input.getWindowToken(), 0);
        setup.setVisibility(View.GONE);
        web.requestFocus();
    }

    private void hideSystemBars() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private boolean backLongPressed = false;

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (event.getRepeatCount() == 0) backLongPressed = false;
            if (setup.getVisibility() != View.VISIBLE) {
                if (event.getRepeatCount() == 0) event.startTracking();
                return true;
            }
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public boolean onKeyLongPress(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && setup.getVisibility() != View.VISIBLE) {
            backLongPressed = true;
            showSetup();
            return true;
        }
        return super.onKeyLongPress(keyCode, event);
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (backLongPressed) {
                backLongPressed = false;
                return true;
            }
            if (setup.getVisibility() != View.VISIBLE) {
                if (!event.isCanceled()) onBackPressed();
                return true;
            }
        }
        return super.onKeyUp(keyCode, event);
    }

    @Override
    public void onBackPressed() {
        if (setup.getVisibility() == View.VISIBLE) {
            if (base.isEmpty()) {
                super.onBackPressed();
            } else {
                hideSetup();
            }
            return;
        }
        web.evaluateJavascript(
                "(function(){var p=document.getElementById('player');return !!(p&&!p.hidden);})()",
                value -> {
                    if ("true".equals(value)) {
                        sendKey("Escape");
                    } else if (web.canGoBack()) {
                        web.goBack();
                    } else {
                        finish();
                    }
                });
    }

    /** Transmet les touches de la télécommande au récepteur web. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (setup.getVisibility() != View.VISIBLE) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_MENU || code == KeyEvent.KEYCODE_INFO) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) showSetup();
                return true;
            }
            String key = remoteKey(code);
            if (key != null) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) sendKey(key);
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private String remoteKey(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_DPAD_UP: return "ArrowUp";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "ArrowDown";
            case KeyEvent.KEYCODE_DPAD_LEFT: return "ArrowLeft";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "ArrowRight";
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER: return "Enter";
            case KeyEvent.KEYCODE_ESCAPE: return "Escape";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return " ";
            default: break;
        }
        if (code >= KeyEvent.KEYCODE_0 && code <= KeyEvent.KEYCODE_9) {
            return String.valueOf(code - KeyEvent.KEYCODE_0);
        }
        if (code >= KeyEvent.KEYCODE_NUMPAD_0 && code <= KeyEvent.KEYCODE_NUMPAD_9) {
            return String.valueOf(code - KeyEvent.KEYCODE_NUMPAD_0);
        }
        return null;
    }

    private void sendKey(String key) {
        web.evaluateJavascript(
                "document.dispatchEvent(new KeyboardEvent('keydown',{key:"
                        + JSONObject.quote(key) + ",bubbles:true,cancelable:true}));",
                null);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
