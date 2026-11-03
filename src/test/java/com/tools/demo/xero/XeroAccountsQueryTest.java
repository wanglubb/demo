package com.tools.demo.xero;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

class XeroAccountsQueryTest {

    /**
     * 银行科目的 where 是 Type=="BANK"。引号只编码一次，原始查询里保留 %22，不能再变成 %2522。
     */
    @Test
    void bankAccountsWhereEncodesQuotesOnce() {
        String path = XeroApiController.bankAccountsPath();
        assertEquals("/Accounts?where=Type%3D%3D%22BANK%22", path);
        assertFalse(path.contains("%2522"));
        assertFalse(path.contains("\""));

        URI uri = URI.create("https://api.xero.com/api.xro/2.0" + path);
        assertEquals("where=Type%3D%3D%22BANK%22", uri.getRawQuery());
        String once = URLDecoder.decode(uri.getRawQuery().substring("where=".length()), StandardCharsets.UTF_8);
        assertEquals("Type==\"BANK\"", once);
    }
}
