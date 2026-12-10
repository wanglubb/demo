/**
 * 澳洲工资页面。列表和详情不走会计接口的 pageSize，提交只带可写字段。
 */
const PAYROLL_TABS = ["employees", "payrollSettings", "timesheets", "payRuns", "payslips"];
const BOOKKEEPING_TABS = ["contacts", "accounts", "invoices", "payments", "bankTransactions", "bankTransfers"];
const PAYROLL_PAGE = 100;

const LINE_FIELDS = {
  EarningsLines: ["EarningsRateID", "RatePerUnit", "NumberOfUnits", "FixedAmount"],
  TimesheetEarningsLines: ["EarningsRateID", "RatePerUnit", "NumberOfUnits"],
  DeductionLines: ["DeductionTypeID", "CalculationType", "Amount", "Percentage", "NumberOfUnits"],
  LeaveAccrualLines: ["LeaveTypeID", "NumberOfUnits", "AutoCalculate"],
  ReimbursementLines: ["ReimbursementTypeID", "Description", "Amount"],
  SuperannuationLines: ["SuperMembershipID", "ContributionType", "CalculationType", "ExpenseAccountCode", "LiabilityAccountCode", "Percentage", "Amount", "PaymentDateForThisPeriod"],
  TaxLines: ["ManualTaxType", "Description", "Amount"]
};

/**
 * 供侧栏回落到转账之前调用。工资页不使用会计列表规格。
 */
function payrollTabSpec(tab) {
  if (tab === "employees") {
    return listSpec("/xero/api/payroll/employees", "/xero/api/payroll/employees/", "Employees", "EmployeeID", [
      ["FirstName", "名"],
      ["LastName", "姓"],
      ["Email", "邮箱"],
      ["Status", "状态"],
      ["EmployeeID", "员工 ID"]
    ]);
  }
  if (tab === "timesheets") {
    return listSpec("/xero/api/payroll/timesheets", "/xero/api/payroll/timesheets/", "Timesheets", "TimesheetID", [
      ["EmployeeID", "员工 ID"],
      ["StartDate", "开始", "date"],
      ["EndDate", "结束", "date"],
      ["Status", "状态"],
      ["Hours", "小时"],
      ["TimesheetID", "工时 ID"]
    ]);
  }
  if (tab === "payRuns") {
    return listSpec("/xero/api/payroll/pay-runs", "/xero/api/payroll/pay-runs/", "PayRuns", "PayRunID", [
      ["PayRunStatus", "状态"],
      ["PayRunPeriodStartDate", "期间开始", "date"],
      ["PayRunPeriodEndDate", "期间结束", "date"],
      ["PaymentDate", "付款日", "date"],
      ["NetPay", "实发"],
      ["PayRunID", "工资单 ID"]
    ]);
  }
  if (tab === "payrollSettings" || tab === "payslips") {
    return { payroll: true };
  }
  return null;
}

function listSpec(list, detail, array, id, columns) {
  return { payroll: true, list, detail, array, id, columns, paged: true };
}

/**
 * 打开工资或对账页时，只展开对应的一组下级。组织页不切换分组。
 */
function syncSideGroup(id) {
  if (PAYROLL_TABS.includes(id)) {
    setSideGroup("payroll", true);
  } else if (BOOKKEEPING_TABS.includes(id)) {
    setSideGroup("bookkeeping", true);
  }
}

/**
 * 点已展开的分组就收回。从页签进入某一组时强制展开。
 */
function setSideGroup(group, forceOpen) {
  const current = document.querySelector(`.side-group[data-group="${group}"]`);
  const willOpen = forceOpen || !(current && current.classList.contains("is-open"));
  document.querySelectorAll(".side-children").forEach((panel) => {
    panel.hidden = !(panel.dataset.children === group && willOpen);
  });
  document.querySelectorAll(".side-group").forEach((button) => {
    const open = button.dataset.group === group && willOpen;
    button.classList.toggle("is-open", open);
    button.setAttribute("aria-expanded", open ? "true" : "false");
  });
}

document.querySelectorAll(".side-group").forEach((button) => {
  button.addEventListener("click", () => setSideGroup(button.dataset.group));
});

/**
 * 渲染一个工资页签。失败时留在这一页，不改会计页的请求函数。
 */
async function loadPayrollPane(tab, rec, session, gen) {
  try {
    if (tab === "payrollSettings") {
      await renderSettings(rec, gen);
    } else if (tab === "payslips") {
      await renderPayslip(rec, session, gen);
    } else {
      await renderPayrollList(tab, rec, session, gen, payrollTabSpec(tab));
    }
  } catch (error) {
    if (rec.gen === gen) {
      rec.body.innerHTML = `<p class="tab-empty">这一页没有渲染出来。</p>`;
      window.xeroPage.showBanner(error && error.message ? error.message : "请求失败");
    }
  }
}

async function renderPayrollList(tab, rec, session, gen, spec) {
  const idFilter = (session.filters.id || "").trim();
  let rows = [];
  if (idFilter) {
    const data = await payrollGet(spec.detail + encodeURIComponent(idFilter));
    const item = firstRecord(data, spec.array);
    rows = item ? [item] : [];
  } else {
    const extra = tab === "payRuns" ? { status: session.filters.status || "" } : null;
    const data = await payrollGet(spec.list, session.page, extra);
    rows = recordList(data, spec.array);
  }
  if (rec.gen !== gen) {
    return;
  }
  const form = tab === "employees" ? employeeForm() : tab === "timesheets" ? timesheetForm() : payRunForm();
  rec.body.innerHTML = form + payrollFilters(tab, session) + payrollTable(spec, rows, session) + payrollPager(session.page, rows.length, !idFilter && spec.paged);
  bindPayrollFilters(rec.body, tab);
  bindPayrollPager(rec.body, tab, idFilter ? rows.length : rows.length);
  bindPayrollRows(rec.body, tab, spec, rows);
  await bindPayrollForm(rec.body, tab);
}

/**
 * 工资设置：只读 Settings，加上可写的工资项、工资日历和养老金基金。
 */
async function renderSettings(rec, gen) {
  const [settings, items, calendars, funds] = await Promise.all([
    payrollGet("/xero/api/payroll/settings"),
    payrollGet("/xero/api/payroll/pay-items"),
    payrollGet("/xero/api/payroll/calendars", 1),
    payrollGet("/xero/api/payroll/super-funds", 1)
  ]);
  if (rec.gen !== gen) {
    return;
  }
  const payItems = (items.body && items.body.PayItems) || {};
  const settingsNode = settings.body && (settings.body.Settings || settings.body);
  rec.body.innerHTML = `
    <section class="payroll-block">
      <h2>Settings</h2>
      <p class="payroll-note">官方设置只能查看，不能在这里新建或修改。</p>
      ${fieldTree(settingsNode || {})}
    </section>
    <section class="payroll-block">
      <h2>工资项</h2>
      <p class="payroll-note">修改某一类时，会先读取这一类的全部记录再一起提交。不要只留正在编辑的一条，否则 Xero 会删掉没带上的项。</p>
      ${payItemForm()}
      ${itemSection("EarningsRates", "收入项", payItems.EarningsRates)}
      ${itemSection("DeductionTypes", "扣款项", payItems.DeductionTypes)}
      ${itemSection("LeaveTypes", "休假项", payItems.LeaveTypes)}
      ${itemSection("ReimbursementTypes", "报销项", payItems.ReimbursementTypes)}
    </section>
    <section class="payroll-block">
      <h2>工资日历</h2>
      ${calendarForm()}
      ${simpleTable(recordList(calendars, "PayrollCalendars"), "PayrollCalendarID", ["Name", "CalendarType", "StartDate", "PaymentDate"], "", "calendar-form")}
    </section>
    <section class="payroll-block">
      <h2>养老金基金</h2>
      ${superForm()}
      ${simpleTable(recordList(funds, "SuperFunds"), "SuperFundID", ["Name", "Type", "USI", "ABN"], "", "super-form")}
    </section>`;
  bindPayItemForm(rec.body);
  bindSimpleToggles(rec.body);
  bindNamedForm(rec.body, "#calendar-form", "/xero/api/payroll/calendars", "payrollCalendarId", "payrollSettings");
  bindNamedForm(rec.body, "#super-form", "/xero/api/payroll/super-funds", "superFundId", "payrollSettings");
  bindFillButtons(rec.body, (button) => {
    const formId = button.dataset.form;
    const form = rec.body.querySelector("#" + formId);
    if (!form) {
      return;
    }
    fillForm(form, JSON.parse(decodeURIComponent(button.dataset.fill)));
    if (formId === "pay-item-form") {
      syncPayItemFields(form);
    }
  });
}

