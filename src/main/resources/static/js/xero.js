const PAGE_SIZE = 10;

const state = {
  tab: "organisation",
  page: 1,
  tenantId: sessionStorage.getItem("xero-tenant") || "",
  filters: { type: "", status: "", reconciled: "", id: "" },
  accounts: [],
  taxRates: [],
  contacts: [],
  invoices: [],
  openRow: null,
  pendingInvoice: null
};

const view = document.getElementById("view");
const banner = document.getElementById("banner");
const tenantSelect = document.getElementById("tenant");
const tenantIdLabel = document.getElementById("tenant-id");

const TYPE_LABEL = {
  ACCREC: "销售发票",
  ACCPAY: "采购账单",
  BANK: "银行",
  RECEIVE: "收款",
  SPEND: "付款",
  "RECEIVE-PREPAYMENT": "预收",
  "SPEND-PREPAYMENT": "预付",
  "RECEIVE-OVERPAYMENT": "超收",
  "SPEND-OVERPAYMENT": "超付"
};

const STATUS_LABEL = {
  DRAFT: "草稿",
  SUBMITTED: "已提交",
  AUTHORISED: "已核准",
  PAID: "已付清",
  VOIDED: "已作废",
  DELETED: "已删除"
};

document.querySelectorAll(".side button").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".side button").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    state.tab = button.dataset.tab;
    state.page = 1;
    state.openRow = null;
    state.filters = { type: "", status: "", reconciled: "", id: "" };
    loadTab();
  });
});

tenantSelect.addEventListener("change", () => {
  state.tenantId = tenantSelect.value;
  sessionStorage.setItem("xero-tenant", state.tenantId);
  syncTenantIdLabel();
  state.accounts = [];
  state.taxRates = [];
  state.contacts = [];
  state.invoices = [];
  state.page = 1;
  state.openRow = null;
  loadTab();
});

if (new URLSearchParams(location.search).get("authError") === "1") {
  showBanner("授权没有完成。请再点一次页头图标。");
}

boot();

async function boot() {
  const status = await api("/xero/api/auth-status");
  if (!status.authorized) {
    showBanner("还没有授权。点击右上角图标前往 Xero。");
  }
  const data = await api("/xero/api/tenants");
  const tenants = data.tenants || [];
  tenantSelect.innerHTML = tenants.map((item) =>
    `<option value="${esc(item.tenantId)}">${esc(item.tenantName || item.tenantId)}</option>`).join("");
  if (!tenants.length) {
    showBanner("还没有组织。授权完成后再进入这一页。");
    return;
  }
  if (!tenants.some((item) => item.tenantId === state.tenantId)) {
    state.tenantId = tenants[0].tenantId;
  }
  tenantSelect.value = state.tenantId;
  sessionStorage.setItem("xero-tenant", state.tenantId);
  syncTenantIdLabel();
  loadTab();
}

function syncTenantIdLabel() {
  const id = tenantSelect.value || state.tenantId || "";
  tenantIdLabel.textContent = id ? `ID ${id}` : "";
}

async function loadTab() {
  if (!state.tenantId) {
    return;
  }
  if (state.tab === "organisation") {
    const data = await xeroGet("/xero/api/organisation");
    const org = first(data, "Organisations");
    view.innerHTML = org ? orgTable(org) : `<pre class="detail">${esc(JSON.stringify(data, null, 2))}</pre>`;
    return;
  }
  const spec = tabSpec(state.tab);
  const idFilter = (state.filters.id || "").trim();
  let rows;
  if (idFilter && spec.detail) {
    const data = await xeroGet(spec.detail + encodeURIComponent(idFilter));
    const item = first(data, spec.array);
    rows = item ? [item] : [];
  } else {
    const data = await xeroGet(spec.list, spec.paged !== false);
    rows = (data.body && data.body[spec.array]) || [];
  }
  const pager = spec.paged === false ? "" : pagerHtml();
  view.innerHTML = spec.form() + filterHtml(spec) + tableHtml(spec, rows) + pager;
  if (spec.paged !== false) {
    bindPager(idFilter ? Math.min(rows.length, PAGE_SIZE) : rows.length);
  }
  bindFilters(spec);
  bindRows(spec, rows);
  if (spec.after) {
    await spec.after();
  }
}

