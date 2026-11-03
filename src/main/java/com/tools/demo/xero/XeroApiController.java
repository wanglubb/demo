package com.tools.demo.xero;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 对账页的业务接口。与授权回调、工作台登录分开。
 */
@RestController
@RequestMapping("/xero/api")
public class XeroApiController {

    private final XeroTenantDao tenantDao;
    private final XeroAuthService authService;
    private final XeroApiService apiService;

    public XeroApiController(XeroTenantDao tenantDao, XeroAuthService authService, XeroApiService apiService) {
        this.tenantDao = tenantDao;
        this.authService = authService;
        this.apiService = apiService;
    }

    /**
     * 页头组织列表，只读租户表。
     */
    @GetMapping("/tenants")
    public Map<String, Object> tenants() {
        return Map.of("tenants", tenantDao.list());
    }

    /**
     * 是否已有令牌。不返回令牌本身。
     */
    @GetMapping("/auth-status")
    public Map<String, Object> authStatus() {
        return Map.of("authorized", authService.authorized());
    }

    /**
     * 当前组织信息。进入主页时默认调用。
     */
    @GetMapping("/organisation")
    public ResponseEntity<Map<String, Object>> organisation(@RequestParam("tenantId") String tenantId) {
        return read(tenantId, "/Organisation");
    }