/**
 * 工资条没有空白新建。只有从草稿工资单打开时才提交修改。
 */
async function renderPayslip(rec, session, gen) {
  const id = (session.filters.id || "").trim();
  let detail = `<p class="payroll-note">工资条由工资单生成，这里不能空白新建。在工资单里打开一张草稿工资单上的工资条后才能修改。</p>`;
  let editor = "";
  if (id) {
    const data = await payrollGet("/xero/api/payroll/payslips/" + encodeURIComponent(id));
    const slip = firstRecord(data, "Payslip");
    if (rec.gen !== gen) {
      return;
    }
    if (slip) {
      session.payslip = slip;
      detail = fieldTree(slip);
      if (session.draft && session.payRunId) {
        editor = payslipEditor(slip);
      } else {
        editor = `<p class="payroll-note">当前没有草稿工资单上下文，只展示字段，不提交修改。</p>`;
      }
    }
  }
  if (rec.gen !== gen) {
    return;
  }
  rec.body.innerHTML = `
    <form id="payslip-lookup" class="filters">
      <label>工资条 ID<input name="id" value="${esc(id)}" autocomplete="off" spellcheck="false"></label>
      <button type="submit" class="ghost">查看</button>
    </form>
    ${detail}
    ${editor}`;
  rec.body.querySelector("#payslip-lookup").addEventListener("submit", (event) => {
    event.preventDefault();
    session.filters.id = new FormData(event.target).get("id").trim();
    session.draft = false;
    session.payRunId = "";
    session.loaded = false;
    window.xeroPage.loadPane("payslips");
  });
  const editorForm = rec.body.querySelector("#payslip-editor");
  if (editorForm) {
    bindPayslipEditor(editorForm, session);
  }
}

function employeeForm() {
  return `<form id="payroll-form" class="panel edit-fold">
    <details>
    <summary class="panel__title">员工 · 新建 / 修改</summary>
    <p class="payroll-note">下面的银行账户、养老金、工资模板、期初余额和休假余额按行填写。某一类没有行时，保存会沿用已读到的原记录。要改某一类，先点「填入表单」，再改这一类里的行。</p>
    <input type="hidden" name="employeeId">
    <table class="form-grid field-sheet"><tbody>
      ${pair("名", `<input name="firstName" required>`)}
      ${pair("姓", `<input name="lastName" required>`)}
      ${pair("出生日期", `<input name="dateOfBirth" type="date" required>`)}
      ${pair("地址", `<input name="addressLine1" required>`)}
      ${pair("地址 2", `<input name="addressLine2">`)}
      ${pair("城市", `<input name="city" required>`)}
      ${pair("州", stateSelect())}
      ${pair("邮编", `<input name="postalCode" required>`)}
      ${pair("国家", `<input name="country" value="AUSTRALIA" required>`)}
      ${pair("称谓", `<input name="title">`)}
      ${pair("中间名", `<input name="middleNames">`)}
      ${pair("邮箱", `<input name="email">`)}
      ${pair("性别", `<select name="gender"><option value=""></option><option value="N">N</option><option value="M">M</option><option value="F">F</option><option value="I">I</option></select>`)}
      ${pair("电话", `<input name="phone">`)}
      ${pair("手机", `<input name="mobile">`)}
      ${pair("职务", `<input name="jobTitle">`)}
      ${pair("分类", `<input name="classification">`)}
      ${pair("普通收入项", `<select name="ordinaryEarningsRateId" id="ordinary-earnings"></select>`)}
      ${pair("工资日历", `<select name="payrollCalendarId" id="payroll-calendar"></select>`)}
      ${pair("员工组", `<input name="employeeGroupName">`)}
      ${pair("入职日", `<input name="startDate" type="date">`)}
      ${pair("离职日", `<input name="terminationDate" type="date">`)}
      ${pair("离职原因", choice("terminationReason", [["V", "V 主动离职"], ["I", "I 健康原因"], ["D", "D 去世"], ["R", "R 裁员"], ["F", "F 解雇"], ["C", "C 合同结束"], ["T", "T 转移"]]))}
      ${pair("员工状态", choice("status", [["ACTIVE", "在职"], ["TERMINATED", "已离职"]]))}
      ${pair("收入类型", choice("incomeType", [["SALARYANDWAGES", "工资"], ["WORKINGHOLIDAYMAKER", "打工度假"], ["LABOURHIRE", "劳务派遣"], ["NONEMPLOYEE", "非雇员"], ["CLOSELYHELDPAYEES", "紧密持有收款人"]]))}
      ${pair("用工类型", choice("employmentType", [["EMPLOYEE", "雇员"], ["CONTRACTOR", "承包商"]]))}
      ${pair("居住国家", `<input name="countryOfResidence" maxlength="2" placeholder="AU">`)}
      ${pair("Twitter", `<input name="twitterUserName">`)}
      ${pair("可批休假", yesNo("isAuthorisedToApproveLeave", true))}
      ${pair("可批工时", yesNo("isAuthorisedToApproveTimesheets", true))}
      ${pair("雇佣基础", choice("employmentBasis", [["FULLTIME", "全职"], ["PARTTIME", "兼职"], ["CASUAL", "临时"], ["LABOURHIRE", "劳务派遣"], ["NONEMPLOYEE", "非雇员"]]))}
      ${pair("税号", `<input name="taxFileNumber">`)}
      ${pair("税号豁免", choice("tfnExemptionType", [["NOTQUOTED", "未提供"], ["PENDING", "申请中"], ["PENSIONER", "领取养老金"], ["UNDER18", "未满 18 岁"]]))}
      ${pair("ABN", `<input name="taxAbn">`)}
      ${pair("税务居民身份", choice("residencyStatus", [["AUSTRALIANRESIDENT", "澳洲居民"], ["FOREIGNRESIDENT", "外国居民"], ["WORKINGHOLIDAYMAKER", "打工度假"]]))}
      ${pair("税率表", choice("taxScaleType", [["REGULAR", "常规"], ["ACTORSARTISTSENTERTAINERS", "演艺"], ["HORTICULTURISTORSHEARER", "园艺或剪毛"], ["SENIORORPENSIONER", "年长者或养老金"], ["WORKINGHOLIDAYMAKER", "打工度假"], ["FOREIGN", "外国"]]))}
      ${pair("工作条件", choice("workCondition", [["PROMOTIONAL", "宣传演出"], ["THREELESSPERFORMANCESPERWEEK", "每周少于三场"], ["NONE", "无"]]))}
      ${pair("年长者婚姻", choice("seniorMaritalStatus", [["MEMBEROFCOUPLE", "伴侣"], ["MEMBEROFILLNESSSEPARATEDCOUPLE", "因病分居"], ["SINGLE", "单身"]]))}
      ${pair("澳洲税务居民", yesNo("australianResidentForTaxPurposes", true))}
      ${pair("免税额", yesNo("taxFreeThresholdClaimed", true))}
      ${pair("学生贷款", yesNo("hasLoanOrStudentDebt", true))}
      ${pair("可领休假补贴", yesNo("eligibleToReceiveLeaveLoading", true))}
      ${pair("补贴计入养老金", yesNo("includeLeaveLoadingInSgc", true))}
      ${pair("补贴计入合格收入", yesNo("includeLeaveLoadingInQualifyingEarnings", true))}
      ${pair("预估抵税额", `<input name="taxOffsetEstimatedAmount">`)}
      ${pair("上调预扣额", `<input name="upwardVariationTaxWithholdingAmount">`)}
      ${pair("核准预扣比例", `<input name="approvedWithholdingVariationPercentage">`)}
      ${pair("期初日期", `<input name="openingBalanceDate" type="date">`)}
      ${pair("期初税额", `<input name="openingTax">`)}
    </tbody></table>
    ${employeeCollections()}
    <div class="actions"><button class="primary" type="submit">保存员工</button><button type="button" class="ghost" id="payroll-reset">清空</button></div>
    </details>
  </form>`;
}

