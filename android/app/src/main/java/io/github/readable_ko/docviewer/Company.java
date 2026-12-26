package io.github.readable_ko.docviewer;

import java.util.Map;

/**
 * AI 회사. 키를 보고 어느 회사 것인지 알아보고, 그 키를 어디로 어떻게 보낼지 정한다.
 * 화면은 회사 이름만 받고 주소를 정하지 못한다. 그래서 키가 다른 회사로 가지 않는다.
 */
enum Company {
    OPENAI("openai", "sk-(?!ant-)[A-Za-z0-9_-]{20,}", "https://api.openai.com/v1/chat/completions"),
    CLAUDE("claude", "sk-ant-[A-Za-z0-9_-]{16,}", "https://api.anthropic.com/v1/messages"),
    UPSTAGE("upstage", "up_[A-Za-z0-9_-]{20,}", "https://api.upstage.ai/v1/chat/completions");

    final String id; // 웹 쪽(src/ai/companies.ts)이 쓰는 이름
    final String endpoint;
    private final String keyPattern;

    Company(String id, String keyPattern, String endpoint) {
        this.id = id;
        this.keyPattern = keyPattern;
        this.endpoint = endpoint;
    }

    /** 키가 아니면 null */
    static Company of(String key) {
        for (Company company : values()) {
            if (key != null && key.matches(company.keyPattern)) return company;
        }
        return null;
    }

    Map<String, String> headers(String key) {
        if (this == CLAUDE) return Map.of("x-api-key", key, "anthropic-version", "2026-10-21");
        return Map.of("Authorization", "Bearer " + key);
    }
}
