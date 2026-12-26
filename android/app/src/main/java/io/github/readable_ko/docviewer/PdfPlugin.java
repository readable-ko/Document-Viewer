package io.github.readable_ko.docviewer;

import android.print.PdfPrint;
import android.print.PrintAttributes;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 앱 화면을 인쇄 모양으로 PDF 파일에 쓰고, 저장하거나 보낸다. 무엇을 인쇄할지는 웹 쪽(print-root.ts)이 정한다 */
@CapacitorPlugin(name = "Pdf")
public class PdfPlugin extends Plugin {

    private static final double MILS_PER_PX = 1000 / 96.0;

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private File made;

    @PluginMethod
    public void make(PluginCall call) {
        String name = call.getString("name");
        Double width = call.getDouble("width");
        Double height = call.getDouble("height");
        if (name == null || width == null || height == null) {
            call.reject("name, width, height가 필요해요");
            return;
        }
        File out;
        try {
            out = new File(IncomingFilePlugin.emptyCacheFolder(getContext(), "shared"), Outgoing.safe(name));
        } catch (RuntimeException e) {
            call.reject(e.getMessage());
            return;
        }
        // 종이는 늘 세로로 준다. 가로 쪽은 CSS 의 쪽 크기를 보고 WebView 가 돌린다
        PrintAttributes.MediaSize paper = new PrintAttributes.MediaSize("doc", "문서 크기", mils(Math.min(width, height)), mils(Math.max(width, height)));
        getActivity().runOnUiThread(() ->
            PdfPrint.write(getActivity(), name, () -> getBridge().getWebView().createPrintDocumentAdapter(name), paper, out, new PdfPrint.Listener() {
                @Override
                public void onWritten() {
                    made = out;
                    call.resolve(new JSObject().put("path", out.getAbsolutePath()).put("canSave", Outgoing.canSave()));
                }

                @Override
                public void onPrinted() {
                    call.resolve(new JSObject());
                }

                @Override
                public void onFailed(String reason) {
                    call.reject(reason);
                }
            })
        );
    }

    private static int mils(double px) {
        return (int) Math.round(px * MILS_PER_PX);
    }

    @PluginMethod
    public void save(PluginCall call) {
        File file = made;
        if (file == null || !Outgoing.canSave()) {
            call.reject("저장할 PDF가 없어요");
            return;
        }
        io.execute(() -> {
            try {
                Outgoing.save(getContext(), file, Outgoing.PDF);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
            }
        });
    }

    @PluginMethod
    public void share(PluginCall call) {
        File file = made;
        if (file == null) {
            call.reject("보낼 PDF가 없어요");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Outgoing.share(getActivity(), file, Outgoing.PDF);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
            }
        });
    }
}
