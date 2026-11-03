package com.tools.demo.xero;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.stereotype.Service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 按页头组织代理 Xero 会计接口。租户不在表里或路径 ID 为空时不请求 Xero。
 */
@Service
public class XeroApiService {

    private final XeroAuthService authService;
    private final XeroRemote remote;
    private final XeroTenantDao tenantDao;
    private final XeroOperationLogDao operationLogDao;
    private final ObjectMapper objectMapper;

    public XeroApiService(XeroAuthService authService, XeroRemote remote, XeroTenantDao tenantDao,
            XeroOperationLogDao operationLogDao, ObjectMapper objectMapper) {
        this.authService = authService;
        this.remote = remote;
        this.tenantDao = tenantDao;
        this.operationLogDao = operationLogDao;
        this.objectMapper = objectMapper;
    }

    /**
     * 读取当前组织的一个会计资源。不写操作记录。
     */
    public XeroHttpResult read(String tenantId, String pathAndQuery) {
        requireTenant(tenantId);
        String token = authService.accessToken();
        return remote.accounting("GET", pathAndQuery, token, tenantId, null);
    }

    /**
     * 新建联系人。
     */
    public XeroHttpResult createContact(Map<String, Object> form) {
        requireText(form, "name", "名称");
        return write(form, "CREATE_CONTACT", "PUT", "/Contacts", "Contact", "Contacts", "ContactID",
                XeroPayloads.contact(null, form), "联系人 " + text(form, "name"));
    }

    /**
     * 更新联系人。路径 ID 为空时不请求 Xero。
     */
    public XeroHttpResult updateContact(String contactId, Map<String, Object> form) {
        requireId(contactId);
        requireText(form, "name", "名称");
        return write(form, "UPDATE_CONTACT", "POST", "/Contacts/" + contactId, "Contact", "Contacts", "ContactID",
                XeroPayloads.contact(contactId, form), "联系人 " + text(form, "name"));
    }

    /**
     * 新建销售发票或采购账单。请求体不带 InvoiceID。
     */
    public XeroHttpResult createInvoice(Map<String, Object> form) {
        requireText(form, "type", "类型");
        requireText(form, "contactId", "联系人");
        requireText(form, "date", "日期");
        requireText(form, "dueDate", "到期日");
        return write(form, "CREATE_INVOICE", "PUT", "/Invoices", "Invoice", "Invoices", "InvoiceID",
                XeroPayloads.invoice(null, form),
                text(form, "type") + " " + text(form, "invoiceNumber"));
    }

    /**
     * 更新已有发票或账单。
     */
    public XeroHttpResult updateInvoice(String invoiceId, Map<String, Object> form) {
        requireId(invoiceId);
        requireText(form, "type", "类型");
        requireText(form, "contactId", "联系人");
        return write(form, "UPDATE_INVOICE", "POST", "/Invoices/" + invoiceId, "Invoice", "Invoices", "InvoiceID",
                XeroPayloads.invoice(invoiceId, form),
                text(form, "type") + " " + invoiceId);
    }

    /**
     * 新建一笔收付款。usePut 为 true 时走 PUT 并包进数组。
     */
    public XeroHttpResult createPayment(Map<String, Object> form, boolean usePut) {
        requireText(form, "invoiceId", "发票");
        requireText(form, "accountId", "银行账户");
        requireText(form, "date", "日期");
        if (form.get("amount") == null) {
            throw new XeroException(400, "金额不能为空");
        }
        String method = usePut ? "PUT" : "POST";
        return write(form, "CREATE_PAYMENT", method, "/Payments", "Payment", "Payments", "PaymentID",
                XeroPayloads.payment(usePut, form),
                "付款 " + text(form, "amount") + (usePut ? " PUT" : " POST"));
    }

    /**
     * 新建银行收支。未勾选已对账时请求体不带 IsReconciled。
     */
    public XeroHttpResult createBankTransaction(Map<String, Object> form) {
        requireText(form, "type", "类型");
        requireText(form, "contactId", "联系人");
        requireText(form, "bankAccountId", "银行账户");
        requireText(form, "date", "日期");
        return write(form, "CREATE_BANK_TRANSACTION", "POST", "/BankTransactions", "BankTransaction",
                "BankTransactions", "BankTransactionID",
                XeroPayloads.bankTransaction(form),
                text(form, "type"));
    }

