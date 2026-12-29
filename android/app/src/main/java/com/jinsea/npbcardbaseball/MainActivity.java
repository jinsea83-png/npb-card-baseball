package com.jinsea.npbcardbaseball;

import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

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

    private void pauseWebAudio() {
        try {
            if (getBridge() == null) return;
            WebView webView = getBridge().getWebView();
            if (webView != null) webView.evaluateJavascript(PAUSE_AUDIO_JS, null);
        } catch (Exception ignored) {
            // Never let an audio pause hook break the activity lifecycle.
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
}
