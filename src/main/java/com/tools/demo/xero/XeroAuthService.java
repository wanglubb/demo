package com.tools.demo.xero;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.Map;

import org.springframework.stereotype.Service;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * 授权链接、换票、刷新和连接入库。令牌只写 Redis。
 */
@Service
public class XeroAuthService {

    static final String SCOPES = String.join(" ",
            "openid", "profile", "email", "offline_access",
            "accounting.settings", "accounting.settings.read",
            "accounting.contacts", "accounting.contacts.read",
            "accounting.invoices", "accounting.invoices.read",
            "accounting.payments", "accounting.payments.read",
            "accounting.banktransactions", "accounting.banktransactions.read",
            "accounting.manualjournals", "accounting.manualjournals.read",
            "accounting.attachments", "accounting.attachments.read",
            "accounting.budgets.read",
            "accounting.reports.aged.read",
            "accounting.reports.balancesheet.read",
            "accounting.reports.banksummary.read",
            "accounting.reports.budgetsummary.read",
            "accounting.reports.executivesummary.read",
            "accounting.reports.profitandloss.read",
            "accounting.reports.trialbalance.read",
            "accounting.reports.taxreports.read",
            "accounting.reports.tenninetynine.read",
            "payroll.employees", "payroll.employees.read",
            "payroll.payruns", "payroll.payruns.read",
            "payroll.payslip", "payroll.payslip.read",
            "payroll.settings", "payroll.settings.read",
            "payroll.timesheets", "payroll.timesheets.read",
            "files", "files.read",
            "assets", "assets.read",
            "projects", "projects.read");

    private final XeroProperties properties;
    private final XeroTokenStore tokenStore;
    private final XeroRemote remote;
    private final XeroTenantDao tenantDao;
    private final SecureRandom random = new SecureRandom();

    public XeroAuthService(XeroProperties properties, XeroTokenStore tokenStore, XeroRemote remote,
            XeroTenantDao tenantDao) {
        this.properties = properties;
        this.tokenStore = tokenStore;
        this.remote = remote;
        this.tenantDao = tenantDao;
    }

    /**
     * 生成带 scope 和本次 state 的授权地址。
     */
    public String authorizeUrl() {
        String state = HexFormat.of().formatHex(random.generateSeed(16));
        tokenStore.saveState(state);
        return "https://login.xero.com/identity/connect/authorize?response_type=code"
                + "&client_id=" + enc(properties.getClientId())
                + "&redirect_uri=" + enc(properties.getRedirectUri())
                + "&scope=" + enc(SCOPES)
                + "&state=" + enc(state);
    }

    /**
     * 校验 state，换令牌，并把 connections 写入租户表。成功返回 true。
     */
    public boolean completeCallback(String code, String state, String error) {
        if (error != null && !error.isBlank()) {
            return false;
        }
        if (code == null || code.isBlank() || !tokenStore.consumeState(state)) {
            return false;
        }
        String form = "grant_type=authorization_code&code=" + enc(code)
                + "&redirect_uri=" + enc(properties.getRedirectUri());
        XeroHttpResult token;
        try {
            token = remote.token(basic(), form);
        } catch (XeroException ex) {
            return false;
        }
        if (token.getStatus() != 200 || token.getJson() == null || !token.getJson().hasNonNull("access_token")) {
            return false;
        }
        saveToken(token.getJson());
        try {
            XeroHttpResult connections = remote.connections(token.getJson().get("access_token").asText());
            if (connections.getStatus() != 200 || connections.getJson() == null || !connections.getJson().isArray()) {
                return true;
            }
            for (JsonNode item : connections.getJson()) {
                String tenantId = text(item, "tenantId");
                String connectionId = text(item, "id");
                if (tenantId.isBlank() || connectionId.isBlank()) {
                    continue;
                }
                tenantDao.upsert(connectionId, tenantId, text(item, "tenantType"), text(item, "tenantName"));
            }
        } catch (RuntimeException ex) {
            return false;
        }
        return true;
    }

    public boolean authorized() {
        return tokenStore.hasOauth();
    }

    /**
     * 取可用的 access token。过期则刷新；只有 Xero 明确拒绝时才清掉 Redis。
     */
    public String accessToken() {
        Map<String, Object> session = tokenStore.readOauth();
        if (session == null) {
            throw new XeroException(401, "尚未授权，请从 APP授权 进入 Xero。");
        }
        if (expiresAt(session) > System.currentTimeMillis() + 60_000) {
            return String.valueOf(session.get("accessToken"));
        }
        return refresh();
    }

    private String refresh() {
        if (tokenStore.tryLock()) {
            try {
                Map<String, Object> latest = tokenStore.readOauth();
                if (latest == null) {
                    throw new XeroException(401, "尚未授权，请从 APP授权 进入 Xero。");
                }
                if (expiresAt(latest) > System.currentTimeMillis() + 60_000) {
                    return String.valueOf(latest.get("accessToken"));
                }
                String form = "grant_type=refresh_token&refresh_token=" + enc(String.valueOf(latest.get("refreshToken")));
                XeroHttpResult result;
                try {
                    result = remote.token(basic(), form);
                } catch (XeroException ex) {
                    throw ex;
                }
                if (result.getStatus() == 200 && result.getJson() != null && result.getJson().hasNonNull("access_token")) {
                    saveToken(result.getJson());
                    return result.getJson().get("access_token").asText();
                }
                if (result.getStatus() == 400 || result.getStatus() == 401) {
                    tokenStore.clearOauth();
                    throw new XeroException(401, "授权已失效，请从 APP授权 重新进入 Xero。");
                }
                throw new XeroException(502, "刷新授权失败");
            } finally {
                tokenStore.unlock();
            }
        }
        for (int i = 0; i < 10; i++) {
            try {
                Thread.sleep(300);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                break;
            }
            Map<String, Object> latest = tokenStore.readOauth();
            if (latest != null && expiresAt(latest) > System.currentTimeMillis() + 30_000) {
                return String.valueOf(latest.get("accessToken"));
            }
        }
        throw new XeroException(503, "正在刷新授权，请重试");
    }

    private void saveToken(JsonNode json) {
        long expiresIn = json.path("expires_in").asLong(1800);
        tokenStore.saveOauth(
                json.get("access_token").asText(),
                json.path("refresh_token").asText(""),
                expiresIn,
                json.path("scope").asText(""));
    }

    private String basic() {
        return XeroRemote.basic(properties.getClientId(), properties.getClientSecret());
    }

    private static long expiresAt(Map<String, Object> session) {
        Object value = session.get("accessExpiresAt");
        if (value instanceof Number number) {
            return number.longValue();
        }
        return 0;
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? "" : value.asText();
    }

    private static String enc(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8).replace("+", "%20");
    }
}