function tabSpec(tab) {
  if (tab === "contacts") {
    return {
      list: "/xero/api/contacts",
      array: "Contacts",
      columns: [
        { key: "Name", label: "名称" },
        { key: "EmailAddress", label: "邮箱" },
        { key: "ContactID", label: "联系人 ID" }
      ],
      id: "ContactID",
      detail: "/xero/api/contacts/",
      filters: ["id"],
      form: contactForm,
      after: () => bindContactForm()
    };
  }
  if (tab === "accounts") {
    return {
      list: "/xero/api/accounts?bank=1",
      array: "Accounts",
      columns: [
        { key: "Code", label: "代码" },
        { key: "Name", label: "名称" },
        { key: "Type", label: "类型", kind: "type" },
        { key: "Status", label: "状态", kind: "accountStatus" },
        { key: "BankAccountNumber", label: "银行账号" },
        { key: "CurrencyCode", label: "币种" },
        { key: "AccountID", label: "科目 ID" }
      ],
      id: "AccountID",
      filters: [],
      paged: false,
      localDetail: true,
      form: () => ""
    };
  }
  if (tab === "invoices") {
    return {
      list: "/xero/api/invoices",
      array: "Invoices",
      columns: [
        { key: "InvoiceNumber", label: "单据号" },
        { key: "Type", label: "类型", kind: "type" },
        { key: "Status", label: "状态", kind: "status" },
        { key: "Date", label: "日期", kind: "date" },
        { key: "Total", label: "总额" },
        { key: "AmountPaid", label: "已付" },
        { key: "AmountDue", label: "尚欠" },
        { key: "InvoiceID", label: "发票 ID" }
      ],
      id: "InvoiceID",
      detail: "/xero/api/invoices/",
      filters: ["type", "status", "id"],
      form: invoiceForm,
      after: () => bindInvoiceForm()
    };
  }
  if (tab === "payments") {
    return {
      list: "/xero/api/payments",
      array: "Payments",
      columns: [
        { key: "Date", label: "日期", kind: "date" },
        { key: "Amount", label: "金额" },
        { key: "Status", label: "状态", kind: "status" },
        { key: "IsReconciled", label: "对账", kind: "reconciled" },
        { key: "PaymentID", label: "收付款 ID" }
      ],
      id: "PaymentID",
      detail: "/xero/api/payments/",
      filters: ["status", "reconciled", "id"],
      form: paymentForm,
      after: () => bindPaymentForm()
    };
  }
  if (tab === "bankTransactions") {
    return {
      list: "/xero/api/bank-transactions",
      array: "BankTransactions",
      columns: [
        { key: "Type", label: "类型", kind: "type" },
        { key: "Date", label: "日期", kind: "date" },
        { key: "Total", label: "总额" },
        { key: "IsReconciled", label: "对账", kind: "reconciled" },
        { key: "Reference", label: "参考号" },
        { key: "BankTransactionID", label: "银行收支 ID" }
      ],
      id: "BankTransactionID",
      detail: "/xero/api/bank-transactions/",
      filters: ["type", "reconciled", "id"],
      form: bankForm,
      after: () => bindBankForm()
    };
  }
  return {
    list: "/xero/api/bank-transfers",
    array: "BankTransfers",
    columns: [
      { key: "Date", label: "日期", kind: "date" },
      { key: "Amount", label: "金额" },
      { key: "BankTransferID", label: "转账 ID" }
    ],
    id: "BankTransferID",
    detail: "/xero/api/bank-transfers/",
    filters: ["id"],
    form: transferForm,
    after: () => bindTransferForm()
  };
}

function orgTable(org) {
  const fields = [
    ["名称", org.Name],
    ["法定名称", org.LegalName],
    ["状态", org.OrganisationStatus],
    ["本位币", org.BaseCurrency],
    ["国家", org.CountryCode],
    ["短码", org.ShortCode],
    ["组织 ID", org.OrganisationID]
  ];
  return `<table class="kv"><tbody>${fields.map(([label, value]) =>
    `<tr><th>${esc(label)}</th><td>${esc(value || "")}</td></tr>`).join("")}</tbody></table>`;
}