const EMPLOYEE_COLUMNS = {
  banks: [["statementText", "对账单文字"], ["accountName", "户名"], ["bsb", "BSB"], ["accountNumber", "账号"], ["amount", "金额"], ["remainder", "余额账户", "yesno"]],
  supers: [["superMembershipId", "成员编号"], ["superFundId", "基金", "superFund"], ["employeeNumber", "成员号"]],
  "payTemplate.earningsLines": [["earningsRateId", "收入项", "earnings"], ["calculationType", "计算方式", ["USEEARNINGSRATE", "ENTEREARNINGSRATE", "ANNUALSALARY"]], ["annualSalary", "年薪"], ["ratePerUnit", "单位费率"], ["numberOfUnitsPerWeek", "每周单位"], ["normalNumberOfUnits", "正常单位"]],
  "payTemplate.deductionLines": [["deductionTypeId", "扣款项", "deduction"], ["calculationType", "计算方式", ["FIXEDAMOUNT", "PRETAX", "POSTTAX"]], ["percentage", "比例"], ["amount", "金额"]],
  "payTemplate.superLines": [["superMembershipId", "成员编号"], ["contributionType", "供款类型", ["SGC", "SALARYSACRIFICE", "EMPLOYERADDITIONAL", "EMPLOYEE"]], ["calculationType", "计算方式", ["FIXEDAMOUNT", "PERCENTAGEOFEARNINGS", "STATUTORY"]], ["expenseAccountCode", "费用科目"], ["liabilityAccountCode", "负债科目"], ["percentage", "比例"], ["amount", "金额"]],
  "payTemplate.reimbursementLines": [["reimbursementTypeId", "报销项", "reimbursement"], ["description", "说明"], ["amount", "金额"]],
  "payTemplate.leaveLines": [["leaveTypeId", "休假项", "leave"], ["calculationType", "计算方式", ["NOCALCULATIONREQUIRED", "FIXEDAMOUNTEACHPERIOD", "ENTERRATEINPAYTEMPLATE", "BASEDONORDINARYEARNINGS"]], ["annualNumberOfUnits", "年度单位"], ["fullTimeNumberOfUnitsPerPeriod", "全职每期单位"], ["numberOfUnits", "单位数"]],
  "openingBalances.earningsLines": [["earningsRateId", "收入项", "earnings"], ["amount", "金额"]],
  "openingBalances.paidLeaveEarningsLines": [["leaveTypeId", "休假项", "leave"], ["amount", "金额"]],
  "openingBalances.deductionLines": [["deductionTypeId", "扣款项", "deduction"], ["amount", "金额"]],
  "openingBalances.superLines": [["superMembershipId", "成员编号"], ["calculationType", "计算方式", ["FIXEDAMOUNT", "PERCENTAGEOFEARNINGS", "STATUTORY"]], ["amount", "金额"]],
  "openingBalances.reimbursementLines": [["reimbursementTypeId", "报销项", "reimbursement"], ["amount", "金额"]],
  "openingBalances.leaveLines": [["leaveTypeId", "休假项", "leave"], ["numberOfUnits", "单位数"]],
  leaveBalances: [["leaveTypeId", "休假项", "leave"], ["leaveName", "名称"], ["numberOfUnits", "单位数"], ["typeOfUnits", "单位"]]
};

/**
 * 员工里按行编辑的集合。没加行就不会提交这一类。
 */
function employeeCollections() {
  return [
    collectionBlock("banks", "银行账户", "至少填写户名、BSB 或账号。"),
    collectionBlock("supers", "养老金成员", "基金必填。已有成员的编号会在填入表单时带回。"),
    collectionBlock("payTemplate.earningsLines", "工资模板 · 收入", "收入项和计算方式必填。"),
    collectionBlock("payTemplate.deductionLines", "工资模板 · 扣款", "扣款项和计算方式必填。"),
    collectionBlock("payTemplate.superLines", "工资模板 · 养老金", "成员编号、供款类型、计算方式和两个科目必填。"),
    collectionBlock("payTemplate.reimbursementLines", "工资模板 · 报销", "报销项必填。"),
    collectionBlock("payTemplate.leaveLines", "工资模板 · 休假", "休假项和计算方式必填。"),
    collectionBlock("openingBalances.earningsLines", "期初 · 收入", "收入项必填。"),
    collectionBlock("openingBalances.paidLeaveEarningsLines", "期初 · 带薪休假收入", "休假项必填。"),
    collectionBlock("openingBalances.deductionLines", "期初 · 扣款", "扣款项必填。"),
    collectionBlock("openingBalances.superLines", "期初 · 养老金", "成员编号必填。"),
    collectionBlock("openingBalances.reimbursementLines", "期初 · 报销", "报销项必填。"),
    collectionBlock("openingBalances.leaveLines", "期初 · 休假", "休假项必填。"),
    collectionBlock("leaveBalances", "休假余额", "休假项必填。")
  ].join("");
}

function collectionBlock(key, title, note) {
  const head = EMPLOYEE_COLUMNS[key].map((column) => `<th>${esc(column[1])}</th>`).join("");
  return `<section class="payroll-block edit-fold" data-collection="${key}">
    <details>
    <summary><h3>${esc(title)}</h3></summary>
    <p class="payroll-note">${esc(note)}</p>
    <div class="collection-wrap"><table class="list-table collection-table"><thead><tr>${head}<th></th></tr></thead><tbody></tbody></table></div>
    <button type="button" class="ghost add-collection-row">加一行</button>
    </details>
  </section>`;
}

function choice(name, options) {
  const items = options.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join("");
  return `<select name="${name}"><option value=""></option>${items}</select>`;
}

/**
 * 把员工表单里的行集合收成嵌套对象。空表不提交，避免覆盖已读记录。
 */
function attachEmployeeCollections(body, form) {
  form.querySelectorAll("[data-collection]").forEach((section) => {
    const lines = collectCollection(section);
    if (lines.length) {
      assignPath(body, section.dataset.collection, lines);
    }
  });
  const opening = body.openingBalances || {};
  if (body.openingBalanceDate) {
    opening.openingBalanceDate = body.openingBalanceDate;
  }
  if (body.openingTax) {
    opening.tax = body.openingTax;
  }
  delete body.openingBalanceDate;
  delete body.openingTax;
  if (Object.keys(opening).length) {
    body.openingBalances = opening;
  }
}

function assignPath(body, key, value) {
  const parts = key.split(".");
  if (parts.length === 1) {
    body[key] = value;
    return;
  }
  body[parts[0]] = body[parts[0]] || {};
  body[parts[0]][parts[1]] = value;
}

function collectCollection(section) {
  const lines = [];
  section.querySelectorAll("tbody tr").forEach((row) => {
    const line = {};
    let used = false;
    row.querySelectorAll("[data-field]").forEach((input) => {
      if (input.value.trim()) {
        line[input.dataset.field] = input.value.trim();
        used = true;
      }
    });
    if (used) {
      lines.push(line);
    }
  });
  return lines;
}

function clearEmployeeLines(form) {
  form.querySelectorAll("[data-collection] tbody").forEach((body) => {
    body.replaceChildren();
  });
}

/**
 * 按已读员工填入可编辑行。下拉选项来自已经加载的工资项和养老金基金。
 */
