package com.tools.demo.xero;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 澳洲工资接口。读不记日志；写入只在请求已经发往 Xero 之后记日志。
 */
@Service
public class XeroPayrollService {

    private static final TypeReference<LinkedHashMap<String, Object>> MAP_TYPE = new TypeReference<>() {
    };
    private static final TypeReference<List<Map<String, Object>>> LIST_TYPE = new TypeReference<>() {
    };

    private final XeroAuthService authService;
    private final XeroRemote remote;
    private final XeroTenantDao tenantDao;
    private final XeroOperationLogDao operationLogDao;
    private final ObjectMapper objectMapper;

    public XeroPayrollService(XeroAuthService authService, XeroRemote remote, XeroTenantDao tenantDao,
            XeroOperationLogDao operationLogDao, ObjectMapper objectMapper) {
        this.authService = authService;
        this.remote = remote;
        this.tenantDao = tenantDao;
        this.operationLogDao = operationLogDao;
        this.objectMapper = objectMapper;
    }

    /**
     * 读取一个澳洲工资资源。不写操作记录。
     */
    public XeroHttpResult read(String tenantId, String pathAndQuery) {
        requireTenant(tenantId);
        return remote.payroll("GET", pathAndQuery, authService.accessToken(), tenantId, null);
    }

    /**
     * 新建或更新员工。更新前先读出原记录，再合并可写字段。
     */
    public XeroHttpResult saveEmployee(Map<String, Object> form, String employeeId) {
        String tenantId = tenantId(form);
        Map<String, Object> existing = null;
        if (employeeId != null) {
            XeroHttpResult current = read(tenantId, "/Employees/" + XeroPayrollPayloads.safeId(employeeId));
            if (current.getStatus() != 200) {
                return current;
            }
            existing = mapOf(XeroPayrollPayloads.firstRecord(current.getJson(), "Employees"), "没有找到这个员工");
        }
        Map<String, Object> item = XeroPayrollPayloads.employee(existing, form, employeeId);
        String action = employeeId == null ? "CREATE_EMPLOYEE" : "UPDATE_EMPLOYEE";
        return write(tenantId, action, "/Employees", "Employee", "Employees", "EmployeeID", List.of(item),
                "员工 " + item.get("FirstName") + " " + item.get("LastName"));
    }

    /**
     * 新增或修改一条工资项。提交前重新读取，并带上这一类的全部记录。
     */
    public XeroHttpResult savePayItem(Map<String, Object> form) {
        String tenantId = tenantId(form);
        XeroHttpResult current = read(tenantId, "/PayItems");
        if (current.getStatus() != 200) {
            return current;
        }
        Map<String, Object> body = XeroPayrollPayloads.mergePayItem(current.getJson(), null, form);
        return write(tenantId, text(form, "itemId").isBlank() ? "CREATE_PAY_ITEM" : "UPDATE_PAY_ITEM",
                "/PayItems", "PayItem", "PayItems", null, body, text(form, "kind") + " " + text(form, "name"));
    }

    /**
     * 新建或更新工资日历。
     */
    public XeroHttpResult saveCalendar(Map<String, Object> form, String calendarId) {
        String tenantId = tenantId(form);
        List<Map<String, Object>> body = XeroPayrollPayloads.calendar(form, calendarId);
        String action = calendarId == null ? "CREATE_PAYROLL_CALENDAR" : "UPDATE_PAYROLL_CALENDAR";
        return write(tenantId, action, "/PayrollCalendars", "PayrollCalendar", "PayrollCalendars",
                "PayrollCalendarID", body, "工资日历 " + text(form, "name"));
    }

    /**
     * 新建或更新养老金基金。
     */
    public XeroHttpResult saveSuperFund(Map<String, Object> form, String superFundId) {
        String tenantId = tenantId(form);
        List<Map<String, Object>> body = XeroPayrollPayloads.superFund(form, superFundId);
        String action = superFundId == null ? "CREATE_SUPER_FUND" : "UPDATE_SUPER_FUND";
        return write(tenantId, action, "/SuperFunds", "SuperFund", "SuperFunds", "SuperFundID", body,
                "养老金基金 " + text(form, "name") + text(form, "usi"));
    }

    /**
     * 新建或更新工时。更新前先读出原工时，避免丢掉其他收入行。
     */
    public XeroHttpResult saveTimesheet(Map<String, Object> form, String timesheetId) {
        String tenantId = tenantId(form);
        Map<String, Object> existing = null;
        if (timesheetId != null) {
            XeroHttpResult current = read(tenantId, "/Timesheets/" + XeroPayrollPayloads.safeId(timesheetId));
            if (current.getStatus() != 200) {
                return current;
            }
            existing = mapOf(XeroPayrollPayloads.firstRecord(current.getJson(), "Timesheets"), "没有找到这张工时");
        }
        List<Map<String, Object>> body = XeroPayrollPayloads.timesheet(existing, form, timesheetId);
        String action = timesheetId == null ? "CREATE_TIMESHEET" : "UPDATE_TIMESHEET";
        return write(tenantId, action, "/Timesheets", "Timesheet", "Timesheets", "TimesheetID", body,
                "工时 " + text(form, "employeeId"));
    }

    /**
     * 新建一张草稿工资单。请求体里不放过账状态。
     */
    public XeroHttpResult createPayRun(Map<String, Object> form) {
        String tenantId = tenantId(form);
        List<Map<String, Object>> body = XeroPayrollPayloads.payRunCreate(form);
        return write(tenantId, "CREATE_PAY_RUN", "/PayRuns", "PayRun", "PayRuns", "PayRunID", body,
                "工资单 " + text(form, "payrollCalendarId"));
    }

