package com.tools.demo.xero;

import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * 澳洲工资的可写字段。只放官方 POST 元素，不把只读合计和更新时间交回去。
 */
public final class XeroPayrollPayloads {

    private static final Map<String, String> PAY_ITEM_ID = Map.of(
            "EarningsRates", "EarningsRateID",
            "DeductionTypes", "DeductionTypeID",
            "LeaveTypes", "LeaveTypeID",
            "ReimbursementTypes", "ReimbursementTypeID");

    private static final Set<String> PAYSLIP_LINES = Set.of(
            "EarningsLines", "TimesheetEarningsLines", "DeductionLines", "LeaveAccrualLines",
            "ReimbursementLines", "SuperannuationLines", "TaxLines");

    private XeroPayrollPayloads() {
    }

    /**
     * 工资列表只带 page。不带会计接口的 pageSize。
     */
    public static String pageQuery(int page) {
        int safe = page < 1 ? 1 : page;
        return "page=" + safe;
    }

    /**
     * 工资单列表。状态筛选用官方的 PayRunStatus==Draft 或 Posted，引号不另加。
     */
    public static String payRunsPath(int page, String status) {
        String query = pageQuery(page);
        if ("DRAFT".equalsIgnoreCase(status)) {
            query += "&where=" + encode("PayRunStatus==Draft");
        } else if ("POSTED".equalsIgnoreCase(status)) {
            query += "&where=" + encode("PayRunStatus==Posted");
        } else if (status != null && !status.isBlank()) {
            throw new XeroException(400, "工资单状态只能筛选草稿或已过账");
        }
        return "/PayRuns?" + query;
    }

    /**
     * 路径上的标识只允许字母、数字和连字符，避免拼进别的地址。
     */
    public static String safeId(String id) {
        if (id == null || !id.matches("[A-Za-z0-9-]{1,64}")) {
            throw new XeroException(400, "请先选择一条记录");
        }
        return id;
    }

    /**
     * 页面上的 YYYY-MM-DD 收成工资接口的 /Date(毫秒+0000)/。已经是这个格式的原样保留。
     */
    public static String payrollDate(String value) {
        if (value == null || value.isBlank()) {
            return "";
        }
        String text = value.trim();
        if (text.startsWith("/Date(")) {
            return text;
        }
        if (text.matches("\\d{4}-\\d{2}-\\d{2}")) {
            long millis = LocalDate.parse(text).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli();
            return "/Date(" + millis + "+0000)/";
        }
        return text;
    }

    /**
     * 新建或更新一名员工。更新时以已读到的员工为底，只覆盖这次填写的可写字段。
     */
    public static Map<String, Object> employee(Map<String, Object> existing, Map<String, Object> form, String employeeId) {
        Map<String, Object> item = existing == null ? new LinkedHashMap<>() : copy(existing);
        stripUpdated(item);
        if (employeeId != null) {
            item.put("EmployeeID", safeId(employeeId));
        } else {
            item.remove("EmployeeID");
        }
        putText(item, "FirstName", form, "firstName");
        putText(item, "LastName", form, "lastName");
        putDate(item, "DateOfBirth", form, "dateOfBirth");
        putText(item, "Title", form, "title");
        putText(item, "MiddleNames", form, "middleNames");
        putText(item, "Email", form, "email");
        putGender(item, form);
        putText(item, "Phone", form, "phone");
        putText(item, "Mobile", form, "mobile");
        putText(item, "JobTitle", form, "jobTitle");
        putText(item, "Classification", form, "classification");
        putText(item, "OrdinaryEarningsRateID", form, "ordinaryEarningsRateId");
        putText(item, "PayrollCalendarID", form, "payrollCalendarId");
        putText(item, "EmployeeGroupName", form, "employeeGroupName");
        putDate(item, "StartDate", form, "startDate");
        putDate(item, "TerminationDate", form, "terminationDate");
        putChoice(item, "TerminationReason", form, "terminationReason", Set.of("V", "I", "D", "R", "F", "C", "T"), "离职原因");
        putChoice(item, "Status", form, "status", Set.of("ACTIVE", "TERMINATED"), "员工状态");
        putChoice(item, "IncomeType", form, "incomeType",
                Set.of("SALARYANDWAGES", "WORKINGHOLIDAYMAKER", "NONEMPLOYEE", "CLOSELYHELDPAYEES", "LABOURHIRE"), "收入类型");
        putChoice(item, "EmploymentType", form, "employmentType", Set.of("EMPLOYEE", "CONTRACTOR"), "用工类型");
        putText(item, "CountryOfResidence", form, "countryOfResidence");
        putText(item, "TwitterUserName", form, "twitterUserName");
        putBool(item, "IsAuthorisedToApproveLeave", form, "isAuthorisedToApproveLeave");
        putBool(item, "IsAuthorisedToApproveTimesheets", form, "isAuthorisedToApproveTimesheets");
        putAddress(item, form);
        putTax(item, form);
        putBank(item, form);
        putSuper(item, form);
        putPayTemplate(item, form);
        putOpeningBalances(item, form);
        putLeaveBalances(item, form);
        if ("WORKINGHOLIDAYMAKER".equals(text(item, "IncomeType")) && text(item, "CountryOfResidence").isBlank()) {
            throw new XeroException(400, "打工度假收入类型必须填写居住国家");
        }
        if ("NONEMPLOYEE".equals(text(item, "IncomeType"))) {
            Object tax = item.get("TaxDeclaration");
            if (!(tax instanceof Map<?, ?> declaration) || text(declaration, "ABN").isBlank()) {
                throw new XeroException(400, "非雇员收入类型必须填写 ABN");
            }
        }
        requireText(item, "FirstName", "名");
        requireText(item, "LastName", "姓");
        requireText(item, "DateOfBirth", "出生日期");
        Object address = item.get("HomeAddress");
        if (!(address instanceof Map<?, ?> home) || text(home, "AddressLine1").isBlank()) {
            throw new XeroException(400, "家庭地址不能为空");
        }
        return item;
    }

