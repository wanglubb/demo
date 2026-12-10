package com.tools.demo.xero;

import java.net.URI;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

/**
 * Xero 授权入口和回调。与工作台登录、开放接口分开。
 */
@Controller
public class XeroAuthController {

    private final XeroAuthService authService;

    public XeroAuthController(XeroAuthService authService) {
        this.authService = authService;
    }

    /**
     * 页头图标进入授权页。链接里带齐 scope 和本次 state。
     */
    @GetMapping("/xero/authorize")
    public ResponseEntity<Void> authorize() {
        return ResponseEntity.status(302).location(URI.create(authService.authorizeUrl())).build();
    }

    /**
     * 把完整的 https 授权地址交给页面。避免从 http 页面 302 时被改成 http。
     */
    @GetMapping("/xero/api/authorize-url")
    @ResponseBody
    public Map<String, String> authorizeUrl() {
        return Map.of("url", authService.authorizeUrl());
    }

    /**
     * 收下授权码。成功后进入 Xero 工作台，失败回到 APP授权。
     */
    @GetMapping("/xero/callback")
    public ResponseEntity<Void> callback(
            @RequestParam(value = "code", required = false) String code,
            @RequestParam(value = "state", required = false) String state,
            @RequestParam(value = "error", required = false) String error) {
        boolean ok = authService.completeCallback(code, state, error);
        String target = ok ? "/xero.html?app=xero" : "/xero.html?authError=1";
        return ResponseEntity.status(302).location(URI.create(target)).build();
    }
}
