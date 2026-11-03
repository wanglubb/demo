package com.tools.demo.xero;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 把页面字段收成 Xero 请求体。新建不放本资源 ID；未勾选已对账时不放 IsReconciled。
 */
public final class XeroPayloads {

    private XeroPayloads() {
    }

    /**
     * 新建或更新发票。invoiceId 为空表示新建。
     */
    public static Map<String, Object> invoice(String invoiceId, Map<String, Object> form) {
        Map<String, Object> item = new LinkedHashMap<>();
        if (invoiceId != null && !invoiceId.isBlank()) {
            item.put("InvoiceID", invoiceId);
        }
        item.put("Type", text(form, "type"));
        item.put("Contact", Map.of("ContactID", text(form, "contactId")));
        item.put("Date", text(form, "date"));
        item.put("DueDate", text(form, "dueDate"));
        putIfPresent(item, "InvoiceNumber", text(form, "invoiceNumber"));
        putIfPresent(item, "Reference", text(form, "reference"));
        item.put("LineAmountTypes", "Exclusive");
        item.put("Status", blankTo(text(form, "status"), "AUTHORISED"));
        item.put("LineItems", lines(form));
        return Map.of("Invoices", List.of(item));
    }

    /**
     * 新建或更新联系人。contactId 为空表示新建。
     */
    public static Map<String, Object> contact(String contactId, Map<String, Object> form) {
        Map<String, Object> item = new LinkedHashMap<>();
        if (contactId != null && !contactId.isBlank()) {
            item.put("ContactID", contactId);
        }
        item.put("Name", text(form, "name"));
        putIfPresent(item, "EmailAddress", text(form, "emailAddress"));
        putIfPresent(item, "FirstName", text(form, "firstName"));
        putIfPresent(item, "LastName", text(form, "lastName"));
        return Map.of("Contacts", List.of(item));
    }

    /**
     * 收付款。usePut 为 true 时包进 Payments 数组，否则是单笔对象。
     */
    public static Object payment(boolean usePut, Map<String, Object> form) {
        Map<String, Object> item = paymentItem(form);
        if (usePut) {
            return Map.of("Payments", List.of(item));
        }
        return item;
    }

    /**
     * 不挂发票的银行收支。只在勾选时带 IsReconciled。
     */
    public static Map<String, Object> bankTransaction(Map<String, Object> form) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("Type", text(form, "type"));
        item.put("Contact", Map.of("ContactID", text(form, "contactId")));
        item.put("BankAccount", Map.of("AccountID", text(form, "bankAccountId")));
        item.put("Date", text(form, "date"));
        putIfPresent(item, "Reference", text(form, "reference"));
        item.put("LineItems", lines(form));
        if (Boolean.TRUE.equals(form.get("isReconciled"))) {
            item.put("IsReconciled", true);
        }
        return Map.of("BankTransactions", List.of(item));
    }

    /**
     * 两个银行账户之间的转账。
     */
    public static Map<String, Object> bankTransfer(Map<String, Object> form) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("FromBankAccount", Map.of("AccountID", text(form, "fromBankAccountId")));
        item.put("ToBankAccount", Map.of("AccountID", text(form, "toBankAccountId")));
        item.put("Amount", number(form.get("amount")));
        item.put("Date", text(form, "date"));
        return item;
    }

    private static Map<String, Object> paymentItem(Map<String, Object> form) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("Invoice", Map.of("InvoiceID", text(form, "invoiceId")));
        item.put("Account", Map.of("AccountID", text(form, "accountId")));
        item.put("Date", text(form, "date"));
        item.put("Amount", number(form.get("amount")));
        putIfPresent(item, "Reference", text(form, "reference"));
        if (Boolean.TRUE.equals(form.get("isReconciled"))) {
            item.put("IsReconciled", true);
        }
        return item;
    }

    private static List<Map<String, Object>> lines(Map<String, Object> form) {
        Object raw = form.get("lines");
        if (!(raw instanceof List<?> list) || list.isEmpty()) {
            throw new XeroException(400, "至少需要一行明细");
        }
        List<Map<String, Object>> lines = new ArrayList<>();
        for (Object row : list) {
            if (!(row instanceof Map<?, ?> map)) {
                throw new XeroException(400, "明细格式不正确");
            }
            Map<String, Object> line = new LinkedHashMap<>();
            line.put("Description", text(map, "description"));
            line.put("Quantity", number(map.get("quantity")));
            line.put("UnitAmount", number(map.get("unitAmount")));
            line.put("AccountCode", text(map, "accountCode"));
            putIfPresent(line, "TaxType", text(map, "taxType"));
            lines.add(line);
        }
        return lines;
    }

    private static void putIfPresent(Map<String, Object> target, String key, String value) {
        if (value != null && !value.isBlank()) {
            target.put(key, value);
        }
    }

    private static String blankTo(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value;
    }

    private static String text(Map<?, ?> form, String key) {
        Object value = form.get(key);
        return value == null ? "" : String.valueOf(value).trim();
    }

    private static double number(Object value) {
        if (value instanceof Number number) {
            return number.doubleValue();
        }
        if (value == null || String.valueOf(value).isBlank()) {
            throw new XeroException(400, "金额或数量不能为空");
        }
        try {
            return Double.parseDouble(String.valueOf(value));
        } catch (NumberFormatException ex) {
            throw new XeroException(400, "金额或数量不是数字");
        }
    }
}
