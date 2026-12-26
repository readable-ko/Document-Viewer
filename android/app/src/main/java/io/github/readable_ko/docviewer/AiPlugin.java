package io.github.readable_ko.docviewer;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.speech.RecognizerIntent;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * AI 키 보관, AI 부르기, 말 받아쓰기.
 *
 * AI 를 웹 쪽에서 부르지 않는 이유는 두 가지다. 화면은 받은 문서를 그리는 곳이라 바깥 주소로 나가는 길을
 * 모두 막아 두었고(index.html 의 CSP), 키도 화면에서 읽을 수 없어야 한다.
 * 그래서 키를 돌려주는 메서드는 없고, 보내는 주소는 키를 보고 Company 가 정한다.
 */
@CapacitorPlugin(name = "Ai")
public class AiPlugin extends Plugin {

    private static final String KEY_ALIAS = "ai-key";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final String SAVED = "sealed";
    // 생각하는 시간까지 기다린다. 시험에서 가장 오래 걸린 답은 6초 안쪽이었다
    private static final int READ_TIMEOUT_MS = 60_000;
    private static final int CHECK_TIMEOUT_MS = 10_000;

    private final ExecutorService io = Executors.newCachedThreadPool();

    /** 들어 있는 키의 회사. 키가 없으면 company 도 없다 */
    @PluginMethod
    public void status(PluginCall call) {
        io.execute(() -> {
            Company company = Company.of(readKey());
            call.resolve(company == null ? new JSObject() : new JSObject().put("company", company.id));
        });
    }

    /** 빈 글자를 넣으면 키를 지운다 */
    @PluginMethod
    public void saveKey(PluginCall call) {
        String key = call.getString("key", "");
        io.execute(() -> {
            try {
                SharedPreferences.Editor editor = prefs().edit();
                if (key.isEmpty()) editor.remove(SAVED);
                else editor.putString(SAVED, seal(key));
                if (!editor.commit()) throw new IllegalStateException("저장하지 못함");
                call.resolve();
            } catch (Exception e) {
                call.reject("키를 보관하지 못했어요");
            }
        });
    }

    /**
     * 받은 글을 그대로 보내고 상태 번호와 답을 돌려준다. 답의 뜻은 웹 쪽(src/app/ai.ts)이 읽는다.
     * company 는 글을 받을 회사로 사용자가 동의한 곳이다. 들어 있는 키가 다른 회사 것이면 보내지 않는다.
     */
    @PluginMethod
    public void ask(PluginCall call) {
        String agreed = call.getString("company");
        String body = call.getString("body");
        if (agreed == null || body == null) {
            call.reject("company와 body가 필요해요");
            return;
        }
        io.execute(() -> {
            String key = readKey();
            Company company = Company.of(key);
            if (company == null || !company.id.equals(agreed)) {
                call.reject("들어 있는 키가 바뀌었어요");
                return;
            }
            try {
                call.resolve(post(company, key, body, READ_TIMEOUT_MS));
            } catch (Exception e) {
                call.reject("연결하지 못했어요");
            }
        });
    }

    /**
     * 빈 부탁을 보내 키가 맞는지 본다. key 가 없으면 들어 있는 키를 쓴다. 상태 번호의 뜻은 웹 쪽이 읽는다.
     * 키가 아닌 글이면 보내지 않고 company 없이 끝난다. 연결하지 못했으면 company 만 있다.
     */
    @PluginMethod
    public void checkKey(PluginCall call) {
        String typed = call.getString("key");
        io.execute(() -> {
            String key = typed == null ? readKey() : typed;
            Company company = Company.of(key);
            if (company == null) {
                call.resolve(new JSObject());
                return;
            }
            JSObject reply;
            try {
                reply = post(company, key, "{}", CHECK_TIMEOUT_MS);
            } catch (Exception e) {
                reply = new JSObject();
            }
            call.resolve(reply.put("company", company.id));
        });
    }

    /** 복사해 둔 글이 키일 때만 돌려준다. 다른 글은 화면으로 넘기지 않는다 */
    @PluginMethod
    public void copiedKey(PluginCall call) {
        ClipboardManager clipboard = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData clip = clipboard.getPrimaryClip();
        CharSequence text = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).getText();
        String key = text == null ? "" : text.toString().replaceAll("\\s", "");
        call.resolve(Company.of(key) == null ? new JSObject() : new JSObject().put("key", key));
    }

    private static JSObject post(Company company, String key, String body, int readTimeout) throws IOException {
        HttpURLConnection http = (HttpURLConnection) new URL(company.endpoint).openConnection();
        try {
            http.setInstanceFollowRedirects(false); // 키가 다른 주소로 따라가지 않게 한다
            http.setConnectTimeout(Math.min(15_000, readTimeout));
            http.setReadTimeout(readTimeout);
            http.setRequestMethod("POST");
            http.setDoOutput(true);
            http.setRequestProperty("Content-Type", "application/json");
            company.headers(key).forEach(http::setRequestProperty);
            try (OutputStream out = http.getOutputStream()) {
                out.write(body.getBytes(StandardCharsets.UTF_8));
            }
            int status = http.getResponseCode();
            InputStream in = status < 400 ? http.getInputStream() : http.getErrorStream();
            return new JSObject().put("status", status).put("body", in == null ? "" : readAll(in));
        } finally {
            http.disconnect();
        }
    }

    /**
     * 휴대폰에 있는 말 받아쓰기 창을 띄운다. 소리는 그 앱이 듣고 이 앱은 글자만 받으므로 마이크 권한이 필요 없다.
     * 그만두면 text 없이 끝난다.
     */
    @PluginMethod
    public void listen(PluginCall call) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ko-KR");
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, call.getString("prompt", ""));
        try {
            startActivityForResult(call, intent, "onSpeech");
        } catch (ActivityNotFoundException e) {
            call.reject("이 휴대폰에는 말 받아쓰기가 없어요");
        }
    }

    @ActivityCallback
    private void onSpeech(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject heard = new JSObject();
        Intent data = result.getData();
        ArrayList<String> texts = data == null ? null : data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if (result.getResultCode() == Activity.RESULT_OK && texts != null && !texts.isEmpty()) heard.put("text", texts.get(0));
        call.resolve(heard);
    }

    private static String readAll(InputStream in) throws IOException {
        try (InputStream from = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = from.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("ai", Context.MODE_PRIVATE);
    }

    // 키는 휴대폰의 보안 저장소(Android Keystore)에만 있는 암호로 잠가 둔다. 저장된 글자는 "iv:잠근 글"이다
    private static String seal(String text) throws Exception {
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, secret());
        byte[] sealed = cipher.doFinal(text.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(sealed, Base64.NO_WRAP);
    }

    // 키가 없거나 풀 수 없으면 null. 풀 수 없으면 새로 넣는 수밖에 없으므로 없는 것과 같다
    private String readKey() {
        String saved = prefs().getString(SAVED, null);
        if (saved == null) return null;
        try {
            String[] parts = saved.split(":");
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.DECRYPT_MODE, secret(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    private static synchronized SecretKey secret() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.getKey(KEY_ALIAS, null) instanceof SecretKey) return (SecretKey) store.getKey(KEY_ALIAS, null);
        KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        maker.init(
            new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        );
        return maker.generateKey();
    }
}