function fillEmployeeLines(form, item) {
  clearEmployeeLines(form);
  (item.BankAccounts || []).forEach((bank) => addCollectionRow(form.querySelector('[data-collection="banks"]'), {
    statementText: bank.StatementText,
    accountName: bank.AccountName,
    bsb: bank.BSB,
    accountNumber: bank.AccountNumber,
    amount: bank.Amount,
    remainder: boolText(bank.Remainder)
  }));
  (item.SuperMemberships || []).forEach((membership) => addCollectionRow(form.querySelector('[data-collection="supers"]'), {
    superMembershipId: membership.SuperMembershipID,
    superFundId: membership.SuperFundID,
    employeeNumber: membership.EmployeeNumber
  }));
  const template = item.PayTemplate || {};
  fillNamedLines(form, "payTemplate.earningsLines", template.EarningsLines, (line) => ({
    earningsRateId: line.EarningsRateID,
    calculationType: line.CalculationType,
    annualSalary: line.AnnualSalary,
    ratePerUnit: line.RatePerUnit,
    numberOfUnitsPerWeek: line.NumberOfUnitsPerWeek,
    normalNumberOfUnits: line.NormalNumberOfUnits
  }));
  fillNamedLines(form, "payTemplate.deductionLines", template.DeductionLines, (line) => ({
    deductionTypeId: line.DeductionTypeID,
    calculationType: line.CalculationType,
    percentage: line.Percentage,
    amount: line.Amount
  }));
  fillNamedLines(form, "payTemplate.superLines", template.SuperLines, (line) => ({
    superMembershipId: line.SuperMembershipID,
    contributionType: line.ContributionType,
    calculationType: line.CalculationType,
    expenseAccountCode: line.ExpenseAccountCode,
    liabilityAccountCode: line.LiabilityAccountCode,
    percentage: line.Percentage,
    amount: line.Amount
  }));
  fillNamedLines(form, "payTemplate.reimbursementLines", template.ReimbursementLines, (line) => ({
    reimbursementTypeId: line.ReimbursementTypeID,
    description: line.Description,
    amount: line.Amount
  }));
  fillNamedLines(form, "payTemplate.leaveLines", template.LeaveLines, (line) => ({
    leaveTypeId: line.LeaveTypeID,
    calculationType: line.CalculationType,
    annualNumberOfUnits: line.AnnualNumberOfUnits,
    fullTimeNumberOfUnitsPerPeriod: line.FullTimeNumberOfUnitsPerPeriod,
    numberOfUnits: line.NumberOfUnits
  }));
  const opening = item.OpeningBalances || {};
  fillNamedLines(form, "openingBalances.earningsLines", opening.EarningsLines, (line) => ({
    earningsRateId: line.EarningsRateID,
    amount: line.Amount
  }));
  fillNamedLines(form, "openingBalances.paidLeaveEarningsLines", opening.PaidLeaveEarningsLines, (line) => ({
    leaveTypeId: line.LeaveTypeID,
    amount: line.Amount
  }));
  fillNamedLines(form, "openingBalances.deductionLines", opening.DeductionLines, (line) => ({
    deductionTypeId: line.DeductionTypeID,
    amount: line.Amount
  }));
  fillNamedLines(form, "openingBalances.superLines", opening.SuperLines, (line) => ({
    superMembershipId: line.SuperMembershipID,
    calculationType: line.CalculationType,
    amount: line.Amount
  }));
  fillNamedLines(form, "openingBalances.reimbursementLines", opening.ReimbursementLines, (line) => ({
    reimbursementTypeId: line.ReimbursementTypeID,
    amount: line.Amount
  }));
  fillNamedLines(form, "openingBalances.leaveLines", opening.LeaveLines, (line) => ({
    leaveTypeId: line.LeaveTypeID,
    numberOfUnits: line.NumberOfUnits
  }));
  (item.LeaveBalances || []).forEach((line) => addCollectionRow(form.querySelector('[data-collection="leaveBalances"]'), {
    leaveTypeId: line.LeaveTypeID,
    leaveName: line.LeaveName,
    numberOfUnits: line.NumberOfUnits,
    typeOfUnits: line.TypeOfUnits
  }));
}

function fillNamedLines(form, key, lines, mapLine) {
  const section = form.querySelector(`[data-collection="${key}"]`);
  (lines || []).forEach((line) => addCollectionRow(section, mapLine(line)));
}

function addCollectionRow(section, values) {
  if (!section) {
    return;
  }
  const row = document.createElement("tr");
  EMPLOYEE_COLUMNS[section.dataset.collection].forEach((column) => {
    const cell = document.createElement("td");
    cell.appendChild(collectionControl(column, values));
    row.appendChild(cell);
  });
  const action = document.createElement("td");
  action.innerHTML = `<button type="button" class="ghost remove-collection-row">删除</button>`;
  row.appendChild(action);
  section.querySelector("tbody").appendChild(row);
}

function collectionControl(column, values) {
  const field = column[0];
  const kind = column[2];
  const current = values && values[field] != null ? String(values[field]) : "";
  let control;
  if (kind === "yesno") {
    control = document.createElement("select");
    control.innerHTML = `<option value=""></option><option value="true">是</option><option value="false">否</option>`;
  } else if (Array.isArray(kind)) {
    control = document.createElement("select");
    control.innerHTML = `<option value=""></option>` + kind.map((item) => `<option value="${esc(item)}">${esc(item)}</option>`).join("");
  } else if (kind) {
    control = document.createElement("select");
    const options = lookupPairs(kind).map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join("");
    control.innerHTML = `<option value=""></option>${options}`;
  } else {
    control = document.createElement("input");
  }
  control.dataset.field = field;
  if (current && control.tagName === "SELECT" && !Array.from(control.options).some((option) => option.value === current)) {
    const extra = document.createElement("option");
    extra.value = current;
    extra.textContent = current;
    control.appendChild(extra);
  }
  if (current) {
    control.value = current;
  }
  return control;
}

function lookupPairs(kind) {
  const lookups = (window.xeroPage.state && window.xeroPage.state.payrollLookups) || {};
  const payItems = (lookups.items && lookups.items.body && lookups.items.body.PayItems) || {};
  if (kind === "superFund") {
    return recordList(lookups.funds, "SuperFunds").map((item) => [item.SuperFundID, item.Name || item.USI || item.SuperFundID]);
  }
  const names = {
    earnings: ["EarningsRates", "EarningsRateID"],
    deduction: ["DeductionTypes", "DeductionTypeID"],
    leave: ["LeaveTypes", "LeaveTypeID"],
    reimbursement: ["ReimbursementTypes", "ReimbursementTypeID"]
  };
  const [listName, idName] = names[kind];
  return (payItems[listName] || []).filter((item) => item[idName]).map((item) => [item[idName], item.Name || item[idName]]);
}

function timesheetForm() {
  return `<form id="payroll-form" class="panel edit-fold">
    <details>
    <summary class="panel__title">工时 · 新建 / 修改</summary>
    <p class="payroll-note">每日单位用逗号分隔，个数要覆盖这名员工的工资周期。只替换同一个收入项的那一行。</p>
    <input type="hidden" name="timesheetId">
    <table class="form-grid field-sheet"><tbody>
      ${pair("员工", `<select name="employeeId" id="employee-pick" required></select>`)}
      ${pair("开始", `<input name="startDate" type="date" required>`)}
      ${pair("结束", `<input name="endDate" type="date" required>`)}
      ${pair("状态", `<select name="status"><option>DRAFT</option><option>APPROVED</option><option>PROCESSED</option></select>`)}
      ${pair("收入项", `<select name="earningsRateId" id="ordinary-earnings"></select>`)}
      ${pair("每日单位", `<input name="numberOfUnits" placeholder="8,8,8,8,8,0,0">`)}
    </tbody></table>
    <div class="actions"><button class="primary" type="submit">保存工时</button></div>
    </details>
  </form>`;
}

function payRunForm() {
  return `<form id="payroll-form" class="panel edit-fold">
    <details>
    <summary class="panel__title">工资单 · 新建草稿</summary>
    <p class="payroll-note">一次只新建一张，不带过账状态。未排期工资单才需要填写期间结束日，而且不会自动生成工资条。</p>
    <table class="form-grid field-sheet"><tbody>
      ${pair("工资日历", `<select name="payrollCalendarId" id="payroll-calendar" required></select>`)}
      ${pair("期间结束", `<input name="payRunPeriodEndDate" type="date">`)}
    </tbody></table>
    <div class="actions"><button class="primary" type="submit">新建草稿工资单</button></div>
    </details>
  </form>`;
}

