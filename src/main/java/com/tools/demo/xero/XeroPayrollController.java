package com.tools.demo.xero;

import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 澳洲工资页面的接口。不进入会计读写。
 */
@RestController
@RequestMapping("/xero/api/payroll")
public class XeroPayrollController {

    private final XeroPayrollService payrollService;

    public XeroPayrollController(XeroPayrollService payrollService) {
        this.payrollService = payrollService;
    }

    /**
     * 员工当前页。只带 page。
     */
    @GetMapping("/employees")
    public ResponseEntity<Map<String, Object>> employees(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page) {
        return read(tenantId, "/Employees?" + XeroPayrollPayloads.pageQuery(page));
    }

    /**
     * 回读一名员工的全部字段。
     */
    @GetMapping("/employees/{id}")
    public ResponseEntity<Map<String, Object>> employee(@RequestParam("tenantId") String tenantId,
            @PathVariable("id") String id) {
        return read(tenantId, "/Employees/" + XeroPayrollPayloads.safeId(id));
    }

    /**
     * 新建员工。
     */
    @PostMapping("/employees")
    public ResponseEntity<Map<String, Object>> createEmployee(@RequestBody Map<String, Object> form) {
        return write(payrollService.saveEmployee(form, null));
    }

    /**
     * 更新员工。
     */
    @PostMapping("/employees/{id}")
    public ResponseEntity<Map<String, Object>> updateEmployee(@PathVariable("id") String id,
            @RequestBody Map<String, Object> form) {
        return write(payrollService.saveEmployee(form, id));
    }

    /**
     * 工资设置。官方只支持读取。
     */
    @GetMapping("/settings")
    public ResponseEntity<Map<String, Object>> settings(@RequestParam("tenantId") String tenantId) {
        return read(tenantId, "/Settings");
    }

    /**
     * 工资项。一次返回收入、扣款、休假、报销四类。
     */
    @GetMapping("/pay-items")
    public ResponseEntity<Map<String, Object>> payItems(@RequestParam("tenantId") String tenantId) {
        return read(tenantId, "/PayItems");
    }

    /**
     * 新增或修改一条工资项。服务端会整类回传。
     */
    @PostMapping("/pay-items")
    public ResponseEntity<Map<String, Object>> savePayItem(@RequestBody Map<String, Object> form) {
        return write(payrollService.savePayItem(form));
    }

    /**
     * 工资日历当前页。
     */
    @GetMapping("/calendars")
    public ResponseEntity<Map<String, Object>> calendars(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page) {
        return read(tenantId, "/PayrollCalendars?" + XeroPayrollPayloads.pageQuery(page));
    }

    /**
     * 回读一条工资日历。
     */
    @GetMapping("/calendars/{id}")
    public ResponseEntity<Map<String, Object>> calendar(@RequestParam("tenantId") String tenantId,
            @PathVariable("id") String id) {
        return read(tenantId, "/PayrollCalendars/" + XeroPayrollPayloads.safeId(id));
    }

    /**
     * 新建工资日历。
     */
    @PostMapping("/calendars")
    public ResponseEntity<Map<String, Object>> createCalendar(@RequestBody Map<String, Object> form) {
        return write(payrollService.saveCalendar(form, null));
    }

    /**
     * 更新工资日历。
     */
    @PostMapping("/calendars/{id}")
    public ResponseEntity<Map<String, Object>> updateCalendar(@PathVariable("id") String id,
            @RequestBody Map<String, Object> form) {
        return write(payrollService.saveCalendar(form, id));
    }

    /**
     * 养老金基金当前页。
     */
    @GetMapping("/super-funds")
    public ResponseEntity<Map<String, Object>> superFunds(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page) {
        return read(tenantId, "/SuperFunds?" + XeroPayrollPayloads.pageQuery(page));
    }

    /**
     * 回读一只养老金基金。
     */
    @GetMapping("/super-funds/{id}")
    public ResponseEntity<Map<String, Object>> superFund(@RequestParam("tenantId") String tenantId,
            @PathVariable("id") String id) {
        return read(tenantId, "/SuperFunds/" + XeroPayrollPayloads.safeId(id));
    }

    /**
     * 新建养老金基金。
     */
    @PostMapping("/super-funds")
    public ResponseEntity<Map<String, Object>> createSuperFund(@RequestBody Map<String, Object> form) {
        return write(payrollService.saveSuperFund(form, null));
    }

