package io.github.readable_ko.docviewer;

import android.app.ActivityManager;
import android.content.Intent;
import android.os.Process;
import android.os.SystemClock;
import android.util.Base64;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** HTML 문서를 앱 화면과 떨어진 창(HtmlActivity)에서 연다. 내용은 앱 캐시의 파일로 넘긴다 */
@CapacitorPlugin(name = "Html")
public class HtmlPlugin extends Plugin {

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private volatile boolean opening;

    @Override
    protected void handleOnResume() {
        opening = false;
    }

    @PluginMethod
    public void open(PluginCall call) {
        String name = call.getString("name");
        String base64 = call.getString("base64");
        if (name == null || base64 == null) {
            call.reject("name과 base64가 필요해요");
            return;
        }
        // 빠르게 두 번 눌러도 창은 하나만 연다
        if (opening) {
            call.resolve();
            return;
        }
        opening = true;
        io.execute(() -> {
            try {
                stopLastWindow();
                File file = new File(IncomingFilePlugin.emptyCacheFolder(getContext(), "html"), "document.html");
                try (OutputStream os = new FileOutputStream(file)) {
                    os.write(Base64.decode(base64, Base64.DEFAULT));
                }
                Intent intent = new Intent(getContext(), HtmlActivity.class)
                    .putExtra(HtmlActivity.EXTRA_FILE, file.getAbsolutePath())
                    .putExtra(HtmlActivity.EXTRA_NAME, name);
                getActivity().startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                opening = false;
                call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
            }
        });
    }

    /**
     * 문서마다 새 프로세스에서 연다. 같은 프로세스에서는 WebView 끼리 그리는 프로세스를 함께 써서,
     * 알림을 띄운 채이거나 끝없이 도는 앞 문서가 다음 문서까지 멈춘다.
     */
    private void stopLastWindow() {
        ActivityManager manager = getContext().getSystemService(ActivityManager.class);
        String process = getContext().getPackageName() + ":html";
        for (int tries = 0; tries < 100; tries++) {
            boolean running = false;
            for (ActivityManager.RunningAppProcessInfo info : manager.getRunningAppProcesses()) {
                if (!info.processName.equals(process)) continue;
                running = true;
                Process.killProcess(info.pid);
            }
            if (!running) return;
            SystemClock.sleep(20);
        }
        throw new IllegalStateException("앞 문서를 닫지 못했어요. 잠시 뒤 다시 열어 주세요");
    }
}
