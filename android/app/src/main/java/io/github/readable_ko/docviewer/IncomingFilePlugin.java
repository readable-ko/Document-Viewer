package io.github.readable_ko.docviewer;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 다른 앱(내 파일, 카카오톡, 메일 등)이 "열기"로 넘긴 문서를 받는다.
 *
 * 넘겨받은 content:// 권한은 잠깐만 유효하므로 앱 캐시 폴더에 바로 복사한다.
 * 웹 쪽은 그 파일 경로를 받아 Capacitor 로컬 서버로 읽는다. 파일 내용을 브리지로 보내지 않는 이유는
 * 큰 파일을 base64로 바꾸면 느리고 메모리를 많이 쓰기 때문이다.
 *
 * 반대 방향으로, 앱에서 고친 사본을 다른 앱(카카오톡 등)으로 보내는 shareDocument 도 맡는다.
 */
@CapacitorPlugin(name = "IncomingFile")
public class IncomingFilePlugin extends Plugin {

    static final String EVENT = "fileOpened";
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        // 앱이 꺼져 있다가 파일 열기로 켜진 경우
        handle(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        // 앱이 켜져 있는 상태에서 다른 파일을 연 경우
        handle(intent);
    }

    private void handle(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri uri = intent.getData();
        if (uri == null) return;
        // 같은 intent를 두 번 처리하지 않게 표시를 지운다
        intent.setAction(null);
        io.execute(() -> copyAndNotify(uri, intent.getType()));
    }

    private void copyAndNotify(Uri uri, String mime) {
        JSObject event = new JSObject();
        try {
            String name = displayName(uri);
            File dir = new File(getContext().getCacheDir(), "incoming");
            clear(dir);
            if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("캐시 폴더를 만들 수 없음");
            File out = new File(dir, System.currentTimeMillis() + "-" + safe(name));
            ContentResolver resolver = getContext().getContentResolver();
            try (InputStream in = resolver.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
                if (in == null) throw new IllegalStateException("파일을 열 수 없음");
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            }
            event.put("path", out.getAbsolutePath());
            event.put("name", name);
            event.put("mime", mime == null ? "" : mime);
        } catch (Exception e) {
            event.put("error", e.getMessage() == null ? e.toString() : e.getMessage());
        }
        // 웹 쪽이 아직 듣기 전이면 보관했다가 듣기 시작할 때 넘긴다
        notifyListeners(EVENT, event, true);
    }

    /**
     * 고친 사본을 앱 캐시(shared 폴더)에 쓰고 안드로이드 공유 창을 띄운다.
     * 받는 앱은 FileProvider URI로 읽기 권한만 받는다. 고친 파일은 작아서 base64로 받아도 된다.
     */
    @PluginMethod
    public void shareDocument(PluginCall call) {
        String name = call.getString("name");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String base64 = call.getString("base64");
        if (name == null || base64 == null) {
            call.reject("name과 base64가 필요해요");
            return;
        }
        io.execute(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "shared");
                clear(dir);
                if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("캐시 폴더를 만들 수 없음");
                File out = new File(dir, safe(name));
                try (OutputStream os = new FileOutputStream(out)) {
                    os.write(Base64.decode(base64, Base64.DEFAULT));
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mimeType);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                // 선택 창을 거쳐도 읽기 권한이 받는 앱까지 가도록 ClipData에도 넣는다
                send.setClipData(ClipData.newRawUri(name, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, "보낼 앱 고르기");
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(chooser);
                        call.resolve();
                    } catch (Exception e) {
                        call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
                    }
                });
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
            }
        });
    }

    private String displayName(Uri uri) {
        if ("content".equals(uri.getScheme())) {
            try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    String name = c.getString(0);
                    if (name != null && !name.isEmpty()) return name;
                }
            } catch (Exception ignored) {
                // 이름을 못 얻으면 경로 끝을 쓴다
            }
        }
        String last = uri.getLastPathSegment();
        return last == null || last.isEmpty() ? "문서" : last;
    }

    // 파일 이름에 쓸 수 없는 글자를 바꾼다. 한글은 그대로 둔다
    private static String safe(String name) {
        return name.replaceAll("[\\\\/:*?\"<>|]", "_");
    }

    // 지난번 파일은 지운다. 받은 사본은 앱이 최근 문서용으로 따로 저장하고, 보낸 사본은 공유가 끝나면 쓸 일이 없다
    private static void clear(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (!f.delete()) f.deleteOnExit();
        }
    }
}