function payItemForm() {
  return `<form id="pay-item-form" class="panel edit-fold">
    <details>
    <summary class="panel__title">工资项 · 新建 / 修改</summary>
    <input type="hidden" name="itemId">
    <table class="form-grid field-sheet"><tbody>
      ${pair("类型", `<select name="kind"><option value="EarningsRates">收入项</option><option value="DeductionTypes">扣款项</option><option value="LeaveTypes">休假项</option><option value="ReimbursementTypes">报销项</option></select>`)}
      ${pair("名称", `<input name="name" required>`)}
      ${kindPair("EarningsRates DeductionTypes ReimbursementTypes", "科目代码", `<input name="accountCode">`)}
      ${kindPair("EarningsRates", "收入类型", `<select name="earningsType"><option>ORDINARYTIMEEARNINGS</option><option>OVERTIMEEARNINGS</option><option>ALLOWANCE</option><option>BONUSESANDCOMMISSIONS</option><option>DIRECTORSFEES</option><option>EMPLOYMENTTERMINATIONPAYMENT</option><option>LUMPSUMA</option><option>LUMPSUMB</option><option>LUMPSUMD</option><option>LUMPSUME</option><option>PAIDPARENTALLEAVE</option><option>WORKERSCOMPENSATION</option></select>`)}
      ${kindPair("EarningsRates", "费率类型", `<select name="rateType"><option>RATEPERUNIT</option><option>MULTIPLE</option><option>FIXEDAMOUNT</option></select>`)}
      ${kindPair("EarningsRates LeaveTypes", "单位", `<input name="typeOfUnits" placeholder="Hours">`)}
      ${kindPair("EarningsRates", "单位金额", `<input name="ratePerUnit">`)}
      ${kindPair("EarningsRates", "倍数", `<input name="multiplier">`)}
      ${kindPair("EarningsRates", "固定金额", `<input name="amount">`)}
      ${kindPair("EarningsRates", "免税", yesNo("isExemptFromTax", false))}
      ${kindPair("EarningsRates", "免养老金", yesNo("isExemptFromSuper", false))}
      ${kindPair("EarningsRates", "计入合格收入", yesNo("isQualifyingEarnings", false))}
      ${kindPair("EarningsRates", "累计休假", yesNo("accrueLeave", true))}
      ${kindPair("EarningsRates", "计入 W1", yesNo("isReportableAsW1", true))}
      ${kindPair("EarningsRates", "ETP 类型", `<input name="employmentTerminationPaymentType">`)}
      ${kindPair("DeductionTypes", "扣款类别", `<select name="deductionCategory"><option>NONE</option><option>UNIONFEES</option><option>WORKPLACEGIVING</option></select>`)}
      ${kindPair("DeductionTypes", "减税", yesNo("reducesTax", false))}
      ${kindPair("DeductionTypes", "减养老金", yesNo("reducesSuper", false))}
      ${kindPair("DeductionTypes", "不计入 W1", yesNo("isExemptFromW1", true))}
      ${kindPair("LeaveTypes", "带薪", yesNo("isPaidLeave", false))}
      ${kindPair("LeaveTypes", "显示在工资条", yesNo("showOnPayslip", false))}
      ${kindPair("LeaveTypes", "休假类别", `<input name="leaveCategoryCode" placeholder="ANNUALLEAVE">`)}
      ${kindPair("LeaveTypes", "年度额度", `<input name="normalEntitlement">`)}
      ${kindPair("LeaveTypes", "休假加载", `<input name="leaveLoadingRate">`)}
      ${kindPair("LeaveTypes", "免 SGC", yesNo("sgcExempt", true))}
      ${pair("启用", yesNo("currentRecord", false, true))}
    </tbody></table>
    <div class="actions"><button class="primary" type="submit">保存工资项</button><button type="button" class="ghost" id="pay-item-reset">改为新建</button></div>
    </details>
  </form>`;
}

function calendarForm() {
  return `<form id="calendar-form" class="panel edit-fold">
    <details>
    <summary class="panel__title">工资日历 · 新建 / 修改</summary>
    <input type="hidden" name="payrollCalendarId">
    <table class="form-grid field-sheet"><tbody>
      ${pair("名称", `<input name="name" required>`)}
      ${pair("周期", `<select name="calendarType"><option>WEEKLY</option><option>FORTNIGHTLY</option><option>FOURWEEKLY</option><option>MONTHLY</option><option>TWICEMONTHLY</option><option>QUARTERLY</option></select>`)}
      ${pair("开始日", `<input name="startDate" type="date" required>`)}
      ${pair("付款日", `<input name="paymentDate" type="date" required>`)}
    </tbody></table>
    <div class="actions"><button class="primary" type="submit">保存工资日历</button></div>
    </details>
  </form>`;
}

function superForm() {
  return `<form id="super-form" class="panel edit-fold">
    <details>
    <summary class="panel__title">养老金基金 · 新建 / 修改</summary>
    <input type="hidden" name="superFundId">
    <table class="form-grid field-sheet"><tbody>
      ${pair("类型", `<select name="type"><option value="REGULATED">监管基金</option><option value="SMSF">自管基金</option></select>`)}
      ${pair("名称", `<input name="name">`)}
      ${pair("ABN", `<input name="abn">`)}
      ${pair("USI", `<input name="usi">`)}
      ${pair("BSB", `<input name="bsb">`)}
      ${pair("账号", `<input name="accountNumber">`)}
      ${pair("户名", `<input name="accountName">`)}
      ${pair("电子服务地址", `<input name="electronicServiceAddress">`)}
      ${pair("雇主编号", `<input name="employerNumber">`)}
    </tbody></table>
    <div class="actions"><button class="primary" type="submit">保存养老金基金</button></div>
    </details>
  </form>`;
}

function payslipEditor(slip) {
  const options = Object.keys(LINE_FIELDS).map((key) => `<option value="${key}">${esc(key)}</option>`).join("");
  return `<form id="payslip-editor" class="panel edit-fold">
    <details>
    <summary class="panel__title">修改这一类明细</summary>
    <p class="payroll-note">提交哪一类，就会带上这一类的全部行。其他类不会出现在请求里。系统算出的税行不能改，只提交手工税行。休假收入行不在工资条里改。</p>
    <table class="form-grid field-sheet"><tbody>${pair("明细类型", `<select name="lineType">${options}</select>`)}</tbody></table>
    <div id="payslip-lines"></div>
    <div class="actions"><button type="button" class="ghost" id="add-line">加一行</button><button class="primary" type="submit">保存这类明细</button></div>
    </details>
  </form>`;
}

function payrollFilters(tab, session) {
  const status = tab === "payRuns"
    ? `<label>状态<select id="payroll-status">
        <option value=""${!session.filters.status ? " selected" : ""}>全部</option>
        <option value="DRAFT"${session.filters.status === "DRAFT" ? " selected" : ""}>草稿</option>
        <option value="POSTED"${session.filters.status === "POSTED" ? " selected" : ""}>已过账</option>
      </select></label>`
    : "";
  return `<div class="filters">${status}<label>ID<input id="payroll-filter-id" value="${esc(session.filters.id || "")}" autocomplete="off" spellcheck="false"></label><button type="button" class="ghost" id="payroll-filter-apply">筛选</button></div>`;
}

