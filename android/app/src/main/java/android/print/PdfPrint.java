package android.print;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import java.io.File;
import java.io.IOException;

/**
 * WebView 의 인쇄 내용을 인쇄 창 없이 파일에 바로 쓴다.
 *
 * 콜백 클래스의 생성자가 패키지 안에서만 보여서 이 파일만 android.print 에 둔다. 공식 문서에 없는 방법이라
 * 휴대폰에 따라 막힐 수 있다. 그때는 공식 방법인 인쇄 창으로 넘긴다.
 */
public final class PdfPrint {

    public interface Listener {
        void onWritten();
        void onPrinted(); // 인쇄 창으로 넘어갔고, 그 창이 닫혔다
        void onFailed(String reason);
    }

    // 받는 쪽마다 새 어댑터가 필요하다. 한 번 끝난 어댑터는 다시 쓸 수 없다
    public interface Source {
        PrintDocumentAdapter open();
    }

    private PdfPrint() {}

    /** 메인 스레드에서 부른다. context 는 화면(Activity)이어야 인쇄 창을 띄울 수 있다 */
    public static void write(Context context, String name, Source source, PrintAttributes.MediaSize paper, File out, Listener listener) {
        PrintAttributes attributes = new PrintAttributes.Builder()
            .setMediaSize(paper)
            .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 300, 300))
            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
            .build();
        try {
            direct(source.open(), attributes, out, listener);
        } catch (LinkageError blocked) {
            context.getSystemService(PrintManager.class).print(name, new Watched(source.open(), listener), attributes);
        } catch (IOException | RuntimeException e) {
            listener.onFailed(String.valueOf(e.getMessage()));
        }
    }

    private static void direct(PrintDocumentAdapter adapter, PrintAttributes attributes, File out, Listener listener) throws IOException {
        ParcelFileDescriptor file = ParcelFileDescriptor.open(
            out, ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE | ParcelFileDescriptor.MODE_READ_WRITE
        );
        try {
            start(adapter, attributes, file, out, listener);
        } catch (LinkageError blocked) {
            file.close();
            throw blocked;
        }
    }

    // 막힌 휴대폰에서는 아래 콜백을 만드는 자리에서 LinkageError 가 난다
    private static void start(PrintDocumentAdapter adapter, PrintAttributes attributes, ParcelFileDescriptor file, File out, Listener listener) {
        PrintDocumentAdapter.WriteResultCallback written = new PrintDocumentAdapter.WriteResultCallback() {
            @Override
            public void onWriteFinished(PageRange[] pages) {
                String problem = close();
                if (problem == null && out.length() == 0) problem = "빈 파일이 만들어졌어요";
                if (problem == null) listener.onWritten();
                else listener.onFailed(problem);
            }

            @Override
            public void onWriteFailed(CharSequence error) {
                close();
                listener.onFailed(String.valueOf(error));
            }

            @Override
            public void onWriteCancelled() {
                onWriteFailed("취소됐어요");
            }

            private String close() {
                adapter.onFinish();
                try {
                    file.close();
                    return null;
                } catch (IOException e) {
                    return String.valueOf(e.getMessage());
                }
            }
        };
        adapter.onStart();
        adapter.onLayout(null, attributes, new CancellationSignal(), new PrintDocumentAdapter.LayoutResultCallback() {
            @Override
            public void onLayoutFinished(PrintDocumentInfo info, boolean changed) {
                adapter.onWrite(new PageRange[] { PageRange.ALL_PAGES }, file, new CancellationSignal(), written);
            }

            @Override
            public void onLayoutFailed(CharSequence error) {
                written.onWriteFailed(error);
            }

            @Override
            public void onLayoutCancelled() {
                written.onWriteCancelled();
            }
        }, new Bundle());
    }

    /** 인쇄 창이 닫힐 때를 알려 준다. 그때까지 앱이 인쇄할 화면을 그대로 두어야 한다 */
    private static final class Watched extends PrintDocumentAdapter {

        private final PrintDocumentAdapter inner;
        private final Listener listener;

        Watched(PrintDocumentAdapter inner, Listener listener) {
            this.inner = inner;
            this.listener = listener;
        }

        @Override
        public void onStart() {
            inner.onStart();
        }

        @Override
        public void onLayout(PrintAttributes old, PrintAttributes now, CancellationSignal cancel, LayoutResultCallback callback, Bundle extras) {
            inner.onLayout(old, now, cancel, callback, extras);
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor file, CancellationSignal cancel, WriteResultCallback callback) {
            inner.onWrite(pages, file, cancel, callback);
        }

        @Override
        public void onFinish() {
            inner.onFinish();
            listener.onPrinted();
        }
    }
}
