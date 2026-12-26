package io.github.readable_ko.docviewer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.util.Map;
import org.junit.Test;

public class CompanyTest {

    private static final String BODY = "aB3_-aB3_-aB3_-aB3_-"; // 20글자
    private static final String OPENAI = "sk-" + BODY;
    private static final String CLAUDE = "sk-ant-" + BODY.substring(4);
    private static final String UPSTAGE = "up_" + BODY;

    @Test
    public void 키의_앞_글자로_회사를_알아본다() {
        assertEquals("openai", Company.of(OPENAI).id);
        assertEquals("openai", Company.of("sk-proj-" + BODY).id);
        assertEquals("claude", Company.of(CLAUDE).id);
        assertEquals("claude", Company.of("sk-ant-api03-" + BODY).id);
        assertEquals("upstage", Company.of(UPSTAGE).id);
    }

    @Test
    public void 키가_아닌_글은_어느_회사도_아니다() {
        for (String text : new String[] { null, "", "엉뚱한 글", "sk-", "up_short", "xx-" + BODY, "UP_" + BODY, " " + OPENAI, OPENAI + "\n", UPSTAGE + "가" }) {
            assertNull(text, Company.of(text));
        }
        assertNull(Company.of(OPENAI.substring(0, OPENAI.length() - 1)));
        assertNull(Company.of(UPSTAGE.substring(0, UPSTAGE.length() - 1)));
        // 짧게 잘린 Claude 키를 OpenAI 키로 읽으면 그 키가 OpenAI 로 간다
        assertNull(Company.of(CLAUDE.substring(0, CLAUDE.length() - 1)));
    }

    @Test
    public void 키는_그_회사의_주소로만_그_회사의_방식으로_간다() {
        assertEquals("https://api.openai.com/v1/chat/completions", Company.of(OPENAI).endpoint);
        assertEquals(Map.of("Authorization", "Bearer " + OPENAI), Company.of(OPENAI).headers(OPENAI));

        assertEquals("https://api.anthropic.com/v1/messages", Company.of(CLAUDE).endpoint);
        assertEquals(Map.of("x-api-key", CLAUDE, "anthropic-version", "2026-10-21"), Company.of(CLAUDE).headers(CLAUDE));

        assertEquals("https://api.upstage.ai/v1/chat/completions", Company.of(UPSTAGE).endpoint);
        assertEquals(Map.of("Authorization", "Bearer " + UPSTAGE), Company.of(UPSTAGE).headers(UPSTAGE));
    }
}
