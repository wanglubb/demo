package com.tools.demo.xero;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * 一次 Xero HTTP 调用的状态码和正文。
 */
class XeroHttpResult {

    private final int status;
    private final String raw;
    private final JsonNode json;

    XeroHttpResult(int status, String raw, JsonNode json) {
        this.status = status;
        this.raw = raw;
        this.json = json;
    }

    int getStatus() {
        return status;
    }

    String getRaw() {
        return raw;
    }

    JsonNode getJson() {
        return json;
    }
}