function payrollTable(spec, rows, session) {
  const head = `<th></th>` + spec.columns.map((col) => `<th>${esc(col[1])}</th>`).join("") + "<th></th>";
  const body = rows.map((row) => {
    const id = String(row[spec.id] || "");
    const open = session.openRow === id;
    const cells = spec.columns.map((col) => `<td>${esc(payrollCell(row, col))}</td>`).join("");
    return `<tr class="clickable${open ? " expanded" : ""}" data-id="${esc(id)}"><td>${open ? "▼" : "▶"}</td>${cells}<td><button type="button" class="ghost" data-use="${esc(id)}">填入表单</button></td></tr>
      <tr class="detail-row" data-detail-for="${esc(id)}" ${open ? "" : "hidden"}><td colspan="${spec.columns.length + 2}"><div class="detail">加载中…</div></td></tr>`;
  }).join("");
  return `<table class="list-table"><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${spec.columns.length + 2}">这一页没有记录。</td></tr>`}</tbody></table>`;
}

function payrollPager(page, count, enabled) {
  if (!enabled) {
    return "";
  }
  const next = count < PAYROLL_PAGE ? " disabled" : "";
  const prev = page <= 1 ? " disabled" : "";
  return `<div class="pager"><button type="button" class="ghost" id="payroll-prev"${prev}>上一页</button><span>第 ${page} 页 · 每页最多 ${PAYROLL_PAGE} 条</span><button type="button" class="ghost" id="payroll-next"${next}>下一页</button></div>`;
}

function itemSection(kind, label, rows) {
  return `<h3>${esc(label)}</h3>${simpleTable(rows || [], idField(kind), ["Name", "AccountCode", idField(kind)], kind, "pay-item-form")}`;
}

function simpleTable(rows, idFieldName, keys, kind, formId) {
  const head = keys.map((key) => `<th>${esc(key)}</th>`).join("") + "<th></th>";
  const body = (rows || []).map((row) => {
    const id = String(row[idFieldName] || "");
    const cells = keys.map((key) => `<td>${esc(payrollCell(row, [key, key, key.includes("Date") ? "date" : ""]))}</td>`).join("");
    const fill = encodeURIComponent(JSON.stringify(Object.assign({ kind: kind || "" }, row)));
    return `<tr class="clickable" data-id="${esc(id)}"><td class="toggle">▶</td>${cells}<td><button type="button" class="ghost" data-fill="${fill}" data-form="${formId || ""}">填入表单</button></td></tr>
      <tr class="detail-row" data-detail-for="${esc(id)}" hidden><td colspan="${keys.length + 2}">${fieldTree(row)}</td></tr>`;
  }).join("");
  return `<table class="list-table"><thead><tr><th></th>${head}</tr></thead><tbody>${body || `<tr><td colspan="${keys.length + 2}">没有记录。</td></tr>`}</tbody></table>`;
}

function fieldTree(value) {
  const rows = [];
  flattenFields(value, "", rows);
  if (!rows.length) {
    return `<p class="payroll-note">没有字段。</p>`;
  }
  return `<table class="field-tree"><tbody>${rows.map(([name, cell]) => `<tr><th>${esc(name)}</th><td>${cell}</td></tr>`).join("")}</tbody></table>`;
}

function flattenFields(value, name, rows) {
  if (Array.isArray(value)) {
    if (!value.length) {
      rows.push([name, esc("[]")]);
      return;
    }
    value.forEach((item, index) => flattenFields(item, `${name}[${index}]`, rows));
    return;
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value);
    if (!keys.length) {
      rows.push([name || "空对象", esc("{}")]);
      return;
    }
    keys.forEach((key) => flattenFields(value[key], name ? `${name}.${key}` : key, rows));
    return;
  }
  rows.push([name, esc(showField(value))]);
}

function showField(value) {
  if (value == null) {
    return "";
  }
  if (typeof value === "string" && value.startsWith("/Date(")) {
    return `${formatDate(value)} ${value}`;
  }
  return String(value);
}

function payrollCell(row, col) {
  const value = row[col[0]];
  if (col[2] === "date") {
    return formatDate(value);
  }
  if (value && typeof value === "object") {
    return value.Name || "";
  }
  return value == null ? "" : String(value);
}

function bindPayrollFilters(root, tab) {
  const apply = () => {
    const session = window.xeroPage.sessionOf(tab);
    const status = root.querySelector("#payroll-status");
    const idInput = root.querySelector("#payroll-filter-id");
    session.page = 1;
    session.openRow = null;
    session.filters.status = status ? status.value : "";
    session.filters.id = idInput ? idInput.value.trim() : "";
    window.xeroPage.syncActiveSession();
    session.loaded = false;
    window.xeroPage.loadPane(tab);
  };
  const status = root.querySelector("#payroll-status");
  if (status) {
    status.addEventListener("change", apply);
  }
  root.querySelector("#payroll-filter-apply").addEventListener("click", apply);
  root.querySelector("#payroll-filter-id").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      apply();
    }
  });
}

function bindPayrollPager(root, tab) {
  const prev = root.querySelector("#payroll-prev");
  const next = root.querySelector("#payroll-next");
  if (!prev || !next) {
    return;
  }
  prev.onclick = () => changePayrollPage(tab, -1);
  next.onclick = () => changePayrollPage(tab, 1);
}

function changePayrollPage(tab, delta) {
  const session = window.xeroPage.sessionOf(tab);
  session.page += delta;
  session.openRow = null;
  session.loaded = false;
  window.xeroPage.syncActiveSession();
  window.xeroPage.loadPane(tab);
}

function bindPayrollRows(root, tab, spec) {
  root.querySelectorAll("tr.clickable").forEach((tr) => {
    tr.addEventListener("click", async (event) => {
      if (event.target.closest("button, a, input, select, label")) {
        return;
      }
      await toggleDetail(root, tab, spec, tr.dataset.id);
    });
  });
  root.querySelectorAll("[data-use]").forEach((button) => {
    button.addEventListener("click", async () => {
      const data = await payrollGet(spec.detail + encodeURIComponent(button.dataset.use));
      const item = firstRecord(data, spec.array);
      const form = root.querySelector("#payroll-form");
      if (item && form) {
        fillKnownForm(tab, form, item);
      }
    });
  });
  root.querySelectorAll("tr.clickable .toggle, tr.clickable").forEach(() => {});
  bindSimpleToggles(root);
}

async function toggleDetail(root, tab, spec, id) {
  const session = window.xeroPage.sessionOf(tab);
  const detailRow = Array.from(root.querySelectorAll("tr.detail-row")).find((row) => row.dataset.detailFor === id);
  const tr = Array.from(root.querySelectorAll("tr.clickable")).find((row) => row.dataset.id === id);
  if (!detailRow || !tr) {
    return;
  }
  if (session.openRow === id) {
    session.openRow = null;
    detailRow.hidden = true;
    tr.classList.remove("expanded");
    tr.querySelector("td").textContent = "▶";
    return;
  }
  root.querySelectorAll("tr.detail-row").forEach((row) => {
    row.hidden = true;
  });
  session.openRow = id;
  tr.classList.add("expanded");
  tr.querySelector("td").textContent = "▼";
  detailRow.hidden = false;
  const box = detailRow.querySelector(".detail");
  box.textContent = "加载中…";
  const data = await payrollGet(spec.detail + encodeURIComponent(id));
  if (!detailRow.isConnected) {
    return;
  }
  const item = firstRecord(data, spec.array) || {};
  box.innerHTML = detailActions(tab, item) + fieldTree(item);
  bindDetailActions(box, tab, item);
}

function detailActions(tab, item) {
  if (tab !== "payRuns") {
    return "";
  }
  const slips = (item.Payslips || []).map((slip) =>
    `<button type="button" class="ghost" data-slip="${esc(slip.PayslipID)}">${esc((slip.FirstName || "") + " " + (slip.LastName || "") + " 工资条")}</button>`).join("");
  const draft = item.PayRunStatus === "DRAFT";
  const edit = draft ? `<form class="payrun-edit"><input type="hidden" name="payRunId" value="${esc(item.PayRunID)}">
      <table class="form-grid field-sheet"><tbody>
        ${pair("期间开始", `<input name="payRunPeriodStartDate" type="date" value="${esc(formatDate(item.PayRunPeriodStartDate))}">`)}
        ${pair("期间结束", `<input name="payRunPeriodEndDate" type="date" value="${esc(formatDate(item.PayRunPeriodEndDate))}">`)}
        ${pair("付款日", `<input name="paymentDate" type="date" value="${esc(formatDate(item.PaymentDate))}">`)}
      </tbody></table>
      <div class="actions"><button class="primary" type="submit">保存期间</button><button type="button" class="ghost" data-post="${esc(item.PayRunID)}">过账</button></div>
    </form>` : `<p class="payroll-note">已过账的工资单只展示字段。</p>`;
  return `<div class="payroll-actions">${slips}</div>${edit}`;
}

function bindDetailActions(box, tab, item) {
  box.querySelectorAll("[data-slip]").forEach((button) => {
    button.addEventListener("click", () => openPayslip(button.dataset.slip, item.PayRunID, item.PayRunStatus === "DRAFT"));
  });
  const form = box.querySelector(".payrun-edit");
  if (!form) {
    return;
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = readForm(form);
    const id = body.payRunId;
    delete body.payRunId;
    if (await payrollSend("/xero/api/payroll/pay-runs/" + encodeURIComponent(id), body)) {
      reloadPayroll("payRuns");
    }
  });
  const post = form.querySelector("[data-post]");
  if (post) {
    post.addEventListener("click", () => postPayRun(post.dataset.post));
  }
}

function bindSimpleToggles(root) {
  root.querySelectorAll("td.toggle").forEach((cell) => {
    const tr = cell.closest("tr");
    tr.addEventListener("click", (event) => {
      if (event.target.closest("button, a, input, select")) {
        return;
      }
      const detail = tr.nextElementSibling;
      if (!detail) {
        return;
      }
      detail.hidden = !detail.hidden;
      cell.textContent = detail.hidden ? "▶" : "▼";
    });
  });
}

async function bindPayrollForm(root, tab) {
  const form = root.querySelector("#payroll-form");
  if (!form) {
    return;
  }
  await fillPayrollSelects(root);
  const reset = root.querySelector("#payroll-reset");
  if (reset) {
    reset.addEventListener("click", () => {
      form.reset();
      const employeeId = form.querySelector("[name=employeeId]");
      if (employeeId) {
        employeeId.value = "";
      }
      const country = form.querySelector("[name=country]");
      if (country) {
        country.value = "AUSTRALIA";
      }
      clearEmployeeLines(form);
    });
  }
  form.querySelectorAll(".add-collection-row").forEach((button) => {
    button.addEventListener("click", () => addCollectionRow(button.closest("[data-collection]"), {}));
  });
  form.addEventListener("click", (event) => {
    const remove = event.target.closest(".remove-collection-row");
    if (remove) {
      remove.closest("tr").remove();
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = readForm(form);
    if (tab === "employees") {
      attachEmployeeCollections(body, form);
    }
    let path = "/xero/api/payroll/";
    if (tab === "employees") {
      const id = body.employeeId;
      delete body.employeeId;
      path += id ? "employees/" + encodeURIComponent(id) : "employees";
    } else if (tab === "timesheets") {
      const id = body.timesheetId;
      delete body.timesheetId;
      path += id ? "timesheets/" + encodeURIComponent(id) : "timesheets";
    } else {
      path += "pay-runs";
    }
    if (await payrollSend(path, body)) {
      reloadPayroll(tab);
    }
  });
}

function bindPayItemForm(root) {
  const form = root.querySelector("#pay-item-form");
  if (!form) {
    return;
  }
  const kind = form.querySelector("[name=kind]");
  kind.addEventListener("change", () => syncPayItemFields(form));
  syncPayItemFields(form);
  form.querySelector("#pay-item-reset").addEventListener("click", () => {
    const selected = kind.value;
    form.reset();
    kind.value = selected;
    form.querySelector("[name=itemId]").value = "";
    syncPayItemFields(form);
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (await payrollSend("/xero/api/payroll/pay-items", readForm(form))) {
      reloadPayroll("payrollSettings");
    }
  });
}

function bindNamedForm(root, selector, path, idName, tab) {
  const form = root.querySelector(selector);
  if (!form) {
    return;
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = readForm(form);
    const id = body[idName];
    delete body[idName];
    const target = id ? path + "/" + encodeURIComponent(id) : path;
    if (await payrollSend(target, body)) {
      reloadPayroll(tab);
    }
  });
}

function bindFillButtons(root, fill) {
  root.querySelectorAll("[data-fill]").forEach((button) => {
    button.addEventListener("click", () => fill(button));
  });
}

function bindPayslipEditor(form, session) {
  const box = form.querySelector("#payslip-lines");
  const paint = () => {
    const type = form.querySelector("[name=lineType]").value;
    const source = type === "TaxLines"
      ? (session.payslip.TaxLines || []).filter((line) => line.ManualTaxType)
      : (session.payslip[type] || []);
    box.innerHTML = lineTable(type, source.length ? source : [{}]);
  };
  form.querySelector("[name=lineType]").addEventListener("change", paint);
  form.querySelector("#add-line").addEventListener("click", () => {
    const type = form.querySelector("[name=lineType]").value;
    box.querySelector("tbody").insertAdjacentHTML("beforeend", lineRow(type, {}));
  });
  paint();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const type = form.querySelector("[name=lineType]").value;
    const lines = [];
    box.querySelectorAll("tr").forEach((tr) => {
      const line = {};
      let used = false;
      tr.querySelectorAll("[data-field]").forEach((input) => {
        if (input.value.trim()) {
          line[input.dataset.field] = input.value.trim();
          used = true;
        }
      });
      if (used) {
        lines.push(line);
      }
    });
    const body = { payRunId: session.payRunId, lineType: type, lines };
    if (await payrollSend("/xero/api/payroll/payslips/" + encodeURIComponent(session.filters.id), body)) {
      reloadPayroll("payslips");
    }
  });
}

function lineTable(type, lines) {
  const fields = LINE_FIELDS[type];
  const head = fields.map((field) => `<th>${esc(field)}</th>`).join("");
  const body = lines.map((line) => lineRow(type, line)).join("");
  return `<table class="list-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function lineRow(type, line) {
  const cells = LINE_FIELDS[type].map((field) => {
    const value = line[field] == null ? "" : field.includes("Date") ? formatDate(line[field]) : line[field];
    const inputType = field.includes("Date") ? "date" : "text";
    return `<td><input data-field="${field}" type="${inputType}" value="${esc(value)}"></td>`;
  }).join("");
  return `<tr>${cells}</tr>`;
}