    /**
     * 联系人当前页。
     */
    @GetMapping("/contacts")
    public ResponseEntity<Map<String, Object>> contacts(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "pageSize", defaultValue = "10") int pageSize,
            @RequestParam(value = "where", required = false) String where) {
        return read(tenantId, "/Contacts?" + listQuery(page, pageSize, where));
    }

    /**
     * 回读一张联系人。
     */
    @GetMapping("/contacts/{id}")
    public ResponseEntity<Map<String, Object>> contact(@RequestParam("tenantId") String tenantId, @PathVariable("id") String id) {
        requirePathId(id);
        return read(tenantId, "/Contacts/" + id);
    }

    /**
     * 新建联系人。
     */
    @PostMapping("/contacts")
    public ResponseEntity<Map<String, Object>> createContact(@RequestBody Map<String, Object> form) {
        return write(apiService.createContact(form));
    }

    /**
     * 更新联系人。
     */
    @PostMapping("/contacts/{id}")
    public ResponseEntity<Map<String, Object>> updateContact(@PathVariable("id") String id,
            @RequestBody Map<String, Object> form) {
        return write(apiService.updateContact(id, form));
    }

    /**
     * 发票和账单当前页。
     */
    @GetMapping("/invoices")
    public ResponseEntity<Map<String, Object>> invoices(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "pageSize", defaultValue = "10") int pageSize,
            @RequestParam(value = "type", required = false) String type,
            @RequestParam(value = "status", required = false) String status) {
        return read(tenantId, "/Invoices?" + listQuery(page, pageSize, whereOf(
                eq("Type", type),
                eq("Status", status))));
    }

    /**
     * 回读一张发票或账单，看尚欠和状态。
     */
    @GetMapping("/invoices/{id}")
    public ResponseEntity<Map<String, Object>> invoice(@RequestParam("tenantId") String tenantId, @PathVariable("id") String id) {
        requirePathId(id);
        return read(tenantId, "/Invoices/" + id);
    }

    /**
     * 新建销售发票或采购账单。
     */
    @PostMapping("/invoices")
    public ResponseEntity<Map<String, Object>> createInvoice(@RequestBody Map<String, Object> form) {
        return write(apiService.createInvoice(form));
    }

    /**
     * 更新发票或账单。
     */
    @PostMapping("/invoices/{id}")
    public ResponseEntity<Map<String, Object>> updateInvoice(@PathVariable("id") String id,
            @RequestBody Map<String, Object> form) {
        return write(apiService.updateInvoice(id, form));
    }

    /**
     * 收付款当前页。
     */
    @GetMapping("/payments")
    public ResponseEntity<Map<String, Object>> payments(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "pageSize", defaultValue = "10") int pageSize,
            @RequestParam(value = "status", required = false) String status,
            @RequestParam(value = "reconciled", required = false) String reconciled) {
        return read(tenantId, "/Payments?" + listQuery(page, pageSize, whereOf(
                eq("Status", status),
                boolEq("IsReconciled", reconciled))));
    }

    /**
     * 回读一笔收付款，看是否已对账。
     */
    @GetMapping("/payments/{id}")
    public ResponseEntity<Map<String, Object>> payment(@RequestParam("tenantId") String tenantId, @PathVariable("id") String id) {
        requirePathId(id);
        return read(tenantId, "/Payments/" + id);
    }

    /**
     * 用 POST 新建一笔收付款。
     */
    @PostMapping("/payments")
    public ResponseEntity<Map<String, Object>> createPayment(@RequestBody Map<String, Object> form) {
        return write(apiService.createPayment(form, false));
    }

    /**
     * 用 PUT 新建同一笔收付款。
     */
    @PutMapping("/payments")
    public ResponseEntity<Map<String, Object>> createPaymentPut(@RequestBody Map<String, Object> form) {
        return write(apiService.createPayment(form, true));
    }

    /**
     * 银行收支当前页。
     */
    @GetMapping("/bank-transactions")
    public ResponseEntity<Map<String, Object>> bankTransactions(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "pageSize", defaultValue = "10") int pageSize,
            @RequestParam(value = "type", required = false) String type,
            @RequestParam(value = "reconciled", required = false) String reconciled) {
        return read(tenantId, "/BankTransactions?" + listQuery(page, pageSize, whereOf(
                eq("Type", type),
                boolEq("IsReconciled", reconciled))));
    }

    /**
     * 回读一笔银行收支。
     */
    @GetMapping("/bank-transactions/{id}")
    public ResponseEntity<Map<String, Object>> bankTransaction(@RequestParam("tenantId") String tenantId, @PathVariable("id") String id) {
        requirePathId(id);
        return read(tenantId, "/BankTransactions/" + id);
    }

    /**
     * 新建银行收支。
     */
    @PostMapping("/bank-transactions")
    public ResponseEntity<Map<String, Object>> createBankTransaction(@RequestBody Map<String, Object> form) {
        return write(apiService.createBankTransaction(form));
    }

    /**
     * 转账当前页。
     */
    @GetMapping("/bank-transfers")
    public ResponseEntity<Map<String, Object>> bankTransfers(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "pageSize", defaultValue = "10") int pageSize) {
        return read(tenantId, "/BankTransfers?" + listQuery(page, pageSize, null));
    }

    /**
     * 回读一笔转账。
     */
    @GetMapping("/bank-transfers/{id}")
    public ResponseEntity<Map<String, Object>> bankTransfer(@RequestParam("tenantId") String tenantId, @PathVariable("id") String id) {
        requirePathId(id);
        return read(tenantId, "/BankTransfers/" + id);
    }

    /**
     * 新建转账。
     */
    @PostMapping("/bank-transfers")
    public ResponseEntity<Map<String, Object>> createBankTransfer(@RequestBody Map<String, Object> form) {
        return write(apiService.createBankTransfer(form));
    }

    /**
     * 科目列表，供表单下拉。bank=1 时只取银行科目。
     * where 的值是 Type=="BANK"，引号只编码一次。再编一次会变成 %2522，Xero 解一次后把 BANK 当成字段名。
     */
    @GetMapping("/accounts")
    public ResponseEntity<Map<String, Object>> accounts(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "bank", required = false) String bank) {
        if ("1".equals(bank) || "true".equalsIgnoreCase(bank)) {
            return read(tenantId, bankAccountsPath());
        }
        return read(tenantId, "/Accounts");
    }

    /**
     * 银行科目查询路径。URLEncoder 把引号编成 %22，此处不再套一层。
     */
    static String bankAccountsPath() {
        String where = "Type==\"BANK\"";
        return "/Accounts?where=" + URLEncoder.encode(where, StandardCharsets.UTF_8);
    }

    /**
     * 税码列表，供表单下拉。
     */
    @GetMapping("/tax-rates")
    public ResponseEntity<Map<String, Object>> taxRates(@RequestParam("tenantId") String tenantId) {
        return read(tenantId, "/TaxRates");
    }

    /**
     * 未发出的校验错误。不写操作记录。
     */
    @ExceptionHandler(XeroException.class)
    public ResponseEntity<Map<String, String>> handle(XeroException ex) {
        return ResponseEntity.status(ex.getStatus()).body(Map.of("message", ex.getMessage()));
    }

    private ResponseEntity<Map<String, Object>> read(String tenantId, String path) {
        return write(apiService.read(tenantId, path));
    }

    private ResponseEntity<Map<String, Object>> write(XeroHttpResult result) {
        return ResponseEntity.status(result.getStatus()).body(apiService.bodyOf(result));
    }

    private static int pageOf(int page) {
        return page < 1 ? 1 : page;
    }

    private static int sizeOf(int pageSize) {
        if (pageSize < 1) {
            return 10;
        }
        return Math.min(pageSize, 100);
    }

    /**
     * 列表查询串。固定带 page 与 pageSize；有 where 时再附上。
     */
    private static String listQuery(int page, int pageSize, String where) {
        String query = "page=" + pageOf(page) + "&pageSize=" + sizeOf(pageSize);
        if (where != null && !where.isBlank()) {
            query += "&where=" + URLEncoder.encode(where, StandardCharsets.UTF_8);
        }
        return query;
    }

    private static String whereOf(String... parts) {
        List<String> used = new ArrayList<>();
        for (String part : parts) {
            if (part != null && !part.isBlank()) {
                used.add(part);
            }
        }
        return used.isEmpty() ? null : String.join("&&", used);
    }

    private static String eq(String field, String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return field + "==\"" + value.replace("\"", "") + "\"";
    }

    private static String boolEq(String field, String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        if ("true".equalsIgnoreCase(value) || "false".equalsIgnoreCase(value)) {
            return field + "==" + value.toLowerCase();
        }
        return null;
    }

    private static void requirePathId(String id) {
        if (id == null || id.isBlank()) {
            throw new XeroException(400, "请先选择一条单据");
        }
    }
}