    /**
     * 修改草稿工资单的期间和付款日。
     */
    public XeroHttpResult updatePayRun(Map<String, Object> form, String payRunId) {
        String tenantId = tenantId(form);
        JsonNode existing = loadPayRun(tenantId, payRunId);
        List<Map<String, Object>> body = XeroPayrollPayloads.payRunUpdate(existing, form);
        return write(tenantId, "UPDATE_PAY_RUN", "/PayRuns", "PayRun", "PayRuns", "PayRunID", body,
                "工资单 " + payRunId);
    }

    /**
     * 把草稿工资单过账。已过账的在组包前拒绝。
     */
    public XeroHttpResult postPayRun(String tenantId, String payRunId) {
        requireTenant(tenantId);
        JsonNode existing = loadPayRun(tenantId, payRunId);
        List<Map<String, Object>> body = XeroPayrollPayloads.payRunPost(existing);
        return write(tenantId, "POST_PAY_RUN", "/PayRuns", "PayRun", "PayRuns", "PayRunID", body,
                "过账工资单 " + payRunId);
    }

    /**
     * 修改草稿工资单上的一类工资条明细。空白新建不从这里走。
     */
    public XeroHttpResult savePayslip(Map<String, Object> form, String payslipId) {
        String tenantId = tenantId(form);
        String safePayslipId = XeroPayrollPayloads.safeId(payslipId);
        String payRunId = XeroPayrollPayloads.safeId(text(form, "payRunId"));
        JsonNode payRun = loadPayRun(tenantId, payRunId);
        if (!"DRAFT".equalsIgnoreCase(payRun.path("PayRunStatus").asText(""))) {
            throw new XeroException(400, "只有草稿工资单上的工资条可以修改");
        }
        if (!payRunHasPayslip(payRun, safePayslipId)) {
            throw new XeroException(400, "这张工资条不在这张草稿工资单上");
        }
        String lineType = text(form, "lineType");
        List<Map<String, Object>> lines = objectMapper.convertValue(form.get("lines"), LIST_TYPE);
        List<Map<String, Object>> body = XeroPayrollPayloads.payslipLines(lineType, lines);
        return write(tenantId, "UPDATE_PAYSLIP", "/Payslip/" + safePayslipId, "Payslip", "Payslip", "PayslipID",
                body, "工资条 " + safePayslipId);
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

    private JsonNode loadPayRun(String tenantId, String payRunId) {
        XeroHttpResult current = read(tenantId, "/PayRuns/" + XeroPayrollPayloads.safeId(payRunId));
        if (current.getStatus() != 200) {
            throw new XeroException(current.getStatus(), failureText(current, "PayRuns"));
        }
        JsonNode node = XeroPayrollPayloads.firstRecord(current.getJson(), "PayRuns");
        if (node == null) {
            throw new XeroException(404, "没有找到这张工资单");
        }
        return node;
    }

    private static boolean payRunHasPayslip(JsonNode payRun, String payslipId) {
        JsonNode slips = payRun.get("Payslips");
        if (slips == null || !slips.isArray()) {
            return false;
        }
        for (JsonNode slip : slips) {
            if (payslipId.equals(slip.path("PayslipID").asText())) {
                return true;
            }
        }
        return false;
    }

    private XeroHttpResult write(String tenantId, String action, String path, String resourceType, String arrayName,
            String idField, Object payload, String summary) {
        String json;
        try {
            json = objectMapper.writeValueAsString(payload);
        } catch (Exception ex) {
            throw new XeroException(400, "请求无法序列化");
        }
        XeroHttpResult result;
        try {
            result = remote.payroll("POST", path, authService.accessToken(), tenantId, json);
        } catch (XeroException ex) {
            operationLogDao.insert(tenantId, tenantDao.nameOf(tenantId), action, "POST", path, resourceType, null,
                    summary, ex.getStatus(), false, ex.getMessage());
            throw ex;
        }
        String resourceId = resourceId(result.getJson(), arrayName, idField);
        String error = failureText(result, arrayName);
        boolean success = (result.getStatus() == 200 || result.getStatus() == 201) && error == null;
        operationLogDao.insert(tenantId, tenantDao.nameOf(tenantId), action, "POST", path, resourceType, resourceId,
                summary, result.getStatus(), success, error);
        return result;
    }

    private Map<String, Object> mapOf(JsonNode node, String missing) {
        if (node == null || node.isNull()) {
            throw new XeroException(404, missing);
        }
        return objectMapper.convertValue(node, MAP_TYPE);
    }

    private String tenantId(Map<String, Object> form) {
        String tenantId = text(form, "tenantId");
        requireTenant(tenantId);
        return tenantId;
    }

    private void requireTenant(String tenantId) {
        if (tenantId == null || tenantId.isBlank()) {
            throw new XeroException(400, "请先选择组织");
        }
        if (!tenantDao.exists(tenantId)) {
            throw new XeroException(400, "该组织不在已授权列表中");
        }
    }

    private static String text(Map<String, Object> form, String key) {
        Object value = form.get(key);
        return value == null ? "" : String.valueOf(value).trim();
    }

    private static String resourceId(JsonNode json, String arrayName, String idField) {
        if (idField == null) {
            return null;
        }
        JsonNode node = XeroPayrollPayloads.firstRecord(json, arrayName);
        if (node == null) {
            return null;
        }
        JsonNode id = node.get(idField);
        return id == null || id.isNull() ? null : id.asText();
    }

    private static String failureText(XeroHttpResult result, String arrayName) {
        JsonNode json = result.getJson();
        JsonNode node = XeroPayrollPayloads.firstRecord(json, arrayName);
        if (node != null) {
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
}
