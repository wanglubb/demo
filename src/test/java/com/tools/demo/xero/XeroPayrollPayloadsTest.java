package com.tools.demo.xero;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

class XeroPayrollPayloadsTest {

    private final ObjectMapper mapper = new ObjectMapper();

    /**
     * 工资页码不能带上会计接口的 pageSize。草稿筛选按官方写法编码一次。
     */
    @Test
    void payrollPageDoesNotUseAccountingPageSize() {
        assertEquals("page=2", XeroPayrollPayloads.pageQuery(2));
        assertFalse(XeroPayrollPayloads.pageQuery(2).contains("pageSize"));
        String path = XeroPayrollPayloads.payRunsPath(1, "DRAFT");
        assertEquals("/PayRuns?page=1&where=PayRunStatus%3D%3DDraft", path);
        assertFalse(path.contains("pageSize"));
        assertEquals("https://api.xero.com/payroll.xro/1.0", XeroRemote.PAYROLL);
        assertFalse(XeroRemote.PAYROLL.contains("api.xro/2.0"));
    }

    /**
     * 改一条收入项时，同类的另一条还在，其他类不出现在请求里。
     */
    @Test
    void payItemUpdateKeepsTheRestOfThatType() throws Exception {
        ObjectNode root = (ObjectNode) mapper.readTree("""
                {"PayItems":{"EarningsRates":[
                  {"EarningsRateID":"a","Name":"Ordinary","UpdatedDateUTC":"/Date(1)/"},
                  {"EarningsRateID":"b","Name":"Overtime","UpdatedDateUTC":"/Date(2)/"}
                ],"DeductionTypes":[{"DeductionTypeID":"d","Name":"Union"}]}}
                """);
        Map<String, Object> form = earningsForm("a", "Ordinary Hours");
        Map<String, Object> body = XeroPayrollPayloads.mergePayItem(root, null, form);
        assertEquals(List.of("EarningsRates"), List.copyOf(body.keySet()));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rates = (List<Map<String, Object>>) body.get("EarningsRates");
        assertEquals(2, rates.size());
        assertEquals("Ordinary Hours", rates.get(0).get("Name"));
        assertEquals("b", rates.get(1).get("EarningsRateID"));
        assertEquals("Overtime", rates.get(1).get("Name"));
        assertFalse(rates.get(0).containsKey("UpdatedDateUTC"));
    }

    /**
     * 新建工资单只有一张，并且不带过账状态。已过账的不能再过账。
     */
    @Test
    void payRunCreateStaysDraftAndPostsOnce() {
        Map<String, Object> form = new LinkedHashMap<>();
        form.put("payrollCalendarId", "cal-1");
        form.put("payRunStatus", "POSTED");
        List<Map<String, Object>> created = XeroPayrollPayloads.payRunCreate(form);
        assertEquals(1, created.size());
        assertEquals("cal-1", created.get(0).get("PayrollCalendarID"));
        assertFalse(created.get(0).containsKey("PayRunStatus"));

        ObjectNode posted = mapper.createObjectNode();
        posted.put("PayRunID", "run-1");
        posted.put("PayRunStatus", "POSTED");
        XeroException ex = assertThrows(XeroException.class, () -> XeroPayrollPayloads.payRunPost(posted));
        assertEquals(400, ex.getStatus());
    }