    /**
     * 新建账户间转账。Xero 侧使用 PUT。
     */
    public XeroHttpResult createBankTransfer(Map<String, Object> form) {
        requireText(form, "fromBankAccountId", "转出账户");
        requireText(form, "toBankAccountId", "转入账户");
        requireText(form, "date", "日期");
        if (text(form, "fromBankAccountId").equals(text(form, "toBankAccountId"))) {
            throw new XeroException(400, "转出和转入不能是同一个账户");
        }
        return write(form, "CREATE_BANK_TRANSFER", "PUT", "/BankTransfers", "BankTransfer", "BankTransfers",
                "BankTransferID", XeroPayloads.bankTransfer(form), "转账 " + text(form, "amount"));
    }

    private XeroHttpResult write(Map<String, Object> form, String action, String method, String path,
            String resourceType, String arrayName, String idField, Object payload, String summary) {
        String tenantId = text(form, "tenantId");
        requireTenant(tenantId);
        String json;
        try {
            json = objectMapper.writeValueAsString(payload);
        } catch (Exception ex) {
            throw new XeroException(400, "请求无法序列化");
        }
        String token = authService.accessToken();
        XeroHttpResult result;
        try {
            result = remote.accounting(method, path, token, tenantId, json);
        } catch (XeroException ex) {
            operationLogDao.insert(tenantId, tenantDao.nameOf(tenantId), action, method, path, resourceType, null,
                    summary, ex.getStatus(), false, ex.getMessage());
            throw ex;
        }
        String resourceId = resourceId(result.getJson(), arrayName, idField);
        String error = failureText(result, arrayName);
        boolean success = (result.getStatus() == 200 || result.getStatus() == 201) && error == null;
        operationLogDao.insert(tenantId, tenantDao.nameOf(tenantId), action, method, path, resourceType, resourceId,
                summary, result.getStatus(), success, error);
        return result;
    }

    private void requireTenant(String tenantId) {
        if (tenantId == null || tenantId.isBlank()) {
            throw new XeroException(400, "请先选择组织");
        }
        if (!tenantDao.exists(tenantId)) {
            throw new XeroException(400, "该组织不在已授权列表中");
        }
    }

    private static void requireId(String id) {
        if (id == null || id.isBlank()) {
            throw new XeroException(400, "请先选择一条单据");
        }
    }

    private static void requireText(Map<String, Object> form, String key, String label) {
        if (text(form, key).isBlank()) {
            throw new XeroException(400, label + "不能为空");
        }
    }

    private static String text(Map<String, Object> form, String key) {
        Object value = form.get(key);
        return value == null ? "" : String.valueOf(value).trim();
    }

    private static String resourceId(JsonNode json, String arrayName, String idField) {
        JsonNode node = first(json, arrayName);
        if (node == null) {
            return null;
        }
        JsonNode id = node.get(idField);
        return id == null || id.isNull() ? null : id.asText();
    }

    private static String failureText(XeroHttpResult result, String arrayName) {
        JsonNode json = result.getJson();
        JsonNode node = first(json, arrayName);
        if (node != null) {
            if (node.path("HasErrors").asBoolean(false) || "ERROR".equals(node.path("Status").asText())) {
                JsonNode errors = node.get("ValidationErrors");
                return errors == null ? "Xero 校验失败" : errors.toString();
            }
            JsonNode errors = node.get("ValidationErrors");
            if (errors != null && errors.isArray() && !errors.isEmpty()) {
                return errors.toString();
            }
        }
        if (result.getStatus() == 200 || result.getStatus() == 201) {
            return null;
        }
        if (json != null && json.hasNonNull("Message")) {
            return json.get("Message").asText();
        }
        String raw = result.getRaw();
        return raw == null || raw.isBlank() ? "Xero 返回 " + result.getStatus() : raw;
    }

    private static JsonNode first(JsonNode json, String arrayName) {
        if (json == null || json.isNull()) {
            return null;
        }
        JsonNode array = json.get(arrayName);
        if (array != null && array.isArray() && !array.isEmpty()) {
            return array.get(0);
        }
        if (json.isObject()) {
            return json;
        }
        return null;
    }

    /**
     * 给页面的统一外壳：HTTP 状态和 Xero 正文。
     */
    public Map<String, Object> bodyOf(XeroHttpResult result) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", result.getStatus());
        if (result.getJson() != null) {
            body.put("body", result.getJson());
        } else {
            body.put("body", result.getRaw());
        }
        return body;
    }
}
