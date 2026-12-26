package io.github.readable_ko.docviewer;

import android.graphics.Color;
import android.net.Uri;
import android.graphics.pdf.PdfRenderer;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.os.ParcelFileDescriptor;
import android.os.Process;
import android.print.PdfPrint;
import android.print.PrintAttributes;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.SystemBarStyle;
import androidx.annotation.ChecksSdkIntAtLeast;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.os.BundleCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebStorageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.Map;
import java.util.Scanner;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;

/**
 * 받은 HTML 문서 하나를 보여 주는 창.
 *
 * 문서의 스크립트를 실행해야 비밀번호로 푸는 보안 HTML 이 열린다. 그래서 앱 화면과 다른 프로세스에 두고,
 * 매니페스트에서 그 프로세스의 인터넷 권한을 뺐다. 저장 폴더도 달라서 앱의 최근 문서에 닿지 못한다.
 * 앱 기능을 문서에 이어 주는 것(addJavascriptInterface)은 붙이지 않는다.
 */
public class HtmlActivity extends AppCompatActivity {

    static final String EXTRA_FILE = "file";
    static final String EXTRA_NAME = "name";

    // 진짜로 있을 수 없는 주소다(RFC 6761). https 라서 crypto.subtle 을 쓰는 문서가 풀린다
    private static final Uri DOCUMENT = Uri.parse("https://doc.invalid/");
    // 파일 안에 든 내용을 가리키는 주소. 바깥으로 나가지 않는다
    private static final Set<String> INSIDE = Set.of("about", "blob", "data");

    private static final String BLOCKED = "인터넷에서 받아 오는 내용은 안전을 위해 막았어요. 안 열리는 파일은 PC에서 열어 주세요.";
    private static final String NOT_FETCHED = "홈택스에서 필요한 파일을 받지 못했어요. 인터넷에 연결한 뒤 다시 열어 주세요.";

    private static boolean webViewReady;