function syncPayItemFields(form) {
  const kind = form.querySelector("[name=kind]").value;
  form.querySelectorAll("[data-kinds]").forEach((row) => {
    row.hidden = !row.dataset.kinds.split(" ").includes(kind);
  });
}

async function fillPayrollSelects(root) {
  const lookups = await loadLookups();
  const payItems = (lookups.items.body && lookups.items.body.PayItems) || {};
  const earnings = [["", "不选择"]].concat((payItems.EarningsRates || []).map((item) => [item.EarningsRateID, item.Name || item.EarningsRateID]));
  const calendars = [["", "不选择"]].concat(recordList(lookups.calendars, "PayrollCalendars").map((item) => [item.PayrollCalendarID, item.Name || item.PayrollCalendarID]));
  const funds = [["", "不选择"]].concat(recordList(lookups.funds, "SuperFunds").map((item) => [item.SuperFundID, item.Name || item.USI || item.SuperFundID]));
  const employees = [["", "不选择"]].concat(recordList(lookups.employees, "Employees").map((item) => [item.EmployeeID, `${item.FirstName || ""} ${item.LastName || ""}`.trim()]));
  fillSelect(root, "ordinary-earnings", earnings);
  fillSelect(root, "payroll-calendar", calendars);
  fillSelect(root, "super-fund", funds);
  fillSelect(root, "employee-pick", employees);
}

async function loadLookups() {
  const state = window.xeroPage.state;
  if (!state.payrollLookups) {
    const [employees, calendars, items, funds] = await Promise.all([
      payrollGet("/xero/api/payroll/employees", 1),
      payrollGet("/xero/api/payroll/calendars", 1),
      payrollGet("/xero/api/payroll/pay-items"),
      payrollGet("/xero/api/payroll/super-funds", 1)
    ]);
    state.payrollLookups = { employees, calendars, items, funds };
  }
  return state.payrollLookups;
}

function fillKnownForm(tab, form, item) {
  if (tab === "employees") {
    assign(form, {
      employeeId: item.EmployeeID,
      firstName: item.FirstName,
      lastName: item.LastName,
      dateOfBirth: formatDate(item.DateOfBirth),
      addressLine1: item.HomeAddress && item.HomeAddress.AddressLine1,
      addressLine2: item.HomeAddress && item.HomeAddress.AddressLine2,
      city: item.HomeAddress && item.HomeAddress.City,
      region: item.HomeAddress && item.HomeAddress.Region,
      postalCode: item.HomeAddress && item.HomeAddress.PostalCode,
      country: item.HomeAddress && item.HomeAddress.Country,
      title: item.Title,
      middleNames: item.MiddleNames,
      email: item.Email,
      gender: item.Gender,
      phone: item.Phone,
      mobile: item.Mobile,
      jobTitle: item.JobTitle,
      classification: item.Classification,
      ordinaryEarningsRateId: item.OrdinaryEarningsRateID,
      payrollCalendarId: item.PayrollCalendarID,
      employeeGroupName: item.EmployeeGroupName,
      startDate: formatDate(item.StartDate),
      terminationDate: formatDate(item.TerminationDate),
      terminationReason: item.TerminationReason,
      status: item.Status,
      incomeType: item.IncomeType,
      employmentType: item.EmploymentType,
      countryOfResidence: item.CountryOfResidence,
      twitterUserName: item.TwitterUserName
    });
    const tax = item.TaxDeclaration || {};
    const opening = item.OpeningBalances || {};
    assign(form, {
      employmentBasis: tax.EmploymentBasis,
      taxFileNumber: tax.TaxFileNumber,
      tfnExemptionType: tax.TFNExemptionType,
      taxAbn: tax.ABN,
      residencyStatus: tax.ResidencyStatus,
      taxScaleType: tax.TaxScaleType,
      workCondition: tax.WorkCondition,
      seniorMaritalStatus: tax.SeniorMaritalStatus,
      taxOffsetEstimatedAmount: tax.TaxOffsetEstimatedAmount,
      upwardVariationTaxWithholdingAmount: tax.UpwardVariationTaxWithholdingAmount,
      approvedWithholdingVariationPercentage: tax.ApprovedWithholdingVariationPercentage,
      openingBalanceDate: formatDate(opening.OpeningBalanceDate),
      openingTax: opening.Tax
    });
    ["australianResidentForTaxPurposes", "taxFreeThresholdClaimed", "hasLoanOrStudentDebt",
      "eligibleToReceiveLeaveLoading", "includeLeaveLoadingInSgc", "includeLeaveLoadingInQualifyingEarnings",
      "isAuthorisedToApproveLeave", "isAuthorisedToApproveTimesheets"].forEach((name) => {
      const source = {
        australianResidentForTaxPurposes: tax.AustralianResidentForTaxPurposes,
        taxFreeThresholdClaimed: tax.TaxFreeThresholdClaimed,
        hasLoanOrStudentDebt: tax.HasLoanOrStudentDebt,
        eligibleToReceiveLeaveLoading: tax.EligibleToReceiveLeaveLoading,
        includeLeaveLoadingInSgc: tax.IncludeLeaveLoadingInSGC,
        includeLeaveLoadingInQualifyingEarnings: tax.IncludeLeaveLoadingInQualifyingEarnings,
        isAuthorisedToApproveLeave: item.IsAuthorisedToApproveLeave,
        isAuthorisedToApproveTimesheets: item.IsAuthorisedToApproveTimesheets
      }[name];
      const field = form.elements[name];
      if (field && source != null) {
        field.value = boolText(source);
      }
    });
    fillEmployeeLines(form, item);
  } else if (tab === "timesheets") {
    const line = (item.TimesheetLines || [])[0] || {};
    assign(form, {
      timesheetId: item.TimesheetID,
      employeeId: item.EmployeeID,
      startDate: formatDate(item.StartDate),
      endDate: formatDate(item.EndDate),
      status: item.Status,
      earningsRateId: line.EarningsRateID,
      numberOfUnits: Array.isArray(line.NumberOfUnits) ? line.NumberOfUnits.join(",") : ""
    });
  }
  openEditFold(form);
  form.scrollIntoView({ block: "nearest" });
}