    /**
     * 页面日期收成工资日期。更新员工时，没提交的银行账户仍保留。
     */
    @Test
    void employeeUpdateKeepsBankAccountsThatWereNotEdited() {
        assertEquals("/Date(1577836800000+0000)/", XeroPayrollPayloads.payrollDate("2020-01-01"));
        assertEquals("/Date(1577836800000+0000)/", XeroPayrollPayloads.payrollDate("/Date(1577836800000+0000)/"));

        Map<String, Object> existing = new LinkedHashMap<>();
        existing.put("FirstName", "Ada");
        existing.put("LastName", "Lovelace");
        existing.put("DateOfBirth", "/Date(1+0000)/");
        existing.put("HomeAddress", Map.of("AddressLine1", "1", "City", "Sydney", "Region", "NSW",
                "PostalCode", "2000", "Country", "AUSTRALIA"));
        existing.put("BankAccounts", List.of(Map.of("AccountNumber", "111", "BSB", "062000")));
        existing.put("UpdatedDateUTC", "/Date(2)/");

        Map<String, Object> form = new LinkedHashMap<>();
        form.put("firstName", "Ada");
        form.put("lastName", "Byron");
        Map<String, Object> item = XeroPayrollPayloads.employee(existing, form, "emp-1");
        assertEquals("Byron", item.get("LastName"));
        assertEquals("emp-1", item.get("EmployeeID"));
        assertFalse(item.containsKey("UpdatedDateUTC"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> banks = (List<Map<String, Object>>) item.get("BankAccounts");
        assertEquals("111", banks.get(0).get("AccountNumber"));
    }

    /**
     * 补上的收入类型、银行账户和工资模板只覆盖填写的部分，未提交的期初余额仍保留。
     */
    @Test
    void employeeUpdateWritesMissingFieldsWithoutClearingUntouchedCollections() {
        Map<String, Object> existing = new LinkedHashMap<>();
        existing.put("FirstName", "Ada");
        existing.put("LastName", "Lovelace");
        existing.put("DateOfBirth", "/Date(1+0000)/");
        existing.put("HomeAddress", Map.of("AddressLine1", "1", "City", "Sydney", "Region", "NSW",
                "PostalCode", "2000", "Country", "AUSTRALIA"));
        existing.put("PayTemplate", Map.of("DeductionLines", List.of(Map.of("DeductionTypeID", "ded-1"))));
        existing.put("OpeningBalances", Map.of("Tax", "12.00"));

        Map<String, Object> earnings = new LinkedHashMap<>();
        earnings.put("earningsRateId", "rate-1");
        earnings.put("calculationType", "USEEARNINGSRATE");
        Map<String, Object> template = new LinkedHashMap<>();
        template.put("earningsLines", List.of(earnings));
        Map<String, Object> bank = new LinkedHashMap<>();
        bank.put("accountName", "Ada Byron");
        bank.put("bsb", "062000");
        bank.put("accountNumber", "222");
        bank.put("amount", "100.50");
        bank.put("remainder", "true");
        Map<String, Object> form = new LinkedHashMap<>();
        form.put("incomeType", "SALARYANDWAGES");
        form.put("employmentType", "EMPLOYEE");
        form.put("twitterUserName", "ada");
        form.put("taxScaleType", "REGULAR");
        form.put("banks", List.of(bank));
        form.put("payTemplate", template);

        Map<String, Object> item = XeroPayrollPayloads.employee(existing, form, "emp-1");
        assertEquals("SALARYANDWAGES", item.get("IncomeType"));
        assertEquals("EMPLOYEE", item.get("EmploymentType"));
        assertEquals("ada", item.get("TwitterUserName"));
        @SuppressWarnings("unchecked")
        Map<String, Object> tax = (Map<String, Object>) item.get("TaxDeclaration");
        assertEquals("REGULAR", tax.get("TaxScaleType"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> banks = (List<Map<String, Object>>) item.get("BankAccounts");
        assertEquals(1, banks.size());
        assertEquals(new BigDecimal("100.50"), banks.get(0).get("Amount"));
        @SuppressWarnings("unchecked")
        Map<String, Object> savedTemplate = (Map<String, Object>) item.get("PayTemplate");
        assertTrue(savedTemplate.containsKey("EarningsLines"));
        assertTrue(savedTemplate.containsKey("DeductionLines"));
        @SuppressWarnings("unchecked")
        Map<String, Object> opening = (Map<String, Object>) item.get("OpeningBalances");
        assertEquals("12.00", opening.get("Tax"));
    }

    private static Map<String, Object> earningsForm(String id, String name) {
        Map<String, Object> form = new LinkedHashMap<>();
        form.put("kind", "EarningsRates");
        form.put("itemId", id);
        form.put("name", name);
        form.put("accountCode", "477");
        form.put("earningsType", "ORDINARYTIMEEARNINGS");
        form.put("rateType", "RATEPERUNIT");
        form.put("typeOfUnits", "Hours");
        form.put("isExemptFromTax", "false");
        form.put("isExemptFromSuper", "false");
        form.put("isQualifyingEarnings", "true");
        form.put("currentRecord", "true");
        return form;
    }
}