function filterHtml(spec) {
  if (!spec.filters.length) {
    return "";
  }
  let html = `<div class="filters">`;
  if (spec.filters.includes("type")) {
    const options = state.tab === "invoices"
      ? [["", "全部类型"], ["ACCREC", "销售发票"], ["ACCPAY", "采购账单"]]
      : [["", "全部类型"], ["SPEND", "付款"], ["RECEIVE", "收款"]];
    html += `<label>类型<select id="filter-type">${options.map(([v, t]) =>
      `<option value="${esc(v)}"${state.filters.type === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  }
  if (spec.filters.includes("status")) {
    const options = [
      ["", "全部状态"],
      ["DRAFT", "草稿"],
      ["SUBMITTED", "已提交"],
      ["AUTHORISED", "已核准"],
      ["PAID", "已付清"],
      ["VOIDED", "已作废"],
      ["DELETED", "已删除"]
    ];
    html += `<label>状态<select id="filter-status">${options.map(([v, t]) =>
      `<option value="${esc(v)}"${state.filters.status === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  }
  if (spec.filters.includes("reconciled")) {
    const options = [["", "全部对账"], ["true", "已对账"], ["false", "未对账"]];
    html += `<label>对账<select id="filter-reconciled">${options.map(([v, t]) =>
      `<option value="${esc(v)}"${state.filters.reconciled === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  }
  if (spec.filters.includes("id")) {
    html += `<label>ID<input id="filter-id" class="filter-id" type="text" placeholder="粘贴单据 ID" value="${esc(state.filters.id || "")}" autocomplete="off" spellcheck="false"></label>`;
    html += `<button type="button" class="ghost" id="filter-apply">筛选</button>`;
  }
  return html + `</div>`;
}

function payCell(row) {
  if (state.tab !== "invoices") {
    return "";
  }
  if (row.Status !== "AUTHORISED" || Math.abs(Number(row.AmountDue) || 0) < 0.0001) {
    return "<td></td>";
  }
  if (row.Type === "ACCREC") {
    return `<td><button type="button" class="pay-btn receive" data-pay="${esc(row.InvoiceID)}">收</button></td>`;
  }
  if (row.Type === "ACCPAY") {
    return `<td><button type="button" class="pay-btn spend" data-pay="${esc(row.InvoiceID)}">付</button></td>`;
  }
  return "<td></td>";
}

function tableHtml(spec, rows) {
  const extra = state.tab === "invoices" ? "<th></th>" : "";
  const head = `<th></th>` + spec.columns.map((col) => `<th>${esc(col.label)}</th>`).join("") + extra;
  const span = spec.columns.length + (state.tab === "invoices" ? 2 : 1);
  const body = rows.map((row) => {
    const open = state.openRow === String(row[spec.id]);
    const cells = spec.columns.map((col) => `<td>${esc(displayCell(row, col))}</td>`).join("");
    return `<tr class="clickable${open ? " expanded" : ""}" data-id="${esc(row[spec.id])}">
      <td>${open ? "▼" : "▶"}</td>${cells}${payCell(row)}</tr>
      <tr class="detail-row" data-detail-for="${esc(row[spec.id])}" ${open ? "" : "hidden"}>
        <td colspan="${span}"><pre class="detail">加载中…</pre></td>
      </tr>`;
  }).join("");
  return `<table class="list-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function pagerHtml() {
  return `<div class="pager"><button type="button" class="ghost" id="prev">上一页</button><span>第 ${state.page} 页 · 每页 ${PAGE_SIZE} 条</span><button type="button" class="ghost" id="next">下一页</button></div>`;
}

function bindPager(count) {
  document.getElementById("prev").disabled = state.page <= 1;
  document.getElementById("next").disabled = count < PAGE_SIZE;
  document.getElementById("prev").onclick = () => {
    state.page -= 1;
    state.openRow = null;
    loadTab();
  };
  document.getElementById("next").onclick = () => {
    state.page += 1;
    state.openRow = null;
    loadTab();
  };
}

function bindFilters(spec) {
  const reload = () => {
    state.page = 1;
    state.openRow = null;
    if (document.getElementById("filter-type")) {
      state.filters.type = document.getElementById("filter-type").value;
    }
    if (document.getElementById("filter-status")) {
      state.filters.status = document.getElementById("filter-status").value;
    }
    if (document.getElementById("filter-reconciled")) {
      state.filters.reconciled = document.getElementById("filter-reconciled").value;
    }
    if (document.getElementById("filter-id")) {
      state.filters.id = document.getElementById("filter-id").value.trim();
    }
    loadTab();
  };
  ["filter-type", "filter-status", "filter-reconciled"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("change", reload);
    }
  });
  const idInput = document.getElementById("filter-id");
  if (idInput) {
    idInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        reload();
      }
    });
  }
  const apply = document.getElementById("filter-apply");
  if (apply) {
    apply.addEventListener("click", reload);
  }
}

function bindRows(spec, rows) {
  document.querySelectorAll("#view tr.clickable").forEach((tr) => {
    tr.addEventListener("click", async () => {
      const id = tr.dataset.id;
      const detailRow = Array.from(document.querySelectorAll("#view tr.detail-row"))
        .find((row) => row.dataset.detailFor === id);
      if (!detailRow) {
        return;
      }
      if (state.openRow === id) {
        state.openRow = null;
        detailRow.hidden = true;
        tr.classList.remove("expanded");
        tr.querySelector("td").textContent = "▶";
        return;
      }
      document.querySelectorAll("#view tr.clickable.expanded").forEach((open) => {
        open.classList.remove("expanded");
        open.querySelector("td").textContent = "▶";
      });
      document.querySelectorAll("#view tr.detail-row").forEach((row) => {
        row.hidden = true;
      });
      state.openRow = id;
      tr.classList.add("expanded");
      tr.querySelector("td").textContent = "▼";
      detailRow.hidden = false;
      const box = detailRow.querySelector("pre.detail");
      if (spec.localDetail) {
        const row = rows.find((item) => String(item[spec.id]) === id);
        box.textContent = JSON.stringify(row || {}, null, 2);
        return;
      }
      box.textContent = "加载中…";
      const data = await xeroGet(spec.detail + encodeURIComponent(id));
      const item = first(data, spec.array) || data.body || data;
      box.textContent = JSON.stringify(item, null, 2);
    });
  });
  document.querySelectorAll("#view .pay-btn").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const row = rows.find((item) => item.InvoiceID === button.dataset.pay);
      if (!row) {
        return;
      }
      state.pendingInvoice = row;
      document.querySelector('[data-tab="payments"]').click();
    });
  });
}

function fieldRow(pairs) {
  let html = "";
  for (let i = 0; i < pairs.length; i += 3) {
    html += "<tr>";
    for (let j = i; j < i + 3; j++) {
      if (j < pairs.length) {
        const [label, control] = pairs[j];
        html += `<th>${esc(label)}</th><td>${control}</td>`;
      } else {
        html += "<th></th><td></td>";
      }
    }
    html += "</tr>";
  }
  return html;
}

function contactForm() {
  return `<form id="write" class="panel">
    <div class="panel__title">联系人 · PUT 新建 / POST 更新</div>
    <table class="form-grid"><tbody>${fieldRow([
      ["名称", `<input name="name" required>`],
      ["邮箱", `<input name="emailAddress">`],
      ["名", `<input name="firstName">`],
      ["姓", `<input name="lastName">`],
      ["联系人 ID", `<input name="contactId" placeholder="更新时填写，新建留空">`]
    ])}</tbody></table>
    <div class="actions">
      <button class="primary" type="submit" data-mode="create">新建</button>
      <button class="ghost" type="submit" data-mode="update">更新</button>
    </div>
  </form>`;
}

function invoiceForm() {
  return `<form id="write" class="panel">
    <div class="panel__title">发票与账单 · PUT 新建 / POST 更新</div>
    <table class="form-grid"><tbody>${fieldRow([
      ["类型", `<select name="type"><option value="ACCPAY">采购账单</option><option value="ACCREC">销售发票</option></select>`],
      ["联系人", `<select name="contactId" id="contactId"></select>`],
      ["日期", `<input name="date" type="date" required>`],
      ["到期日", `<input name="dueDate" type="date" required>`],
      ["单据号", `<input name="invoiceNumber">`],
      ["状态", `<select name="status"><option value="AUTHORISED">已核准</option><option value="DRAFT">草稿</option></select>`],
      ["发票 ID", `<input name="invoiceId" placeholder="更新时填写，新建留空">`],
      ["说明", `<input name="description" required>`],
      ["数量", `<input name="quantity" type="number" step="0.01" value="1">`],
      ["单价（不含税）", `<input name="unitAmount" type="number" step="0.01" required>`],
      ["科目", `<select name="accountCode" id="accountCode"></select>`],
      ["税码", `<select name="taxType" id="taxType"></select>`]
    ])}</tbody></table>
    <div class="actions">
      <button class="primary" type="submit" data-mode="create">新建</button>
      <button class="ghost" type="submit" data-mode="update">更新</button>
    </div>
  </form>`;
}

function paymentForm() {
  return `<form id="write" class="panel">
    <div class="panel__title">收付款 · POST / PUT 新建</div>
    <table class="form-grid"><tbody>${fieldRow([
      ["发票", `<select name="invoiceId" id="invoiceId"></select>`],
      ["银行账户", `<select name="accountId" id="bankAccountId"></select>`],
      ["日期", `<input name="date" type="date" required>`],
      ["金额", `<input name="amount" type="number" step="0.01" required>`],
      ["参考号", `<input name="reference">`],
      ["已对账", `<label><input name="isReconciled" type="checkbox"> 写入时标已对账</label>`]
    ])}</tbody></table>
    <div class="actions">
      <button class="primary" type="submit" data-mode="post">POST 新建</button>
      <button class="ghost" type="submit" data-mode="put">PUT 新建</button>
    </div>
  </form>`;
}

function bankForm() {
  return `<form id="write" class="panel">
    <div class="panel__title">银行收支 · POST 新建</div>
    <table class="form-grid"><tbody>${fieldRow([
      ["类型", `<select name="type"><option value="SPEND">付款</option><option value="RECEIVE">收款</option></select>`],
      ["联系人", `<select name="contactId" id="contactId"></select>`],
      ["银行账户", `<select name="bankAccountId" id="bankAccountId"></select>`],
      ["日期", `<input name="date" type="date" required>`],
      ["参考号", `<input name="reference">`],
      ["已对账", `<label><input name="isReconciled" type="checkbox"> 写入时标已对账</label>`],
      ["说明", `<input name="description" required>`],
      ["数量", `<input name="quantity" type="number" step="0.01" value="1">`],
      ["单价", `<input name="unitAmount" type="number" step="0.01" required>`],
      ["科目", `<select name="accountCode" id="accountCode"></select>`],
      ["税码", `<select name="taxType" id="taxType"></select>`]
    ])}</tbody></table>
    <div class="actions"><button class="primary" type="submit">新建</button></div>
  </form>`;
}

function transferForm() {
  return `<form id="write" class="panel">
    <div class="panel__title">转账 · PUT 新建</div>
    <table class="form-grid"><tbody>${fieldRow([
      ["转出账户", `<select name="fromBankAccountId" id="fromBank"></select>`],
      ["转入账户", `<select name="toBankAccountId" id="toBank"></select>`],
      ["金额", `<input name="amount" type="number" step="0.01" required>`],
      ["日期", `<input name="date" type="date" required>`]
    ])}</tbody></table>
    <div class="actions"><button class="primary" type="submit">新建</button></div>
  </form>`;
}

function bindContactForm() {
  document.getElementById("write").addEventListener("submit", async (event) => {
    event.preventDefault();
    const mode = event.submitter.dataset.mode;
    const body = formBody(document.getElementById("write"));
    const path = mode === "update" ? "/xero/api/contacts/" + encodeURIComponent(body.contactId || "") : "/xero/api/contacts";
    await xeroSend("POST", path, body);
    loadTab();
  });
}

async function bindInvoiceForm() {
  await ensureLookups();
  fillSelect("contactId", state.contacts.map((item) => [item.ContactID, item.Name]));
  fillSelect("accountCode", state.accounts.filter((item) => item.Type !== "BANK").map((item) => [item.Code, item.Code + " " + item.Name]));
  fillSelect("taxType", state.taxRates.map((item) => [item.TaxType, item.Name]));
  const today = todayText();
  document.querySelector("[name=date]").value = today;
  document.querySelector("[name=dueDate]").value = today;
  document.getElementById("write").addEventListener("submit", async (event) => {
    event.preventDefault();
    const mode = event.submitter.dataset.mode;
    const body = lineBody(formBody(document.getElementById("write")));
    const path = mode === "update" ? "/xero/api/invoices/" + encodeURIComponent(body.invoiceId || "") : "/xero/api/invoices";
    await xeroSend("POST", path, body);
    loadTab();
  });
}

async function bindPaymentForm() {
  await ensureLookups();
  const invoices = await xeroGet("/xero/api/invoices", true, { pageSize: 100, skipFilters: true });
  state.invoices = (invoices.body && invoices.body.Invoices) || [];
  const pending = state.pendingInvoice;
  state.pendingInvoice = null;
  if (pending && !state.invoices.some((item) => item.InvoiceID === pending.InvoiceID)) {
    state.invoices.unshift(pending);
  }
  fillSelect("invoiceId", state.invoices.map((item) => [
    item.InvoiceID,
    (item.InvoiceNumber || item.InvoiceID) + " " + labelType(item.Type) + " 尚欠 " + item.AmountDue
  ]));
  if (pending) {
    const select = document.getElementById("invoiceId");
    if (select) {
      select.value = pending.InvoiceID;
    }
  }
  fillSelect("bankAccountId", state.accounts.filter((item) => item.Type === "BANK").map((item) => [item.AccountID, item.Name]));
  document.querySelector("[name=date]").value = todayText();
  document.getElementById("write").addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = formBody(document.getElementById("write"));
    body.isReconciled = document.querySelector("[name=isReconciled]").checked;
    body.amount = Number(body.amount);
    const method = event.submitter.dataset.mode === "put" ? "PUT" : "POST";
    await xeroSend(method, "/xero/api/payments", body);
    loadTab();
  });
}

async function bindBankForm() {
  await ensureLookups();
  fillSelect("contactId", state.contacts.map((item) => [item.ContactID, item.Name]));
  fillSelect("bankAccountId", state.accounts.filter((item) => item.Type === "BANK").map((item) => [item.AccountID, item.Name]));
  fillSelect("accountCode", state.accounts.filter((item) => item.Type !== "BANK").map((item) => [item.Code, item.Code + " " + item.Name]));
  fillSelect("taxType", state.taxRates.map((item) => [item.TaxType, item.Name]));
  document.querySelector("[name=date]").value = todayText();
  document.getElementById("write").addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = lineBody(formBody(document.getElementById("write")));
    body.isReconciled = document.querySelector("[name=isReconciled]").checked;
    await xeroSend("POST", "/xero/api/bank-transactions", body);
    loadTab();
  });
}

async function bindTransferForm() {
  await ensureLookups();
  const banks = state.accounts.filter((item) => item.Type === "BANK").map((item) => [item.AccountID, item.Name]);
  fillSelect("fromBank", banks);
  fillSelect("toBank", banks);
  document.querySelector("[name=date]").value = todayText();
  document.getElementById("write").addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = formBody(document.getElementById("write"));
    body.amount = Number(body.amount);
    await xeroSend("POST", "/xero/api/bank-transfers", body);
    loadTab();
  });
}

async function ensureLookups() {
  if (!state.accounts.length) {
    const accounts = await xeroGet("/xero/api/accounts");
    state.accounts = (accounts.body && accounts.body.Accounts) || [];
  }
  if (!state.taxRates.length) {
    const rates = await xeroGet("/xero/api/tax-rates");
    state.taxRates = (rates.body && rates.body.TaxRates) || [];
  }
  if (!state.contacts.length) {
    const contacts = await xeroGet("/xero/api/contacts", true, { pageSize: 100, skipFilters: true });
    state.contacts = (contacts.body && contacts.body.Contacts) || [];
  }
}

function lineBody(body) {
  body.lines = [{
    description: body.description,
    quantity: Number(body.quantity),
    unitAmount: Number(body.unitAmount),
    accountCode: body.accountCode,
    taxType: body.taxType
  }];
  return body;
}

function formBody(form) {
  const body = { tenantId: state.tenantId };
  new FormData(form).forEach((value, key) => {
    if (key !== "isReconciled") {
      body[key] = value;
    }
  });
  return body;
}

function fillSelect(id, pairs) {
  const select = document.getElementById(id);
  if (!select) {
    return;
  }
  select.innerHTML = pairs.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join("");
}

async function xeroGet(path, paged, options) {
  options = options || {};
  const joiner = path.includes("?") ? "&" : "?";
  const isDetail = /\/(contacts|invoices|payments|bank-transactions|bank-transfers)\/[^?]+/.test(path);
  const isLookup = path.includes("/organisation") || path.includes("/accounts") || path.includes("/tax-rates");
  let url = path + joiner + "tenantId=" + encodeURIComponent(state.tenantId);
  if (paged && !isDetail && !isLookup) {
    const size = options.pageSize || PAGE_SIZE;
    const page = options.pageSize && options.skipFilters ? 1 : state.page;
    url += `&page=${page}&pageSize=${size}`;
    if (!options.skipFilters) {
      if (state.filters.type) {
        url += "&type=" + encodeURIComponent(state.filters.type);
      }
      if (state.filters.status) {
        url += "&status=" + encodeURIComponent(state.filters.status);
      }
      if (state.filters.reconciled) {
        url += "&reconciled=" + encodeURIComponent(state.filters.reconciled);
      }
    }
  }
  return api(url);
}

/**
 * 提交写入后弹出成功或失败，并展示接口响应。
 */
async function xeroSend(method, path, body) {
  let data = {};
  let ok = false;
  try {
    const response = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    data = await response.json().catch(() => ({}));
    ok = response.ok;
  } catch (error) {
    data = { message: "网络错误，没有拿到接口响应" };
  }
  showResult(ok, data);
  if (!ok) {
    showBanner(data.message || "写入失败");
  } else {
    banner.hidden = true;
  }
  return data;
}

function showResult(ok, data) {
  const dialog = document.getElementById("result-dialog");
  dialog.classList.toggle("ok", ok);
  dialog.classList.toggle("bad", !ok);
  document.getElementById("result-kicker").textContent = ok ? "SUCCESS" : "FAILED";
  document.getElementById("result-title").textContent = ok ? "写入成功" : "写入失败";
  document.getElementById("result-body").textContent = JSON.stringify(data, null, 2);
  if (typeof dialog.showModal === "function") {
    if (dialog.open) {
      dialog.close();
    }
    dialog.showModal();
  }
}

async function api(url) {
  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    showBanner(data.message || "请求失败");
  }
  return data;
}

function first(data, key) {
  const list = data.body && data.body[key];
  return list && list.length ? list[0] : null;
}

function displayCell(row, col) {
  const value = row[col.key];
  if (col.kind === "type") {
    return labelType(value);
  }
  if (col.kind === "status") {
    return labelStatus(value);
  }
  if (col.kind === "accountStatus") {
    return value === "ACTIVE" ? "启用" : value === "ARCHIVED" ? "已归档" : (value || "");
  }
  if (col.kind === "reconciled") {
    return value === true ? "已对账" : value === false ? "未对账" : "";
  }
  if (col.kind === "date") {
    return formatDate(value);
  }
  if (value && typeof value === "object") {
    return value.Name || value.InvoiceNumber || "";
  }
  return value == null ? "" : String(value);
}

function labelType(value) {
  return TYPE_LABEL[value] || value || "";
}

function labelStatus(value) {
  return STATUS_LABEL[value] || value || "";
}

function formatDate(value) {
  if (value == null || value === "") {
    return "";
  }
  if (typeof value === "string") {
    const microsoft = value.match(/\/Date\((-?\d+)(?:[+-]\d+)?\)\//);
    if (microsoft) {
      return new Date(Number(microsoft[1])).toISOString().slice(0, 10);
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
      return value.slice(0, 10);
    }
  }
  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) {
    return date.toISOString().slice(0, 10);
  }
  return String(value);
}

function todayText() {
  return new Date().toISOString().slice(0, 10);
}

function showBanner(message) {
  banner.hidden = false;
  banner.textContent = message;
}

function esc(value) {
  return String(value == null ? "" : value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