    private File file;
    private String fitScript;
    private FrameLayout pages; // 맨 아래가 문서, 그 위는 문서가 띄운 새 창
    private TextView notice;
    private View pdf;
    private WebView printing; // PDF 로 쓰는 동안 붙잡아 둔다. 놓으면 다 쓰기 전에 없어질 수 있다
    private boolean noticed;
    private int dialogs;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        SystemBarStyle light = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT);
        EdgeToEdge.enable(this, light, light);
        setContentView(R.layout.activity_html);
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root), (root, insets) -> {
            Insets edge = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime()
            );
            root.setPadding(edge.left, edge.top, edge.right, edge.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        pages = findViewById(R.id.pages);
        notice = findViewById(R.id.notice);
        notice.setOnClickListener(v -> v.setVisibility(View.GONE));
        ((TextView) findViewById(R.id.name)).setText(getIntent().getStringExtra(EXTRA_NAME));
        findViewById(R.id.back).setOnClickListener(v -> goBack());
        pdf = findViewById(R.id.pdf);
        pdf.setVisibility(View.GONE); // 문서를 보여 주지 못하면 만들 것이 없다
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                goBack();
            }
        });

        file = new File(getIntent().getStringExtra(EXTRA_FILE));
        if (!isCutOff()) {
            showInstead("이 휴대폰에서는 HTML 문서를 안전하게 볼 수 없어요. PC에서 열어 주세요.");
            return;
        }
        if (!file.isFile()) {
            showInstead("문서가 오래되어 닫혔어요. 뒤로 가서 다시 열어 주세요.");
            return;
        }
        fitScript = readScript(R.raw.html_fit);
        pdf.setOnClickListener(v -> makePdf());
        pdf.setVisibility(View.VISIBLE);
        findViewById(R.id.caution).setVisibility(View.VISIBLE);
        if (!webViewReady) {
            WebView.setDataDirectorySuffix("html");
            webViewReady = true;
        }
        WebView page = addPage();
        // 앞에서 갑자기 꺼졌으면 남은 것이 있을 수 있다. 다 지운 뒤에 연다
        forgetEverything(() -> {
            if (!isDestroyed()) page.loadUrl(DOCUMENT.toString());
        });
    }

    /**
     * 이 프로세스가 정말 인터넷에 나갈 수 없는지 본다. 하나라도 소켓이 만들어지면 문서를 열지 않는다.
     * 매니페스트의 deny-permission 이 듣는지는 안드로이드 버전과 제조사에 달려서, 버전 번호가 아니라 직접 해 본다.
     * 소켓은 만들기만 하고 아무 데도 잇지 않는다.
     */
    @ChecksSdkIntAtLeast(api = Build.VERSION_CODES.P)
    private static boolean isCutOff() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false; // setDataDirectorySuffix 가 없다
        for (int family : new int[] { OsConstants.AF_INET, OsConstants.AF_INET6 }) {
            for (int type : new int[] { OsConstants.SOCK_STREAM, OsConstants.SOCK_DGRAM }) {
                try {
                    Os.close(Os.socket(family, type, 0));
                    return false;
                } catch (ErrnoException e) {
                    if (e.errno != OsConstants.EPERM && e.errno != OsConstants.EACCES) return false;
                }
            }
        }
        return true;
    }

    private String readScript(int id) {
        try (Scanner script = new Scanner(getResources().openRawResource(id), "UTF-8").useDelimiter("\\A")) {
            return script.next();
        }
    }

    /**
     * 보고 있는 문서를 PDF 로 만든다. 문서는 그대로 두고, 지금 모습을 글로 옮겨 스크립트를 끈 창에서 인쇄한다.
     * 옮긴 글도 믿을 수 없는 문서가 준 것이라, 같은 PageClient 로 바깥 주소를 막는다.
     */
    private void makePdf() {
        WebView shown = (WebView) pages.getChildAt(pages.getChildCount() - 1);
        pdf.setEnabled(false);
        // 끝없이 도는 문서는 답하지 않는다
        pdf.postDelayed(() -> pdf.setEnabled(true), 10_000);
        shown.evaluateJavascript(readScript(R.raw.html_snapshot), answer -> {
            if (isFinishing()) return;
            String html;
            try {
                html = new JSONArray("[" + answer + "]").getString(0);
            } catch (JSONException e) {
                pdfFailed("문서를 읽지 못했어요");
                return;
            }
            if (printing != null) printing.destroy();
            printing = new WebView(this);
            WebSettings settings = printing.getSettings();
            settings.setJavaScriptEnabled(false);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
            printing.setWebViewClient(new PageClient() {
                private boolean started;

                @Override
                public void onPageFinished(WebView page, String url) {
                    if (started || isFinishing()) return;
                    started = true;
                    // 화면에 붙지 않은 창의 post 는 돌지 않는다
                    pages.post(() -> print(page));
                }
            });
            printing.loadDataWithBaseURL(DOCUMENT.toString(), html, "text/html", "UTF-8", null);
        });
    }

    private void print(WebView page) {
        String name = getIntent().getStringExtra(EXTRA_NAME).replaceFirst("\\.[A-Za-z][A-Za-z0-9]{1,4}$", "") + ".pdf";
        File out;
        try {
            out = new File(IncomingFilePlugin.emptyCacheFolder(this, "shared"), Outgoing.safe(name));
        } catch (RuntimeException e) {
            pdfFailed(e.getMessage());
            return;
        }
        PdfPrint.write(this, name, () -> page.createPrintDocumentAdapter(name), PrintAttributes.MediaSize.ISO_A4, out, new PdfPrint.Listener() {
            @Override
            public void onWritten() {
                pdf.setEnabled(true);
                if (!isFinishing()) offer(out);
            }

            @Override
            public void onPrinted() {
                pdf.setEnabled(true);
            }

            @Override
            public void onFailed(String reason) {
                pdfFailed(reason);
            }
        });
    }

    private void offer(File out) {
        AlertDialog.Builder builder = new AlertDialog.Builder(this)
            .setTitle("PDF " + countPages(out) + "쪽을 만들었어요")
            .setMessage("비밀번호를 넣어 연 문서라도 PDF는 비밀번호 없이 열려요. 받는 사람을 확인하고 보내 주세요.")
            .setPositiveButton("보내기", (dialog, which) -> Outgoing.share(this, out, Outgoing.PDF))
            .setNeutralButton("닫기", null);
        if (Outgoing.canSave()) {
            builder.setNegativeButton("휴대폰에 저장", (dialog, which) -> {
                try {
                    Outgoing.save(this, out, Outgoing.PDF);
                    Toast.makeText(this, "저장했어요. \"내 파일\" 앱의 다운로드에 있어요.", Toast.LENGTH_LONG).show();
                } catch (IOException | RuntimeException e) {
                    pdfFailed(e.getMessage());
                }
            });
        }
        enlarge(builder.show());
    }

    private static int countPages(File file) {
        try (PdfRenderer reader = new PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY))) {
            return reader.getPageCount();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private void pdfFailed(String reason) {
        pdf.setEnabled(true);
        if (isFinishing()) return;
        enlarge(new AlertDialog.Builder(this).setMessage("PDF를 만들지 못했어요: " + reason).setPositiveButton("확인", null).show());
    }

    private static void enlarge(AlertDialog dialog) {
        ((TextView) dialog.findViewById(android.R.id.message)).setTextSize(20);
        for (int which : new int[] { AlertDialog.BUTTON_POSITIVE, AlertDialog.BUTTON_NEGATIVE, AlertDialog.BUTTON_NEUTRAL }) {
            dialog.getButton(which).setTextSize(18);
        }
    }

    private void showInstead(String message) {
        TextView text = new TextView(this);
        text.setText(message);
        text.setTextColor(0xFF171717);
        text.setTextSize(22);
        text.setGravity(Gravity.CENTER);
        int space = Math.round(24 * getResources().getDisplayMetrics().density);
        text.setPadding(space, space, space, space);
        pages.addView(text);
    }

    private WebView addPage() {
        WebView page = new WebView(this);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        // 이 둘이 있어야 html_fit.js 가 정한 폭에 맞춰진다
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        // 비밀번호를 푸는 데 오래 걸리면 누른 지 한참 뒤에 새 창을 띄운다
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        page.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        page.setWebViewClient(new PageClient());
        page.setWebChromeClient(new PageChrome());
        page.setDownloadListener((url, agent, disposition, type, length) -> {
            Toast.makeText(this, "첨부 파일은 여기서 받을 수 없어요. PC에서 받아 주세요.", Toast.LENGTH_LONG).show();
            closeIfEmpty(page);
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(page, fitScript, Set.of("*"));
        }
        pages.addView(page);
        return page;
    }

    private void goBack() {
        if (pages.getChildCount() > 1) closePopup();
        else finish();
    }

    private void closePopup() {
        WebView popup = (WebView) pages.getChildAt(1);
        pages.removeView(popup);
        popup.destroy();
    }

    // 바깥 주소나 첨부 파일을 새 창으로 열려던 것이면 빈 창만 남아 문서를 가린다
    private void closeIfEmpty(WebView page) {
        page.evaluateJavascript("document.body?.childNodes.length ?? 0", count -> {
            if ("0".equals(count) && pages.indexOfChild(page) == 1) closePopup();
        });
    }

    // 한 번만 알린다. 막힌 것마다 알리면 문서를 볼 수 없다
    private void tell(String message) {
        runOnUiThread(() -> {
            if (noticed) return;
            noticed = true;
            notice.setText(message);
            notice.setVisibility(View.VISIBLE);
        });
    }

    private static boolean isDocument(Uri uri) {
        return DOCUMENT.getScheme().equals(uri.getScheme())
            && DOCUMENT.getAuthority().equals(uri.getAuthority())
            && DOCUMENT.getPath().equals(uri.getPath());
    }

    private static void forgetEverything(Runnable then) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
            WebStorageCompat.deleteBrowsingData(WebStorage.getInstance(), then);
        } else {
            WebStorage.getInstance().deleteAllData();
            CookieManager.getInstance().removeAllCookies(removed -> then.run());
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        for (int i = 0; i < pages.getChildCount(); i++) {
            if (pages.getChildAt(i) instanceof WebView) ((WebView) pages.getChildAt(i)).destroy();
        }
        if (printing != null) printing.destroy();
        if (!isFinishing()) return;
        file.delete();
        // 끝없이 도는 문서는 창을 닫아도 계속 돈다. 저장한 것을 지운 뒤 프로세스째 끝낸다
        if (webViewReady) forgetEverything(() -> Process.killProcess(Process.myPid()));
    }

    private class PageClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView page, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (INSIDE.contains(uri.getScheme())) return null;
            if ("GET".equals(request.getMethod())) {
                if (isDocument(uri)) return document();
                if (!request.isForMainFrame()) {
                    Bundle fetched = getContentResolver()
                        .call(Uri.parse("content://" + getPackageName() + ".htmlfetch"), HtmlFetchProvider.FETCH, uri.toString(), null);
                    if (fetched != null) return fetchedFile(fetched);
                }
            }
            if (!"/favicon.ico".equals(uri.getPath())) refuse(page, request);
            // 화면 전체를 옮기려던 것이면 204 로 답해 보던 문서를 그대로 둔다
            return request.isForMainFrame() ? empty(204, "No Content") : empty(403, "Blocked");
        }

        private WebResourceResponse document() {
            try {
                return new WebResourceResponse("text/html", null, new FileInputStream(file));
            } catch (IOException e) {
                return empty(404, "Not Found");
            }
        }

        private WebResourceResponse fetchedFile(Bundle fetched) {
            ParcelFileDescriptor body = BundleCompat.getParcelable(fetched, HtmlFetchProvider.BODY, ParcelFileDescriptor.class);
            if (body == null) {
                tell(NOT_FETCHED);
                return empty(504, "Not Fetched");
            }
            return new WebResourceResponse(
                null, null, 200, "OK",
                Map.of("Content-Type", fetched.getString(HtmlFetchProvider.TYPE, "")),
                new ParcelFileDescriptor.AutoCloseInputStream(body)
            );
        }

        private WebResourceResponse empty(int status, String reason) {
            return new WebResourceResponse("text/plain", null, status, reason, Map.of(), new ByteArrayInputStream(new byte[0]));
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView page, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (INSIDE.contains(uri.getScheme()) || isDocument(uri)) return false;
            refuse(page, request);
            return true;
        }

        private void refuse(WebView page, WebResourceRequest request) {
            tell(BLOCKED);
            if (request.isForMainFrame()) page.post(() -> closeIfEmpty(page));
        }

        @Override
        public boolean onRenderProcessGone(WebView page, RenderProcessGoneDetail detail) {
            if (!isFinishing()) {
                Toast.makeText(getApplicationContext(), "문서를 보여 주지 못해서 닫았어요", Toast.LENGTH_LONG).show();
                finish();
            }
            return true;
        }
    }

    private class PageChrome extends WebChromeClient {

        @Override
        public boolean onCreateWindow(WebView opener, boolean isDialog, boolean isUserGesture, Message result) {
            if (pages.getChildCount() > 1) return false;
            WebView popup = addPage();
            ((WebView.WebViewTransport) result.obj).setWebView(popup);
            result.sendToTarget();
            // 빈 새 창(about:blank)에는 addDocumentStartJavaScript 가 듣지 않는다. 창이 이어진 뒤에 직접 넣는다
            popup.post(() -> popup.evaluateJavascript(fitScript, null));
            return true;
        }

        @Override
        public void onCloseWindow(WebView page) {
            if (pages.indexOfChild(page) == 1) closePopup();
        }

        // 기본 창은 제목에 https://doc.invalid 를 적는다. 모르는 주소가 보이지 않게 직접 띄운다
        @Override
        public boolean onJsAlert(WebView page, String url, String message, JsResult result) {
            return ask(message, result, false, null);
        }

        @Override
        public boolean onJsConfirm(WebView page, String url, String message, JsResult result) {
            return ask(message, result, true, null);
        }

        @Override
        public boolean onJsPrompt(WebView page, String url, String message, String value, JsPromptResult result) {
            EditText field = new EditText(HtmlActivity.this);
            field.setText(value);
            field.setTextSize(20);
            return ask(message, result, true, field);
        }

        @Override
        public boolean onJsBeforeUnload(WebView page, String url, String message, JsResult result) {
            result.confirm();
            return true;
        }

        private boolean ask(String message, JsResult result, boolean canCancel, EditText field) {
            if (isFinishing()) {
                result.cancel();
                return true;
            }
            AlertDialog.Builder builder = new AlertDialog.Builder(HtmlActivity.this)
                .setMessage(message)
                .setView(field)
                .setPositiveButton("확인", (dialog, which) -> {
                    if (field == null) result.confirm();
                    else ((JsPromptResult) result).confirm(field.getText().toString());
                })
                // 답하지 않고 닫았을 때. 이미 답했으면 아무 일도 하지 않는다
                .setOnDismissListener(dialog -> result.cancel());
            if (canCancel) builder.setNegativeButton("취소", null);
            // 알림을 끝없이 띄우는 나쁜 문서에서도 나갈 수 있게 한다
            if (++dialogs > 3) builder.setNeutralButton("문서 닫기", (dialog, which) -> finish());
            enlarge(builder.show());
            return true;
        }
    }
}
