package io.github.readable_ko.docviewer;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.util.Set;
import javax.net.ssl.HttpsURLConnection;

/**
 * 인터넷이 막힌 HTML 창을 대신해 허락한 주소에서만 파일을 받아 건넨다. 무엇을 허락할지는 여기서만 정한다.
 *
 * 문서가 정한 주소로 GET 을 보내는 것 말고는 아무것도 내보내지 않는다. 쿠키와 휴대폰 이름도 보내지 않고,
 * 다른 주소로 넘기는 답은 따라가지 않는다.
 */
public class HtmlFetchProvider extends ContentProvider {

    static final String FETCH = "fetch";
    static final String BODY = "body";
    static final String TYPE = "type";

    // 국세청 전자세금계산서가 비밀번호를 풀 때 쓰는 스크립트가 있는 곳
    private static final Set<String> HOSTS = Set.of("srtk.hometax.go.kr");

    /** 허락하지 않은 주소면 null, 허락했지만 받지 못했으면 빈 Bundle 이다 */
    @Override
    public Bundle call(String method, String address, Bundle extras) {
        if (!FETCH.equals(method)) return null;
        Bundle result = new Bundle();
        try {
            URL url = new URL(address);
            if (!allowed(url)) return null;
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(15_000);
            connection.setRequestProperty("User-Agent", "Mozilla/5.0");
            if (connection.getResponseCode() != 200) {
                connection.disconnect();
                return result;
            }
            InputStream in = connection.getInputStream();
            // 받다가 끊기면 읽는 쪽도 오류로 알게 한다. 잘린 스크립트가 실행되면 안 된다
            ParcelFileDescriptor[] pipe = ParcelFileDescriptor.createReliablePipe();
            new Thread(() -> copy(in, pipe[1])).start();
            result.putParcelable(BODY, pipe[0]);
            result.putString(TYPE, connection.getContentType());
        } catch (IOException e) {
            // 인터넷이 끊겼거나 서버가 답하지 않는다. 빈 결과로 알린다
        }
        return result;
    }

    private static boolean allowed(URL url) {
        return "https".equals(url.getProtocol())
            && HOSTS.contains(url.getHost())
            && (url.getPort() == -1 || url.getPort() == 443)
            && url.getUserInfo() == null;
    }

    private static void copy(InputStream from, ParcelFileDescriptor to) {
        try (InputStream in = from; OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(to)) {
            try {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            } catch (IOException e) {
                to.closeWithError("받다가 끊김");
            }
        } catch (IOException ignored) {
            // 읽는 쪽이 먼저 닫았다
        }
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
        return null;
    }

    @Override
    public String getType(Uri uri) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] args) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) {
        return 0;
    }
}