/**
 * 填入已读记录时展开这个编辑区。页面初次渲染仍保持收起。
 */
function openEditFold(form) {
  const fold = form.querySelector(":scope > details");
  if (fold) {
    fold.open = true;
  }
  form.querySelectorAll("[data-collection]").forEach((section) => {
    const nested = section.querySelector("details");
    if (nested && section.querySelector("tbody tr")) {
      nested.open = true;
    }
  });
}

function fillForm(form, item) {
  if (item.kind) {
    assign(form, {
      kind: item.kind,
      itemId: item[idField(item.kind)] || "",
      name: item.Name,
      accountCode: item.AccountCode,
      earningsType: item.EarningsType,
      rateType: item.RateType,
      typeOfUnits: item.TypeOfUnits,
      ratePerUnit: item.RatePerUnit,
      multiplier: item.Multiplier,
      amount: item.Amount,
      isExemptFromTax: boolText(item.IsExemptFromTax),
      isExemptFromSuper: boolText(item.IsExemptFromSuper),
      isQualifyingEarnings: boolText(item.IsQualifyingEarnings),
      accrueLeave: boolText(item.AccrueLeave),
      isReportableAsW1: boolText(item.IsReportableAsW1),
      employmentTerminationPaymentType: item.EmploymentTerminationPaymentType,
      deductionCategory: item.DeductionCategory,
      reducesTax: boolText(item.ReducesTax),
      reducesSuper: boolText(item.ReducesSuper),
      isExemptFromW1: boolText(item.IsExemptFromW1),
      isPaidLeave: boolText(item.IsPaidLeave),
      showOnPayslip: boolText(item.ShowOnPayslip),
      leaveCategoryCode: item.LeaveCategoryCode,
      normalEntitlement: item.NormalEntitlement,
      leaveLoadingRate: item.LeaveLoadingRate,
      sgcExempt: boolText(item.SGCExempt),
      currentRecord: item.CurrentRecord === false ? "false" : "true"
    });
    openEditFold(form);
    form.scrollIntoView({ block: "nearest" });
    return;
  }
  assign(form, {
    payrollCalendarId: item.PayrollCalendarID,
    name: item.Name,
    calendarType: item.CalendarType,
    startDate: formatDate(item.StartDate),
    paymentDate: formatDate(item.PaymentDate),
    superFundId: item.SuperFundID,
    type: item.Type,
    abn: item.ABN,
    usi: item.USI,
    bsb: item.BSB,
    accountNumber: item.AccountNumber,
    accountName: item.AccountName,
    electronicServiceAddress: item.ElectronicServiceAddress,
    employerNumber: item.EmployerNumber
  });
  openEditFold(form);
  form.scrollIntoView({ block: "nearest" });
}

function assign(form, values) {
  Object.keys(values).forEach((key) => {
    const field = form.elements[key];
    if (!field || values[key] == null) {
      return;
    }
    field.value = String(values[key]);
  });
}

function readForm(form) {
  const body = { tenantId: window.xeroPage.state.tenantId };
  new FormData(form).forEach((value, key) => {
    body[key] = typeof value === "string" ? value.trim() : value;
  });
  return body;
}

function openPayslip(payslipId, payRunId, draft) {
  const page = window.xeroPage;
  const session = page.sessionOf("payslips");
  session.loaded = false;
  session.filters.id = payslipId;
  session.payRunId = payRunId;
  session.draft = draft;
  page.openTab("payslips", { reload: true });
}

async function postPayRun(id) {
  const ok = await payrollSend("/xero/api/payroll/pay-runs/" + encodeURIComponent(id) + "/post", {
    tenantId: window.xeroPage.state.tenantId
  });
  if (ok) {
    reloadPayroll("payRuns");
  }
}

function reloadPayroll(tab) {
  const page = window.xeroPage;
  page.state.payrollLookups = null;
  const session = page.sessionOf(tab);
  session.loaded = false;
  page.loadPane(tab);
}

/**
 * 工资请求失败时展示 Xero 正文，不改会计页的 api()。
 */
async function payrollGet(path, page, extra) {
  const state = window.xeroPage.state;
  let url = path + (path.includes("?") ? "&" : "?") + "tenantId=" + encodeURIComponent(state.tenantId);
  if (page) {
    url += "&page=" + encodeURIComponent(page);
  }
  if (extra && extra.status) {
    url += "&status=" + encodeURIComponent(extra.status);
  }
  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    window.xeroPage.showBanner(payrollErrorText(data));
  }
  return data;
}

async function payrollSend(path, body) {
  let data = {};
  let ok = false;
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    data = await response.json().catch(() => ({}));
    ok = response.ok;
  } catch (error) {
    data = { message: "网络错误，没有拿到接口响应" };
  }
  window.xeroPage.showResult(ok, data);
  if (!ok) {
    window.xeroPage.showBanner(payrollErrorText(data));
  } else {
    document.getElementById("banner").hidden = true;
  }
  return ok;
}

function payrollErrorText(data) {
  const body = data && data.body;
  if (body && typeof body === "object" && body.Message) {
    return body.Message;
  }
  if (typeof body === "string" && body.trim()) {
    return body;
  }
  if (data && data.message) {
    return data.message;
  }
  return "请求失败";
}

function recordList(data, key) {
  const value = data && data.body && data.body[key];
  return Array.isArray(value) ? value : [];
}

function firstRecord(data, key) {
  const value = data && data.body && data.body[key];
  if (Array.isArray(value)) {
    return value[0] || null;
  }
  if (value && typeof value === "object") {
    return value;
  }
  return null;
}

function pair(label, control) {
  return `<tr><th>${esc(label)}</th><td>${control}</td></tr>`;
}

function kindPair(kinds, label, control) {
  return `<tr data-kinds="${kinds}"><th>${esc(label)}</th><td>${control}</td></tr>`;
}

function yesNo(name, optional, selected) {
  const yes = selected === true ? " selected" : "";
  const no = selected === true ? "" : optional ? "" : " selected";
  const blank = optional ? `<option value=""${!yes && !no ? " selected" : ""}></option>` : "";
  return `<select name="${name}">${blank}<option value="true"${yes}>是</option><option value="false"${no}>否</option></select>`;
}

function stateSelect() {
  return `<select name="region" required><option value=""></option><option>NSW</option><option>VIC</option><option>QLD</option><option>SA</option><option>WA</option><option>TAS</option><option>ACT</option><option>NT</option></select>`;
}

function boolText(value) {
  if (value === true) {
    return "true";
  }
  if (value === false) {
    return "false";
  }
  return "";
}

function idField(kind) {
  return {
    EarningsRates: "EarningsRateID",
    DeductionTypes: "DeductionTypeID",
    LeaveTypes: "LeaveTypeID",
    ReimbursementTypes: "ReimbursementTypeID"
  }[kind] || "ID";
}
