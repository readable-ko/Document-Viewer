package io.github.readable_ko.docviewer;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 앱 안의 플러그인은 super.onCreate 전에 등록해야 한다
        registerPlugin(IncomingFilePlugin.class);
        registerPlugin(AiPlugin.class);
        registerPlugin(HtmlPlugin.class);
        registerPlugin(PdfPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
