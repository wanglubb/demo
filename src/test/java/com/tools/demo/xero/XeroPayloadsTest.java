package com.tools.demo.xero;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

class XeroPayloadsTest {

    /**
     * 新建采购账单不带 InvoiceID，类型是 ACCPAY。
     */
    @Test
    void createBillOmitsInvoiceId() {
        Map<String, Object> body = XeroPayloads.invoice(null, bill());
        Map<String, Object> invoice = first(body, "Invoices");
        assertFalse(invoice.containsKey("InvoiceID"));
        assertEquals("ACCPAY", invoice.get("Type"));
        assertEquals("AUTHORISED", invoice.get("Status"));
    }

    /**
     * 更新时路径上的 ID 同时放进请求体。
     */
    @Test
    void updateInvoiceKeepsSameId() {
        Map<String, Object> invoice = first(XeroPayloads.invoice("inv-1", bill()), "Invoices");
        assertEquals("inv-1", invoice.get("InvoiceID"));
    }

    /**
     * 未勾选已对账时，付款请求体没有 IsReconciled。勾选后才是 true。
     */
    @Test
    void paymentOmitsReconciledUnlessChecked() {
        Map<String, Object> form = payment();
        Map<String, Object> plain = (Map<String, Object>) XeroPayloads.payment(false, form);
        assertFalse(plain.containsKey("IsReconciled"));
        assertFalse(plain.containsKey("PaymentID"));

        form.put("isReconciled", true);
        @SuppressWarnings("unchecked")
        Map<String, Object> wrapped = (Map<String, Object>) XeroPayloads.payment(true, form);
        assertInstanceOf(Map.class, wrapped);
        Map<String, Object> item = first(wrapped, "Payments");
        assertEquals(true, item.get("IsReconciled"));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> first(Map<String, Object> body, String key) {
        return ((List<Map<String, Object>>) body.get(key)).get(0);
    }

    private static Map<String, Object> bill() {
        return Map.of(
                "type", "ACCPAY",
                "contactId", "contact-1",
                "date", "2026-10-29",
                "dueDate", "2026-10-29",
                "invoiceNumber", "BILL-1",
                "status", "AUTHORISED",
                "lines", List.of(Map.of(
                        "description", "面粉",
                        "quantity", 1,
                        "unitAmount", 10,
                        "accountCode", "300",
                        "taxType", "INPUT")));
    }

    private static Map<String, Object> payment() {
        return new java.util.LinkedHashMap<>(Map.of(
                "invoiceId", "inv-1",
                "accountId", "bank-1",
                "date", "2026-10-29",
                "amount", 10));
    }
}
