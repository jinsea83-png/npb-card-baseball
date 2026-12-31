package com.jinguni.stadiumnight;

import android.content.Context;
import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialUnsupportedException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * v1.3.3: 정식 Google 로그인 (Android Credential Manager -> Google ID token).
 *
 * WebView(app.js)의 googleAccountLink() 가 GoogleAuth.signIn() 을 호출하면
 * 계정 선택 UI로 Google id_token 을 받아 { idToken } 으로 돌려준다.
 * 이후 웹 코드가 window.__NPB_GOOGLE_ID_TOKEN -> Adapter.googleLogin -> POST /v1/auth/google 로 연결한다.
 *
 * - serverClientId 는 반드시 Web 클라이언트 ID 여야 한다 (Android 클라이언트 ID 를 넣으면 aud 불일치로 Supabase 가 거부).
 * - nonce 는 넣지 않는다 (서버는 {provider:'google', id_token} 만 전송, Supabase 는 Skip nonce checks OFF).
 */
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    /** GCP 프로젝트 jinguni-studio · Web Client ID (Supabase Google Provider 용) */
    private static final String SERVER_CLIENT_ID =
        "1016362066105-q25q0n7kml7hmrqtl64u0eaur0orq4ls.apps.googleusercontent.com";

    @PluginMethod
    public void signIn(final PluginCall call) {
        try {
            final Context context = getContext();
            final CredentialManager credentialManager = CredentialManager.create(context);

            GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setServerClientId(SERVER_CLIENT_ID)
                .setAutoSelectEnabled(false)
                .build();

            GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build();

            credentialManager.getCredentialAsync(
                context,
                request,
                (CancellationSignal) null,
                ContextCompat.getMainExecutor(context),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse response) {
                        try {
                            Credential credential = response.getCredential();
                            if (credential != null
                                && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                                GoogleIdTokenCredential gid = GoogleIdTokenCredential.createFrom(credential.getData());
                                String idToken = gid.getIdToken();
                                if (idToken == null || idToken.isEmpty()) {
                                    call.reject("FAILED", "FAILED");
                                    return;
                                }
                                JSObject ret = new JSObject();
                                ret.put("idToken", idToken);
                                call.resolve(ret);
                            } else {
                                call.reject("FAILED", "FAILED");
                            }
                        } catch (Exception e) {
                            call.reject("FAILED", "FAILED");
                        }
                    }

                    @Override
                    public void onError(GetCredentialException e) {
                        if (e instanceof GetCredentialCancellationException) {
                            call.reject("CANCELED", "CANCELED");
                        } else if (e instanceof NoCredentialException) {
                            call.reject("NO_CREDENTIAL", "NO_CREDENTIAL");
                        } else if (e instanceof GetCredentialUnsupportedException) {
                            call.reject("UNAVAILABLE", "UNAVAILABLE");
                        } else {
                            call.reject("FAILED", "FAILED");
                        }
                    }
                }
            );
        } catch (Exception e) {
            call.reject("FAILED", "FAILED");
        }
    }
}
