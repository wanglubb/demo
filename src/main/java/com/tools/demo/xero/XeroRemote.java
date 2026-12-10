package com.tools.demo.xero;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;

import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 访问 Xero 的换票、连接、会计和澳洲工资接口。三条基址分开。不记录令牌和密钥。
 */
@Component
public class XeroRemote {

    static final String TOKEN_URL = "https://identity.xero.com/connect/token";
    static final String CONNECTIONS_URL = "https://api.xero.com/connections";
    static final String ACCOUNTING = "https://api.xero.com/api.xro/2.0";
    static final String PAYROLL = "https://api.xero.com/payroll.xro/1.0";

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(20))
            .build();

    public XeroRemote(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    /**
     * 用授权码或刷新令牌换票。
     */
    public XeroHttpResult token(String basic, String form) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(TOKEN_URL))
                .timeout(Duration.ofSeconds(30))
                .header("Authorization", "Basic " + basic)
                .header("Content-Type", "application/x-www-form-urlencoded")
                .header("Accept", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(form))
                .build();
        return send(request);
    }

    /**
     * 查询本次授权连上的组织。不带 tenantId，也不带 authEventId。
     */
    public XeroHttpResult connections(String accessToken) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(CONNECTIONS_URL))
                .timeout(Duration.ofSeconds(30))
                .header("Authorization", "Bearer " + accessToken)
                .header("Accept", "application/json")
                .GET()
                .build();
        return send(request);
    }

    /**
     * 调用会计接口。业务请求都带当前组织的 tenantId。
     */
    public XeroHttpResult accounting(String method, String pathAndQuery, String accessToken, String tenantId,
            String json) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(ACCOUNTING + pathAndQuery))
                .timeout(Duration.ofSeconds(40))
                .header("Authorization", "Bearer " + accessToken)
                .header("Accept", "application/json")
                .header("Xero-tenant-id", tenantId)
                .header("User-Agent", "demo-xero");
        if (json == null) {
            builder.method(method, HttpRequest.BodyPublishers.noBody());
        } else {
            builder.header("Content-Type", "application/json");
            builder.method(method, HttpRequest.BodyPublishers.ofString(json));
        }
        return send(builder.build());
    }

    /**
     * 调用澳洲工资接口。请求头与会计接口相同，基址不同。
     */
    public XeroHttpResult payroll(String method, String pathAndQuery, String accessToken, String tenantId,
            String json) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(PAYROLL + pathAndQuery))
                .timeout(Duration.ofSeconds(40))
                .header("Authorization", "Bearer " + accessToken)
                .header("Accept", "application/json")
                .header("Xero-tenant-id", tenantId)
                .header("User-Agent", "demo-xero");
        if (json == null) {
            builder.method(method, HttpRequest.BodyPublishers.noBody());
        } else {
            builder.header("Content-Type", "application/json");
            builder.method(method, HttpRequest.BodyPublishers.ofString(json));
        }
        return send(builder.build());
    }

    /**
     * 组装 Basic 认证，不记录原文。
     */
    public static String basic(String clientId, String clientSecret) {
        String pair = clientId + ":" + clientSecret;
        return Base64.getEncoder().encodeToString(pair.getBytes(StandardCharsets.UTF_8));
    }

    private XeroHttpResult send(HttpRequest request) {
        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            String raw = response.body() == null ? "" : response.body();
            JsonNode json = null;
            if (!raw.isBlank()) {
                try {
                    json = objectMapper.readTree(raw);
                } catch (Exception ignored) {
                    json = null;
                }
            }
            return new XeroHttpResult(response.statusCode(), raw, json);
        } catch (HttpTimeoutException ex) {
            throw new XeroException(504, "Xero 请求超时");
        } catch (XeroException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new XeroException(502, "连接 Xero 失败");
        }
    }
}