    /**
     * 更新养老金基金。
     */
    @PostMapping("/super-funds/{id}")
    public ResponseEntity<Map<String, Object>> updateSuperFund(@PathVariable("id") String id,
            @RequestBody Map<String, Object> form) {
        return write(payrollService.saveSuperFund(form, id));
    }

    /**
     * 工时当前页。
     */
    @GetMapping("/timesheets")
    public ResponseEntity<Map<String, Object>> timesheets(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page) {
        return read(tenantId, "/Timesheets?" + XeroPayrollPayloads.pageQuery(page));
    }

    /**
     * 回读一张工时。
     */
    @GetMapping("/timesheets/{id}")
    public ResponseEntity<Map<String, Object>> timesheet(@RequestParam("tenantId") String tenantId,
            @PathVariable("id") String id) {
        return read(tenantId, "/Timesheets/" + XeroPayrollPayloads.safeId(id));
    }

    /**
     * 新建工时。
     */
    @PostMapping("/timesheets")
    public ResponseEntity<Map<String, Object>> createTimesheet(@RequestBody Map<String, Object> form) {
        return write(payrollService.saveTimesheet(form, null));
    }

    /**
     * 更新工时。
     */
    @PostMapping("/timesheets/{id}")
    public ResponseEntity<Map<String, Object>> updateTimesheet(@PathVariable("id") String id,
            @RequestBody Map<String, Object> form) {
        return write(payrollService.saveTimesheet(form, id));
    }

    /**
     * 工资单当前页。可按草稿或已过账筛选。
     */
    @GetMapping("/pay-runs")
    public ResponseEntity<Map<String, Object>> payRuns(@RequestParam("tenantId") String tenantId,
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "status", required = false) String status) {
        return read(tenantId, XeroPayrollPayloads.payRunsPath(page, status));
    }

    /**
     * 回读一张工资单，含工资条摘要。
     */
    @GetMapping("/pay-runs/{id}")
    public ResponseEntity<Map<String, Object>> payRun(@RequestParam("tenantId") String tenantId,
            @PathVariable("id") String id) {
        return read(tenantId, "/PayRuns/" + XeroPayrollPayloads.safeId(id));
    }

    /**
     * 新建一张工资单。
     */
    @PostMapping("/pay-runs")
    public ResponseEntity<Map<String, Object>> createPayRun(@RequestBody Map<String, Object> form) {
        return write(payrollService.createPayRun(form));
    }

    /**
     * 修改草稿工资单。
     */
    @PostMapping("/pay-runs/{id}")
    public ResponseEntity<Map<String, Object>> updatePayRun(@PathVariable("id") String id,
            @RequestBody Map<String, Object> form) {
        return write(payrollService.updatePayRun(form, id));
    }

    /**
     * 过账一张草稿工资单。
     */
    @PostMapping("/pay-runs/{id}/post")
    public ResponseEntity<Map<String, Object>> postPayRun(@PathVariable("id") String id,
            @RequestBody Map<String, Object> form) {
        Object tenantId = form.get("tenantId");
        return write(payrollService.postPayRun(tenantId == null ? "" : String.valueOf(tenantId), id));
    }

    /**
     * 按标识读取工资条。没有列表，也不能空白新建。
     */
    @GetMapping("/payslips/{id}")
    public ResponseEntity<Map<String, Object>> payslip(@RequestParam("tenantId") String tenantId,
            @PathVariable("id") String id) {
        return read(tenantId, "/Payslip/" + XeroPayrollPayloads.safeId(id));
    }

    /**
     * 修改草稿工资单上的工资条。
     */
    @PostMapping("/payslips/{id}")
    public ResponseEntity<Map<String, Object>> updatePayslip(@PathVariable("id") String id,
            @RequestBody Map<String, Object> form) {
        return write(payrollService.savePayslip(form, id));
    }

    /**
     * 未发出的校验错误。不写操作记录。
     */
    @ExceptionHandler(XeroException.class)
    public ResponseEntity<Map<String, String>> handle(XeroException ex) {
        return ResponseEntity.status(ex.getStatus()).body(Map.of("message", ex.getMessage()));
    }

    private ResponseEntity<Map<String, Object>> read(String tenantId, String path) {
        return write(payrollService.read(tenantId, path));
    }

    private ResponseEntity<Map<String, Object>> write(XeroHttpResult result) {
        return ResponseEntity.status(result.getStatus()).body(payrollService.bodyOf(result));
    }
}