    /**
     * 先取出这一类的全部工资项，只替换正在编辑的一条。请求里不出现其他类。
     */
    public static Map<String, Object> mergePayItem(JsonNode root, List<Map<String, Object>> existingItems, Map<String, Object> form) {
        String kind = text(form, "kind");
        String idField = PAY_ITEM_ID.get(kind);
        if (idField == null) {
            throw new XeroException(400, "工资项类型不正确");
        }
        if (root != null && existingItems == null) {
            existingItems = itemsOf(root, kind);
        }
        List<Map<String, Object>> items = new ArrayList<>();
        if (existingItems != null) {
            for (Map<String, Object> source : existingItems) {
                Map<String, Object> copy = copy(source);
                stripUpdated(copy);
                if ("LeaveTypes".equals(kind)) {
                    copy.remove("IsQualifyingEarnings");
                }
                items.add(copy);
            }
        }
        Map<String, Object> edited = payItemFromForm(kind, idField, form);
        String itemId = text(form, "itemId");
        if (itemId.isBlank()) {
            edited.remove(idField);
            items.add(edited);
        } else {
            safeId(itemId);
            int index = -1;
            for (int i = 0; i < items.size(); i++) {
                if (itemId.equals(String.valueOf(items.get(i).get(idField)))) {
                    index = i;
                    break;
                }
            }
            if (index < 0) {
                throw new XeroException(400, "没有找到要修改的工资项，已取消提交");
            }
            Map<String, Object> merged = items.get(index);
            merged.putAll(edited);
            merged.put(idField, itemId);
            items.set(index, merged);
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put(kind, items);
        return body;
    }

    /**
     * 新建或更新工资日历。日期按工资接口格式提交。
     */
    public static List<Map<String, Object>> calendar(Map<String, Object> form, String calendarId) {
        Map<String, Object> item = new LinkedHashMap<>();
        if (calendarId != null) {
            item.put("PayrollCalendarID", safeId(calendarId));
        }
        requireForm(form, "name", "名称");
        requireForm(form, "calendarType", "周期类型");
        requireForm(form, "startDate", "开始日");
        requireForm(form, "paymentDate", "付款日");
        item.put("Name", text(form, "name"));
        item.put("CalendarType", text(form, "calendarType"));
        item.put("StartDate", payrollDate(text(form, "startDate")));
        item.put("PaymentDate", payrollDate(text(form, "paymentDate")));
        return List.of(item);
    }

    /**
     * 新建或更新养老金基金。监管基金和自管基金的必填字段不同。
     */
    public static List<Map<String, Object>> superFund(Map<String, Object> form, String superFundId) {
        String type = text(form, "type");
        if (!"REGULATED".equals(type) && !"SMSF".equals(type)) {
            throw new XeroException(400, "养老金基金类型只能是监管基金或自管基金");
        }
        Map<String, Object> item = new LinkedHashMap<>();
        if (superFundId != null) {
            item.put("SuperFundID", safeId(superFundId));
        }
        item.put("Type", type);
        if ("REGULATED".equals(type)) {
            if (text(form, "abn").isBlank() && text(form, "usi").isBlank()) {
                throw new XeroException(400, "监管基金需要 ABN 或 USI");
            }
            putText(item, "ABN", form, "abn");
            putText(item, "USI", form, "usi");
        } else {
            requireForm(form, "name", "名称");
            requireForm(form, "abn", "ABN");
            requireForm(form, "bsb", "BSB");
            requireForm(form, "accountNumber", "账号");
            requireForm(form, "accountName", "户名");
            item.put("Name", text(form, "name"));
            item.put("ABN", text(form, "abn"));
            item.put("BSB", text(form, "bsb"));
            item.put("AccountNumber", text(form, "accountNumber"));
            item.put("AccountName", text(form, "accountName"));
            putText(item, "ElectronicServiceAddress", form, "electronicServiceAddress");
        }
        putText(item, "EmployerNumber", form, "employerNumber");
        return List.of(item);
    }

    /**
     * 新建或更新工时。填写了每日单位时，只替换同一收入项的那一行，其他行保留。
     */
    public static List<Map<String, Object>> timesheet(Map<String, Object> existing, Map<String, Object> form, String timesheetId) {
        Map<String, Object> item = existing == null ? new LinkedHashMap<>() : copy(existing);
        stripUpdated(item);
        item.remove("Hours");
        if (timesheetId != null) {
            item.put("TimesheetID", safeId(timesheetId));
        }
        putText(item, "EmployeeID", form, "employeeId");
        putDate(item, "StartDate", form, "startDate");
        putDate(item, "EndDate", form, "endDate");
        String status = text(form, "status");
        if (status.isBlank() && timesheetId == null) {
            status = "DRAFT";
        }
        if (!status.isBlank()) {
            if (!Set.of("DRAFT", "APPROVED", "PROCESSED").contains(status)) {
                throw new XeroException(400, "工时状态只能是草稿、已核准或已处理");
            }
            item.put("Status", status);
        }
        requireText(item, "EmployeeID", "员工");
        requireText(item, "StartDate", "开始日");
        requireText(item, "EndDate", "结束日");
        putTimesheetLine(item, form);
        return List.of(item);
    }

    /**
     * 新建一张工资单。不带状态，由 Xero 落成草稿。一次只有一张。
     */
    public static List<Map<String, Object>> payRunCreate(Map<String, Object> form) {
        requireForm(form, "payrollCalendarId", "工资日历");
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("PayrollCalendarID", text(form, "payrollCalendarId"));
        if (!text(form, "payRunPeriodEndDate").isBlank()) {
            item.put("PayRunPeriodEndDate", payrollDate(text(form, "payRunPeriodEndDate")));
        }
        return List.of(item);
    }

    /**
     * 修改草稿工资单的期间和付款日。不在这里过账。
     */
    public static List<Map<String, Object>> payRunUpdate(JsonNode existing, Map<String, Object> form) {
        assertDraft(existing, "已过账的工资单不能修改");
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("PayRunID", existing.path("PayRunID").asText());
        item.put("PayrollCalendarID", existing.path("PayrollCalendarID").asText());
        item.put("PayRunPeriodStartDate", dateOrExisting(form, "payRunPeriodStartDate", existing, "PayRunPeriodStartDate"));
        item.put("PayRunPeriodEndDate", dateOrExisting(form, "payRunPeriodEndDate", existing, "PayRunPeriodEndDate"));
        item.put("PaymentDate", dateOrExisting(form, "paymentDate", existing, "PaymentDate"));
        return List.of(item);
    }

    /**
     * 把草稿工资单过账。已过账的不再提交。一次一张。
     */
    public static List<Map<String, Object>> payRunPost(JsonNode existing) {
        assertDraft(existing, "只有草稿工资单可以过账");
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("PayRunID", existing.path("PayRunID").asText());
        item.put("PayrollCalendarID", existing.path("PayrollCalendarID").asText());
        copyRaw(item, existing, "PayRunPeriodStartDate");
        copyRaw(item, existing, "PayRunPeriodEndDate");
        copyRaw(item, existing, "PaymentDate");
        item.put("PayRunStatus", "POSTED");
        return List.of(item);
    }

    /**
     * 只提交工资条上的一类明细。调用方必须先确认工资单仍是草稿。
     */
    public static List<Map<String, Object>> payslipLines(String lineType, List<Map<String, Object>> lines) {
        if (!PAYSLIP_LINES.contains(lineType)) {
            throw new XeroException(400, "工资条明细类型不正确");
        }
        if (lines == null || lines.isEmpty()) {
            throw new XeroException(400, "这一类明细至少要有一行");
        }
        List<Map<String, Object>> cleaned = new ArrayList<>();
        for (Map<String, Object> line : lines) {
            Map<String, Object> copy = copy(line);
            stripUpdated(copy);
            copy.remove("PayslipTaxLineID");
            for (Map.Entry<String, Object> entry : new ArrayList<>(copy.entrySet())) {
                if (entry.getValue() instanceof String text && text.matches("\\d{4}-\\d{2}-\\d{2}")) {
                    copy.put(entry.getKey(), payrollDate(text));
                }
            }
            if ("TaxLines".equals(lineType) && !copy.containsKey("ManualTaxType")) {
                continue;
            }
            cleaned.add(copy);
        }
        if (cleaned.isEmpty()) {
            throw new XeroException(400, "系统算出的税行不能改，请填写手工税行");
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put(lineType, cleaned);
        return List.of(body);
    }

    /**
     * 从工资响应里取出第一条记录。
     */
    public static JsonNode firstRecord(JsonNode json, String arrayName) {
        if (json == null || json.isNull()) {
            return null;
        }
        JsonNode array = json.get(arrayName);
        if (array != null && array.isArray() && !array.isEmpty()) {
            return array.get(0);
        }
        JsonNode single = json.get(arrayName);
        if (single != null && single.isObject()) {
            return single;
        }
        return null;
    }

    private static void assertDraft(JsonNode existing, String message) {
        if (existing == null || existing.isMissingNode() || existing.isNull()) {
            throw new XeroException(404, "没有找到这张工资单");
        }
        if (!"DRAFT".equalsIgnoreCase(existing.path("PayRunStatus").asText(""))) {
            throw new XeroException(400, message);
        }
    }

    private static List<Map<String, Object>> itemsOf(JsonNode root, String kind) {
        JsonNode payItems = root.get("PayItems");
        JsonNode array = payItems == null ? root.get(kind) : payItems.get(kind);
        List<Map<String, Object>> items = new ArrayList<>();
        if (array == null || !array.isArray()) {
            return items;
        }
        for (JsonNode node : array) {
            items.add(jsonToMap(node));
        }
        return items;
    }

    private static Map<String, Object> jsonToMap(JsonNode node) {
        Map<String, Object> map = new LinkedHashMap<>();
        node.fields().forEachRemaining(entry -> map.put(entry.getKey(), jsonValue(entry.getValue())));
        return map;
    }

    private static Object jsonValue(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        if (node.isTextual()) {
            return node.asText();
        }
        if (node.isBoolean()) {
            return node.asBoolean();
        }
        if (node.isNumber()) {
            return node.decimalValue();
        }
        if (node.isArray()) {
            List<Object> list = new ArrayList<>();
            node.forEach(child -> list.add(jsonValue(child)));
            return list;
        }
        if (node.isObject()) {
            return jsonToMap(node);
        }
        return node.asText();
    }

    private static Map<String, Object> payItemFromForm(String kind, String idField, Map<String, Object> form) {
        Map<String, Object> item = new LinkedHashMap<>();
        if (!text(form, "itemId").isBlank()) {
            item.put(idField, text(form, "itemId"));
        }
        if ("EarningsRates".equals(kind)) {
            requireForm(form, "name", "名称");
            requireForm(form, "accountCode", "科目代码");
            requireForm(form, "earningsType", "收入类型");
            item.put("Name", text(form, "name"));
            item.put("AccountCode", text(form, "accountCode"));
            item.put("EarningsType", text(form, "earningsType"));
            String rateType = text(form, "rateType").isBlank() ? "RATEPERUNIT" : text(form, "rateType");
            item.put("RateType", rateType);
            if ("RATEPERUNIT".equals(rateType)) {
                requireForm(form, "typeOfUnits", "单位");
            }
            putText(item, "TypeOfUnits", form, "typeOfUnits");
            putDecimal(item, "RatePerUnit", form, "ratePerUnit");
            putDecimal(item, "Multiplier", form, "multiplier");
            putDecimal(item, "Amount", form, "amount");
            item.put("IsExemptFromTax", bool(form, "isExemptFromTax"));
            item.put("IsExemptFromSuper", bool(form, "isExemptFromSuper"));
            item.put("IsQualifyingEarnings", bool(form, "isExemptFromSuper") ? Boolean.FALSE : bool(form, "isQualifyingEarnings"));
            putBool(item, "AccrueLeave", form, "accrueLeave");
            putBool(item, "IsReportableAsW1", form, "isReportableAsW1");
            putText(item, "EmploymentTerminationPaymentType", form, "employmentTerminationPaymentType");
            item.put("CurrentRecord", form.get("currentRecord") == null || bool(form, "currentRecord"));
        } else if ("DeductionTypes".equals(kind)) {
            requireForm(form, "name", "名称");
            requireForm(form, "accountCode", "科目代码");
            item.put("Name", text(form, "name"));
            item.put("AccountCode", text(form, "accountCode"));
            item.put("ReducesTax", bool(form, "reducesTax"));
            item.put("ReducesSuper", bool(form, "reducesSuper"));
            putText(item, "DeductionCategory", form, "deductionCategory");
            putBool(item, "IsExemptFromW1", form, "isExemptFromW1");
            item.put("CurrentRecord", form.get("currentRecord") == null || bool(form, "currentRecord"));
        } else if ("LeaveTypes".equals(kind)) {
            requireForm(form, "name", "名称");
            requireForm(form, "typeOfUnits", "单位");
            item.put("Name", text(form, "name"));
            item.put("TypeOfUnits", text(form, "typeOfUnits"));
            item.put("IsPaidLeave", bool(form, "isPaidLeave"));
            item.put("ShowOnPayslip", bool(form, "showOnPayslip"));
            if (bool(form, "isPaidLeave")) {
                requireForm(form, "leaveCategoryCode", "休假类别");
                item.put("LeaveCategoryCode", text(form, "leaveCategoryCode"));
            }
            putDecimal(item, "NormalEntitlement", form, "normalEntitlement");
            putDecimal(item, "LeaveLoadingRate", form, "leaveLoadingRate");
            putBool(item, "SGCExempt", form, "sgcExempt");
            item.put("CurrentRecord", form.get("currentRecord") == null || bool(form, "currentRecord"));
        } else {
            requireForm(form, "name", "名称");
            requireForm(form, "accountCode", "科目代码");
            item.put("Name", text(form, "name"));
            item.put("AccountCode", text(form, "accountCode"));
            item.put("CurrentRecord", form.get("currentRecord") == null || bool(form, "currentRecord"));
        }
        return item;
    }

    private static void putAddress(Map<String, Object> item, Map<String, Object> form) {
        Map<String, Object> address = child(item.get("HomeAddress"));
        putText(address, "AddressLine1", form, "addressLine1");
        putText(address, "AddressLine2", form, "addressLine2");
        putText(address, "City", form, "city");
        putText(address, "Region", form, "region");
        putText(address, "PostalCode", form, "postalCode");
        putText(address, "Country", form, "country");
        if (!address.isEmpty()) {
            item.put("HomeAddress", address);
        }
    }

    private static void putTax(Map<String, Object> item, Map<String, Object> form) {
        if (text(form, "employmentBasis").isBlank() && text(form, "taxFileNumber").isBlank()
                && text(form, "residencyStatus").isBlank() && text(form, "australianResidentForTaxPurposes").isBlank()
                && text(form, "taxFreeThresholdClaimed").isBlank() && text(form, "hasLoanOrStudentDebt").isBlank()
                && text(form, "tfnExemptionType").isBlank() && text(form, "taxAbn").isBlank()
                && text(form, "taxScaleType").isBlank() && text(form, "workCondition").isBlank()
                && text(form, "seniorMaritalStatus").isBlank() && text(form, "taxOffsetEstimatedAmount").isBlank()
                && text(form, "upwardVariationTaxWithholdingAmount").isBlank()
                && text(form, "eligibleToReceiveLeaveLoading").isBlank()
                && text(form, "includeLeaveLoadingInSgc").isBlank()
                && text(form, "includeLeaveLoadingInQualifyingEarnings").isBlank()
                && text(form, "approvedWithholdingVariationPercentage").isBlank()) {
            return;
        }
        Map<String, Object> tax = child(item.get("TaxDeclaration"));
        putChoice(tax, "EmploymentBasis", form, "employmentBasis",
                Set.of("FULLTIME", "PARTTIME", "CASUAL", "LABOURHIRE", "NONEMPLOYEE"), "雇佣基础");
        putText(tax, "TaxFileNumber", form, "taxFileNumber");
        putChoice(tax, "TFNExemptionType", form, "tfnExemptionType",
                Set.of("NOTQUOTED", "PENDING", "PENSIONER", "UNDER18"), "税号豁免");
        putText(tax, "ABN", form, "taxAbn");
        putChoice(tax, "ResidencyStatus", form, "residencyStatus",
                Set.of("AUSTRALIANRESIDENT", "FOREIGNRESIDENT", "WORKINGHOLIDAYMAKER"), "税务居民身份");
        putChoice(tax, "TaxScaleType", form, "taxScaleType",
                Set.of("REGULAR", "ACTORSARTISTSENTERTAINERS", "HORTICULTURISTORSHEARER", "SENIORORPENSIONER",
                        "WORKINGHOLIDAYMAKER", "FOREIGN"), "税率表");
        putChoice(tax, "WorkCondition", form, "workCondition",
                Set.of("PROMOTIONAL", "THREELESSPERFORMANCESPERWEEK", "NONE"), "工作条件");
        putChoice(tax, "SeniorMaritalStatus", form, "seniorMaritalStatus",
                Set.of("MEMBEROFCOUPLE", "MEMBEROFILLNESSSEPARATEDCOUPLE", "SINGLE"), "年长者婚姻状况");
        putBool(tax, "AustralianResidentForTaxPurposes", form, "australianResidentForTaxPurposes");
        putBool(tax, "TaxFreeThresholdClaimed", form, "taxFreeThresholdClaimed");
        putBool(tax, "HasLoanOrStudentDebt", form, "hasLoanOrStudentDebt");
        putBool(tax, "EligibleToReceiveLeaveLoading", form, "eligibleToReceiveLeaveLoading");
        putBool(tax, "IncludeLeaveLoadingInSGC", form, "includeLeaveLoadingInSgc");
        putBool(tax, "IncludeLeaveLoadingInQualifyingEarnings", form, "includeLeaveLoadingInQualifyingEarnings");
        putDecimal(tax, "TaxOffsetEstimatedAmount", form, "taxOffsetEstimatedAmount");
        putDecimal(tax, "UpwardVariationTaxWithholdingAmount", form, "upwardVariationTaxWithholdingAmount");
        putDecimal(tax, "ApprovedWithholdingVariationPercentage", form, "approvedWithholdingVariationPercentage");
        item.put("TaxDeclaration", tax);
    }

    /**
     * 表单带了银行账户行就整表替换；一行都没有则保留已读账户，避免更新时被清空。
     */
    private static void putBank(Map<String, Object> item, Map<String, Object> form) {
        List<Map<String, Object>> rows = mapList(form.get("banks"));
        if (!rows.isEmpty()) {
            List<Object> banks = new ArrayList<>();
            for (Map<String, Object> row : rows) {
                if (text(row, "accountNumber").isBlank() && text(row, "bsb").isBlank() && text(row, "accountName").isBlank()) {
                    continue;
                }
                Map<String, Object> bank = new LinkedHashMap<>();
                putText(bank, "StatementText", row, "statementText");
                putText(bank, "AccountName", row, "accountName");
                putText(bank, "BSB", row, "bsb");
                putText(bank, "AccountNumber", row, "accountNumber");
                putDecimal(bank, "Amount", row, "amount");
                putBool(bank, "Remainder", row, "remainder");
                banks.add(bank);
            }
            if (!banks.isEmpty()) {
                item.put("BankAccounts", banks);
            }
            return;
        }
        if (text(form, "accountNumber").isBlank() && text(form, "bsb").isBlank() && text(form, "accountName").isBlank()) {
            return;
        }
        List<Object> banks = childList(item.get("BankAccounts"));
        Map<String, Object> bank = banks.isEmpty() ? new LinkedHashMap<>() : child(banks.get(0));
        putText(bank, "StatementText", form, "statementText");
        putText(bank, "AccountName", form, "accountName");
        putText(bank, "BSB", form, "bsb");
        putText(bank, "AccountNumber", form, "accountNumber");
        putDecimal(bank, "Amount", form, "amount");
        putBool(bank, "Remainder", form, "remainder");
        if (banks.isEmpty()) {
            banks.add(bank);
        } else {
            banks.set(0, bank);
        }
        item.put("BankAccounts", banks);
    }

    /**
     * 表单带了养老金成员行就整表替换；没带则保留已读成员。
     */
    private static void putSuper(Map<String, Object> item, Map<String, Object> form) {
        List<Map<String, Object>> rows = mapList(form.get("supers"));
        if (!rows.isEmpty()) {
            List<Object> memberships = new ArrayList<>();
            for (Map<String, Object> row : rows) {
                if (text(row, "superFundId").isBlank()) {
                    continue;
                }
                Map<String, Object> membership = new LinkedHashMap<>();
                putText(membership, "SuperMembershipID", row, "superMembershipId");
                membership.put("SuperFundID", text(row, "superFundId"));
                putText(membership, "EmployeeNumber", row, "employeeNumber");
                memberships.add(membership);
            }
            if (!memberships.isEmpty()) {
                item.put("SuperMemberships", memberships);
            }
            return;
        }
        if (text(form, "superFundId").isBlank()) {
            return;
        }
        List<Object> memberships = childList(item.get("SuperMemberships"));
        Map<String, Object> membership = memberships.isEmpty() ? new LinkedHashMap<>() : child(memberships.get(0));
        membership.put("SuperFundID", text(form, "superFundId"));
        putText(membership, "EmployeeNumber", form, "employeeNumber");
        if (memberships.isEmpty()) {
            memberships.add(membership);
        } else {
            memberships.set(0, membership);
        }
        item.put("SuperMemberships", memberships);
    }

    /**
     * 工资模板只替换这次填写的那一类明细，没填的类别沿用已读记录。
     */
    private static void putPayTemplate(Map<String, Object> item, Map<String, Object> form) {
        if (!(form.get("payTemplate") instanceof Map<?, ?> raw)) {
            return;
        }
        Map<String, Object> template = child(item.get("PayTemplate"));
        boolean touched = false;
        touched |= putTemplateLines(template, "EarningsLines", raw.get("earningsLines"), XeroPayrollPayloads::earningsTemplateLine);
        touched |= putTemplateLines(template, "DeductionLines", raw.get("deductionLines"), XeroPayrollPayloads::deductionTemplateLine);
        touched |= putTemplateLines(template, "SuperLines", raw.get("superLines"), XeroPayrollPayloads::superTemplateLine);
        touched |= putTemplateLines(template, "ReimbursementLines", raw.get("reimbursementLines"), XeroPayrollPayloads::reimbursementTemplateLine);
        touched |= putTemplateLines(template, "LeaveLines", raw.get("leaveLines"), XeroPayrollPayloads::leaveTemplateLine);
        if (touched) {
            item.put("PayTemplate", template);
        }
    }

    /**
     * 期初余额只覆盖这次填写的日期、税额或某一类明细。
     */
    private static void putOpeningBalances(Map<String, Object> item, Map<String, Object> form) {
        if (!(form.get("openingBalances") instanceof Map<?, ?> raw)) {
            return;
        }
        Map<String, Object> balances = child(item.get("OpeningBalances"));
        boolean touched = false;
        if (!text(raw, "openingBalanceDate").isBlank()) {
            balances.put("OpeningBalanceDate", payrollDate(text(raw, "openingBalanceDate")));
            touched = true;
        }
        if (!text(raw, "tax").isBlank()) {
            balances.put("Tax", decimal(text(raw, "tax"), "期初税额"));
            touched = true;
        }
        touched |= putTemplateLines(balances, "EarningsLines", raw.get("earningsLines"), XeroPayrollPayloads::openingEarningsLine);
        touched |= putTemplateLines(balances, "PaidLeaveEarningsLines", raw.get("paidLeaveEarningsLines"), XeroPayrollPayloads::openingPaidLeaveLine);
        touched |= putTemplateLines(balances, "DeductionLines", raw.get("deductionLines"), XeroPayrollPayloads::openingDeductionLine);
        touched |= putTemplateLines(balances, "SuperLines", raw.get("superLines"), XeroPayrollPayloads::openingSuperLine);
        touched |= putTemplateLines(balances, "ReimbursementLines", raw.get("reimbursementLines"), XeroPayrollPayloads::openingReimbursementLine);
        touched |= putTemplateLines(balances, "LeaveLines", raw.get("leaveLines"), XeroPayrollPayloads::openingLeaveLine);
        if (touched) {
            item.put("OpeningBalances", balances);
        }
    }

    /**
     * 休假余额有行才整表替换。
     */
    private static void putLeaveBalances(Map<String, Object> item, Map<String, Object> form) {
        List<Map<String, Object>> rows = mapList(form.get("leaveBalances"));
        if (rows.isEmpty()) {
            return;
        }
        List<Object> balances = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            if (text(row, "leaveTypeId").isBlank()) {
                continue;
            }
            Map<String, Object> line = new LinkedHashMap<>();
            line.put("LeaveTypeID", text(row, "leaveTypeId"));
            putText(line, "LeaveName", row, "leaveName");
            putDecimal(line, "NumberOfUnits", row, "numberOfUnits");
            putText(line, "TypeOfUnits", row, "typeOfUnits");
            balances.add(line);
        }
        if (!balances.isEmpty()) {
            item.put("LeaveBalances", balances);
        }
    }

    private static boolean putTemplateLines(Map<String, Object> target, String field, Object rows, java.util.function.Function<Map<String, Object>, Map<String, Object>> mapper) {
        List<Object> lines = new ArrayList<>();
        for (Map<String, Object> row : mapList(rows)) {
            Map<String, Object> line = mapper.apply(row);
            if (line != null) {
                lines.add(line);
            }
        }
        if (lines.isEmpty()) {
            return false;
        }
        target.put(field, lines);
        return true;
    }

    private static Map<String, Object> earningsTemplateLine(Map<String, Object> row) {
        if (text(row, "earningsRateId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("EarningsRateID", text(row, "earningsRateId"));
        putChoice(line, "CalculationType", row, "calculationType",
                Set.of("USEEARNINGSRATE", "ENTEREARNINGSRATE", "ANNUALSALARY"), "工资模板计算方式");
        if (!line.containsKey("CalculationType")) {
            throw new XeroException(400, "工资模板收入行需要计算方式");
        }
        putDecimal(line, "AnnualSalary", row, "annualSalary");
        putDecimal(line, "RatePerUnit", row, "ratePerUnit");
        putDecimal(line, "NumberOfUnitsPerWeek", row, "numberOfUnitsPerWeek");
        putDecimal(line, "NormalNumberOfUnits", row, "normalNumberOfUnits");
        return line;
    }

    private static Map<String, Object> deductionTemplateLine(Map<String, Object> row) {
        if (text(row, "deductionTypeId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("DeductionTypeID", text(row, "deductionTypeId"));
        putChoice(line, "CalculationType", row, "calculationType", Set.of("FIXEDAMOUNT", "PRETAX", "POSTTAX"), "扣款计算方式");
        if (!line.containsKey("CalculationType")) {
            throw new XeroException(400, "工资模板扣款行需要计算方式");
        }
        putDecimal(line, "Percentage", row, "percentage");
        putDecimal(line, "Amount", row, "amount");
        return line;
    }

    private static Map<String, Object> superTemplateLine(Map<String, Object> row) {
        if (text(row, "superMembershipId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("SuperMembershipID", text(row, "superMembershipId"));
        putChoice(line, "ContributionType", row, "contributionType",
                Set.of("SGC", "SALARYSACRIFICE", "EMPLOYERADDITIONAL", "EMPLOYEE"), "养老金供款类型");
        putChoice(line, "CalculationType", row, "calculationType",
                Set.of("FIXEDAMOUNT", "PERCENTAGEOFEARNINGS", "STATUTORY"), "养老金计算方式");
        if (!line.containsKey("ContributionType") || !line.containsKey("CalculationType")) {
            throw new XeroException(400, "工资模板养老金行需要供款类型和计算方式");
        }
        putText(line, "ExpenseAccountCode", row, "expenseAccountCode");
        putText(line, "LiabilityAccountCode", row, "liabilityAccountCode");
        if (text(line, "ExpenseAccountCode").isBlank() || text(line, "LiabilityAccountCode").isBlank()) {
            throw new XeroException(400, "工资模板养老金行需要费用科目和负债科目");
        }
        putDecimal(line, "Percentage", row, "percentage");
        putDecimal(line, "Amount", row, "amount");
        return line;
    }

    private static Map<String, Object> reimbursementTemplateLine(Map<String, Object> row) {
        if (text(row, "reimbursementTypeId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("ReimbursementTypeID", text(row, "reimbursementTypeId"));
        putText(line, "Description", row, "description");
        putDecimal(line, "Amount", row, "amount");
        return line;
    }

    private static Map<String, Object> leaveTemplateLine(Map<String, Object> row) {
        if (text(row, "leaveTypeId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("LeaveTypeID", text(row, "leaveTypeId"));
        putChoice(line, "CalculationType", row, "calculationType",
                Set.of("NOCALCULATIONREQUIRED", "FIXEDAMOUNTEACHPERIOD", "ENTERRATEINPAYTEMPLATE", "BASEDONORDINARYEARNINGS"),
                "休假计算方式");
        if (!line.containsKey("CalculationType")) {
            throw new XeroException(400, "工资模板休假行需要计算方式");
        }
        putDecimal(line, "AnnualNumberOfUnits", row, "annualNumberOfUnits");
        putDecimal(line, "FullTimeNumberOfUnitsPerPeriod", row, "fullTimeNumberOfUnitsPerPeriod");
        putDecimal(line, "NumberOfUnits", row, "numberOfUnits");
        return line;
    }

    private static Map<String, Object> openingEarningsLine(Map<String, Object> row) {
        if (text(row, "earningsRateId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("EarningsRateID", text(row, "earningsRateId"));
        putDecimal(line, "Amount", row, "amount");
        return line;
    }

    private static Map<String, Object> openingPaidLeaveLine(Map<String, Object> row) {
        if (text(row, "leaveTypeId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("LeaveTypeID", text(row, "leaveTypeId"));
        putDecimal(line, "Amount", row, "amount");
        return line;
    }

    private static Map<String, Object> openingDeductionLine(Map<String, Object> row) {
        if (text(row, "deductionTypeId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("DeductionTypeID", text(row, "deductionTypeId"));
        putDecimal(line, "Amount", row, "amount");
        return line;
    }

    private static Map<String, Object> openingSuperLine(Map<String, Object> row) {
        if (text(row, "superMembershipId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("SuperMembershipID", text(row, "superMembershipId"));
        putChoice(line, "CalculationType", row, "calculationType",
                Set.of("FIXEDAMOUNT", "PERCENTAGEOFEARNINGS", "STATUTORY"), "期初养老金计算方式");
        putDecimal(line, "Amount", row, "amount");
        return line;
    }

    private static Map<String, Object> openingReimbursementLine(Map<String, Object> row) {
        if (text(row, "reimbursementTypeId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("ReimbursementTypeID", text(row, "reimbursementTypeId"));
        putDecimal(line, "Amount", row, "amount");
        return line;
    }

    private static Map<String, Object> openingLeaveLine(Map<String, Object> row) {
        if (text(row, "leaveTypeId").isBlank()) {
            return null;
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("LeaveTypeID", text(row, "leaveTypeId"));
        putDecimal(line, "NumberOfUnits", row, "numberOfUnits");
        return line;
    }

    @SuppressWarnings("unchecked")
    private static void putTimesheetLine(Map<String, Object> item, Map<String, Object> form) {
        if (text(form, "earningsRateId").isBlank() || text(form, "numberOfUnits").isBlank()) {
            return;
        }
        List<Object> lines = childList(item.get("TimesheetLines"));
        String rateId = text(form, "earningsRateId");
        List<BigDecimal> units = units(text(form, "numberOfUnits"));
        for (Object line : lines) {
            if (line instanceof Map<?, ?> map && rateId.equals(String.valueOf(map.get("EarningsRateID")))) {
                ((Map<String, Object>) map).put("NumberOfUnits", units);
                item.put("TimesheetLines", lines);
                return;
            }
        }
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("EarningsRateID", rateId);
        line.put("NumberOfUnits", units);
        lines.add(line);
        item.put("TimesheetLines", lines);
    }

    private static List<BigDecimal> units(String raw) {
        List<BigDecimal> units = new ArrayList<>();
        for (String part : raw.split(",")) {
            if (!part.isBlank()) {
                units.add(decimal(part.trim(), "每日单位"));
            }
        }
        if (units.isEmpty()) {
            throw new XeroException(400, "每日单位不能为空");
        }
        return units;
    }

    private static String dateOrExisting(Map<String, Object> form, String formKey, JsonNode existing, String field) {
        if (!text(form, formKey).isBlank()) {
            return payrollDate(text(form, formKey));
        }
        JsonNode node = existing.get(field);
        return node == null || node.isNull() ? "" : node.asText();
    }

    private static void copyRaw(Map<String, Object> item, JsonNode existing, String field) {
        JsonNode node = existing.get(field);
        if (node != null && !node.isNull() && !node.asText().isBlank()) {
            item.put(field, node.asText());
        }
    }

    private static void putGender(Map<String, Object> item, Map<String, Object> form) {
        String gender = text(form, "gender");
        if (gender.isBlank()) {
            return;
        }
        if (!Set.of("N", "M", "F", "I").contains(gender)) {
            throw new XeroException(400, "性别只能是 N、M、F 或 I");
        }
        item.put("Gender", gender);
    }

    private static void putChoice(Map<String, Object> item, String field, Map<String, Object> form, String key,
                                  Set<String> allowed, String label) {
        String value = text(form, key);
        if (value.isBlank()) {
            return;
        }
        if (!allowed.contains(value)) {
            throw new XeroException(400, label + "不正确");
        }
        item.put(field, value);
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> mapList(Object value) {
        if (!(value instanceof List<?> list)) {
            return List.of();
        }
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Object child : list) {
            if (child instanceof Map<?, ?> map) {
                rows.add((Map<String, Object>) map);
            }
        }
        return rows;
    }

    private static void putText(Map<String, Object> item, String field, Map<String, Object> form, String key) {
        String value = text(form, key);
        if (!value.isBlank()) {
            item.put(field, value);
        }
    }

    private static void putDate(Map<String, Object> item, String field, Map<String, Object> form, String key) {
        String value = text(form, key);
        if (!value.isBlank()) {
            item.put(field, payrollDate(value));
        }
    }

    private static void putBool(Map<String, Object> item, String field, Map<String, Object> form, String key) {
        if (form.get(key) == null || String.valueOf(form.get(key)).isBlank()) {
            return;
        }
        item.put(field, bool(form, key));
    }

    private static void putDecimal(Map<String, Object> item, String field, Map<String, Object> form, String key) {
        String value = text(form, key);
        if (!value.isBlank()) {
            item.put(field, decimal(value, field));
        }
    }

    private static boolean bool(Map<String, Object> form, String key) {
        Object value = form.get(key);
        if (value instanceof Boolean flag) {
            return flag;
        }
        return "true".equalsIgnoreCase(String.valueOf(value));
    }

    private static BigDecimal decimal(String value, String label) {
        try {
            return new BigDecimal(value);
        } catch (NumberFormatException ex) {
            throw new XeroException(400, label + "不是数字");
        }
    }

    private static void requireForm(Map<String, Object> form, String key, String label) {
        if (text(form, key).isBlank()) {
            throw new XeroException(400, label + "不能为空");
        }
    }

    private static void requireText(Map<String, Object> item, String field, String label) {
        if (text(item, field).isBlank()) {
            throw new XeroException(400, label + "不能为空");
        }
    }

    private static String text(Map<?, ?> form, String key) {
        Object value = form.get(key);
        return value == null ? "" : String.valueOf(value).trim();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> copy(Map<String, Object> source) {
        Map<String, Object> copy = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : source.entrySet()) {
            Object value = entry.getValue();
            if (value instanceof Map<?, ?> map) {
                copy.put(entry.getKey(), copy((Map<String, Object>) map));
            } else if (value instanceof List<?> list) {
                copy.put(entry.getKey(), copyList(list));
            } else {
                copy.put(entry.getKey(), value);
            }
        }
        return copy;
    }

    @SuppressWarnings("unchecked")
    private static List<Object> copyList(List<?> list) {
        List<Object> copied = new ArrayList<>();
        for (Object child : list) {
            if (child instanceof Map<?, ?> map) {
                copied.add(copy((Map<String, Object>) map));
            } else if (child instanceof List<?> nested) {
                copied.add(copyList(nested));
            } else {
                copied.add(child);
            }
        }
        return copied;
    }

    @SuppressWarnings("unchecked")
    private static void stripUpdated(Object node) {
        if (node instanceof Map<?, ?> raw) {
            Map<String, Object> map = (Map<String, Object>) raw;
            map.remove("UpdatedDateUTC");
            for (Object value : new ArrayList<>(map.values())) {
                stripUpdated(value);
            }
        } else if (node instanceof List<?> list) {
            for (Object value : list) {
                stripUpdated(value);
            }
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> child(Object value) {
        if (value instanceof Map<?, ?> map) {
            return copy((Map<String, Object>) map);
        }
        return new LinkedHashMap<>();
    }

    @SuppressWarnings("unchecked")
    private static List<Object> childList(Object value) {
        if (value instanceof List<?> list) {
            return new ArrayList<>((List<Object>) list);
        }
        return new ArrayList<>();
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }
}
