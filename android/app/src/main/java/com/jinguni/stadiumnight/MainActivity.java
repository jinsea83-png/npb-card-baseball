package com.jinguni.stadiumnight;

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // v1.3.3: 앱 전용 Google 로그인 플러그인 등록 (node_modules 플러그인이 아니라 수동 등록)
        registerPlugin(GoogleAuthPlugin.class);
        super.onCreate(savedInstanceState);
    }

    /**
     * Pauses every audio source in the WebView immediately when the app goes to background
     * or loses focus (home button, app switch, screen off, back-to-launcher).
     * Triggers the app's existing window listeners (pagehide/blur -> pauseBgm()) and pauses
     * any HTML audio/video elements directly, plus notifies a generic custom hook.
     */
    private static final String PAUSE_AUDIO_JS =
        "(function(){try{"
            + "window.dispatchEvent(new Event('pagehide'));"
            + "window.dispatchEvent(new Event('blur'));"
            + "var m=document.querySelectorAll('audio,video');"
            + "for(var i=0;i<m.length;i++){try{m[i].pause()}catch(e){}}"
            + "window.dispatchEvent(new Event('stadium-pause-audio'));"
        + "}catch(e){}})();";

    /**
     * Tells the web app the activity is back in the foreground so it can resume BGM
     * only when the user has BGM enabled and the page is still visible.
     */
    private static final String RESUME_AUDIO_JS =
        "(function(){try{window.dispatchEvent(new Event('stadium-resume-audio'));}catch(e){}})();";

    private void pauseWebAudio() {
        try {
            if (getBridge() == null) return;
            WebView webView = getBridge().getWebView();
            if (webView != null) webView.evaluateJavascript(PAUSE_AUDIO_JS, null);
        } catch (Exception ignored) {
            // Never let an audio pause hook break the activity lifecycle.
        }
    }

    private void resumeWebAudio() {
        try {
            if (getBridge() == null) return;
            WebView webView = getBridge().getWebView();
            if (webView != null) webView.evaluateJavascript(RESUME_AUDIO_JS, null);
        } catch (Exception ignored) {
            // Never let an audio resume hook break the activity lifecycle.
        }
    }

    @Override
    public void onPause() {
        pauseWebAudio();
        super.onPause();
    }

    @Override
    public void onStop() {
        pauseWebAudio();
        super.onStop();
    }

    @Override
    public void onResume() {
        super.onResume();
        resumeWebAudio();
    }
}
