package io.github.readable_ko.docviewer;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import androidx.annotation.ChecksSdkIntAtLeast;
import androidx.annotation.RequiresApi;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** 앱이 만든 파일을 밖으로 내보낸다. 다른 앱으로 보내거나 다운로드 폴더에 넣는다 */
final class Outgoing {

    static final String PDF = "application/pdf";

    private Outgoing() {}

    // 파일 이름에 쓸 수 없는 글자를 바꾼다. 한글은 그대로 둔다
    static String safe(String name) {
        return name.replaceAll("[\\\\/:*?\"<>|]", "_");
    }

    /** 앱 캐시에 있는 파일의 공유 창을 띄운다. 받는 앱은 읽기 권한만 받는다. 메인 스레드에서 부른다 */
    static void share(Activity activity, File file, String mimeType) {
        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", file);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType(mimeType);
        send.putExtra(Intent.EXTRA_STREAM, uri);
        // 선택 창을 거쳐도 읽기 권한이 받는 앱까지 가도록 ClipData에도 넣는다
        send.setClipData(ClipData.newRawUri(file.getName(), uri));
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, "보낼 앱 고르기");
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activity.startActivity(chooser);
    }

    // 안드로이드 10 부터는 권한을 묻지 않고 다운로드 폴더에 넣을 수 있다
    @ChecksSdkIntAtLeast(api = Build.VERSION_CODES.Q)
    static boolean canSave() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
    }

    /** 다운로드 폴더에 넣는다. 같은 이름이 있으면 안드로이드가 뒤에 (1)을 붙인다 */
    @RequiresApi(Build.VERSION_CODES.Q)
    static void save(Context context, File file, String mimeType) throws IOException {
        ContentResolver resolver = context.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, file.getName());
        values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        // 다 쓰기 전에는 다른 앱에 보이지 않게 한다
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("다운로드 폴더에 쓸 수 없어요");
        try {
            try (InputStream in = new FileInputStream(file); OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException("다운로드 폴더에 쓸 수 없어요");
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
        } catch (IOException | RuntimeException e) {
            resolver.delete(uri, null, null);
            throw e;
        }
    }
}
