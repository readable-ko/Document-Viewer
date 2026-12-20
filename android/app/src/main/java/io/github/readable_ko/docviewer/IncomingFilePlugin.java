package io.github.readable_ko.docviewer;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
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

    // 지난번에 받은 사본은 지운다. 앱이 최근 문서용 사본을 따로 저장하기 때문이다
    private static void clear(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (!f.delete()) f.deleteOnExit();
        }
    }
}
