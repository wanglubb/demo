const PAGE_SIZE = 10;

const TAB_LABEL = {
  organisation: "组织",
  contacts: "联系人",
  accounts: "科目",
  invoices: "发票与账单",
  payments: "收付款",
  bankTransactions: "银行收支",
  bankTransfers: "转账",
  employees: "员工",
  payrollSettings: "工资设置",
  timesheets: "工时",
  payRuns: "工资单",
  payslips: "工资条"
};

const state = {
  tab: "",
  page: 1,
  tenantId: sessionStorage.getItem("xero-tenant") || "",
  filters: { type: "", status: "", reconciled: "", id: "" },
  accounts: [],
  taxRates: [],
  contacts: [],
  invoices: [],
  openRow: null,
  pendingInvoice: null,
  authorized: false
};

/** 已打开页签的顺序。关掉后再从侧栏打开，会排到末尾。 */
const openOrder = [];
/** 每个页签一份 DOM，切走时只隐藏，不拆掉。 */
const tabPanes = new Map();
/** 每个页签自己的分页、筛选和展开行。切回去沿用，不重新请求。 */
const sessions = new Map();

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

document.querySelectorAll(".side button[data-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    openTab(button.dataset.tab);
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
  state.payrollLookups = null;
  sessions.forEach((session) => {
    session.loaded = false;
    session.loading = false;
    session.page = 1;
    session.openRow = null;
    session.filters.type = "";
    session.filters.status = "";
    session.filters.reconciled = "";
    session.filters.id = "";
  });
  tabPanes.forEach((rec) => {
    rec.gen += 1;
    rec.body.innerHTML = "";
  });
  syncActiveSession();
  if (state.tab) {
    loadPane(state.tab);
  }
});

const pageParams = new URLSearchParams(location.search);
const gate = document.getElementById("app-gate");
const workspace = document.getElementById("workspace");
const appList = document.getElementById("app-list");
const myobHold = document.getElementById("myob-hold");
const gateBanner = document.getElementById("gate-banner");
const backApp = document.getElementById("back-app");
const tenantPick = document.getElementById("tenant-pick");

const choiceDialog = document.getElementById("app-choice");
let xeroAuthorizeUrl = "/xero/authorize";
let choiceApp = "";

/**
 * 预先拿好 https 授权地址。只有用户选择新建授权时才打开它。
 */
async function armXeroLink() {
  const response = await fetch("/xero/api/authorize-url");
  if (!response.ok) {
    return;
  }
  const data = await response.json().catch(() => ({}));
  if (typeof data.url === "string" && data.url.startsWith("https://login.xero.com/")) {
    xeroAuthorizeUrl = data.url;
  }
}

armXeroLink();

/**
 * 点应用图标后先选择新建授权或直接进入。
 */
function openChoice(app) {
  choiceApp = app;
  const xero = app === "xero";
  document.getElementById("choice-title").textContent = xero ? "进入 Xero" : "进入 MYOB";
  document.getElementById("choice-copy").textContent = xero
    ? "已经授权过的组织可以直接进入。要更换或补充授权时再新建。"
    : "这个应用还没有自己的标签页。两条都会停在尚未接入。";
  if (!choiceDialog.open) {
    choiceDialog.showModal();
  }
}

document.getElementById("open-xero").addEventListener("click", () => openChoice("xero"));
document.getElementById("open-myob").addEventListener("click", () => openChoice("myob"));

document.getElementById("choice-new").addEventListener("click", async () => {
  if (choiceApp !== "xero") {
    choiceDialog.close();
    appList.hidden = true;
    myobHold.hidden = false;
    return;
  }
  await armXeroLink();
  window.location.assign(xeroAuthorizeUrl);
});

document.getElementById("choice-enter").addEventListener("click", () => {
  if (choiceApp === "xero") {
    window.location.href = "/xero.html?app=xero";
    return;
  }
  choiceDialog.close();
  appList.hidden = true;
  myobHold.hidden = false;
});

choiceDialog.addEventListener("click", (event) => {
  if (event.target === choiceDialog) {
    choiceDialog.close();
  }
});

document.getElementById("myob-back").addEventListener("click", () => {
  myobHold.hidden = true;
  appList.hidden = false;
});

backApp.addEventListener("click", () => {
  window.location.href = "/xero.html";
});

/**
 * 无应用参数时只留图标。授权失败也停在这里，不打开 Xero 单据。
 */
function showAppGate() {
  gate.hidden = false;
  workspace.hidden = true;
  backApp.hidden = true;
  tenantPick.hidden = true;
  if (pageParams.get("authError") === "1") {
    gateBanner.hidden = false;
    gateBanner.textContent = "授权没有完成。请再次点击 Xero，选择新建授权。";
  }
}

/**
 * 只有地址明确进入 Xero 时才打开工作台。点图标本身会先去授权。
 */
function enterXero() {
  gate.hidden = true;
  workspace.hidden = false;
  backApp.hidden = false;
  boot();
}

if (pageParams.get("app") === "xero") {
  enterXero();
} else {
  showAppGate();
}

/**
 * 进入 Xero 工作台后再看授权和租户。点图标之前不查这些。
 */
async function boot() {
  const status = await api("/xero/api/auth-status");
  state.authorized = !!status.authorized;
  if (!state.authorized) {
    tenantPick.hidden = true;
    openTab("organisation");
    return;
  }
  const data = await api("/xero/api/tenants");
  const tenants = data.tenants || [];
  tenantSelect.innerHTML = tenants.map((item) =>
    `<option value="${esc(item.tenantId)}">${esc(item.tenantName || item.tenantId)}</option>`).join("");
  if (!tenants.length) {
    state.tenantId = "";
    tenantPick.hidden = true;
    openTab("organisation");
    return;
  }
  if (!tenants.some((item) => item.tenantId === state.tenantId)) {
    state.tenantId = tenants[0].tenantId;
  }
  tenantSelect.value = state.tenantId;
  sessionStorage.setItem("xero-tenant", state.tenantId);
  syncTenantIdLabel();
  tenantPick.hidden = false;
  openTab("organisation");
}

/**
 * 取出页签自己的分页和筛选。没有就建一份空的。
 */
function sessionOf(id) {
  let session = sessions.get(id);
  if (!session) {
    session = {
      page: 1,
      filters: { type: "", status: "", reconciled: "", id: "" },
      openRow: null,
      loaded: false,
      loading: false
    };
    sessions.set(id, session);
  }
  return session;
}

/**
 * 把当前页签的分页、筛选同步到 state，供仍读 state 的写入逻辑使用。
 */
function syncActiveSession() {
  const session = sessions.get(state.tab);
  if (!session) {
    return;
  }
  state.page = session.page;
  state.filters = session.filters;
  state.openRow = session.openRow;
}

/**
 * 侧栏或顶栏点开一页。已经打开过的只显示，不重新请求。
 */
function openTab(id, options) {
  options = options || {};
  if (!tabPanes.has(id)) {
    mountPane(id);
  }
  activateTab(id);
  const session = sessionOf(id);
  if (options.reload || (!session.loaded && !session.loading)) {
    loadPane(id);
    return;
  }
  if (id === "organisation") {
    redrawFlow(id);
  }
}

/**
 * 建一个独立页签。刷新放在顶栏，不占页面正文。
 */
function mountPane(id) {
  const pane = document.createElement("section");
  pane.className = "tab-pane";
  pane.dataset.pane = id;
  pane.hidden = true;
  pane.innerHTML = `<div class="pane-body"></div>`;
  view.appendChild(pane);
  tabPanes.set(id, { el: pane, body: pane.querySelector(".pane-body"), gen: 0 });
  openOrder.push(id);
}

/**
 * 只切换可见页签和高亮，不发请求。
 */
function activateTab(id) {
  state.tab = id;
  syncActiveSession();
  document.querySelectorAll(".side button[data-tab]").forEach((item) => {
    item.classList.toggle("active", item.dataset.tab === id);
  });
  if (typeof syncSideGroup === "function") {
    syncSideGroup(id);
  }
  tabPanes.forEach((rec, key) => {
    rec.el.hidden = key !== id;
  });
  document.getElementById("view").hidden = false;
  document.getElementById("tab-empty").hidden = true;
  renderTabbar();
}

/**
 * 关掉一页。旁边还有页签时直接显示，不再请求。
 */
function closeTab(id) {
  const rec = tabPanes.get(id);
  if (!rec) {
    return;
  }
  if (id === "organisation" && flowWatcher) {
    flowWatcher.disconnect();
    flowWatcher = null;
  }
  rec.gen += 1;
  rec.el.remove();
  tabPanes.delete(id);
  sessions.delete(id);
  const index = openOrder.indexOf(id);
  if (index >= 0) {
    openOrder.splice(index, 1);
  }
  if (state.tab !== id) {
    renderTabbar();
    return;
  }
  const next = openOrder[index] || openOrder[index - 1] || "";
  if (!next) {
    state.tab = "";
    document.querySelectorAll(".side button[data-tab]").forEach((item) => item.classList.remove("active"));
    document.getElementById("view").hidden = true;
    document.getElementById("tab-empty").hidden = false;
    renderTabbar();
    return;
  }
  openTab(next);
}

/**
 * 页内刷新：丢掉这一页的缓存，按当前筛选重新请求。
 */
function refreshTab(id) {
  const session = sessionOf(id);
  session.loaded = false;
  if (id === "contacts") {
    state.contacts = [];
  }
  if (id === "accounts") {
    state.accounts = [];
  }
  state.payrollLookups = null;
  if (state.tab !== id) {
    activateTab(id);
  }
  markRefresh(true);
  loadPane(id).finally(() => markRefresh(false));
}

/**
 * 顶栏刷新图标转圈，表示这一页正在重新请求。
 */
function markRefresh(spinning) {
  const button = document.querySelector("#tabbar .tab-refresh");
  if (!button) {
    return;
  }
  button.disabled = spinning;
  button.classList.toggle("is-spinning", spinning);
}

/**
 * 画出顶栏页签。点名称切换，点叉关闭。
 */
function renderTabbar() {
  const bar = document.getElementById("tabbar");
  const tabs = openOrder.map((id) => {
    const active = id === state.tab;
    const label = TAB_LABEL[id] || id;
    const refresh = active
      ? `<button type="button" class="tab-refresh" data-refresh="${id}" aria-label="刷新${esc(label)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.2-5.5"></path><path d="M20 4.5V8h-3.5"></path></svg></button>`
      : "";
    return `<div class="doc-tab${active ? " is-active" : ""}" role="tab" aria-selected="${active}">
      <button type="button" class="doc-tab__label" data-open="${id}">${esc(label)}</button>
      ${refresh}
      <button type="button" class="doc-tab__close" data-close="${id}" aria-label="关闭${esc(label)}">×</button>
    </div>`;
  }).join("");
  bar.innerHTML = tabs;
  bar.querySelectorAll("[data-open]").forEach((button) => {
    button.addEventListener("click", () => openTab(button.dataset.open));
  });
  bar.querySelectorAll("[data-close]").forEach((button) => {
    button.addEventListener("click", () => closeTab(button.dataset.close));
  });
  const refreshButton = bar.querySelector("[data-refresh]");
  if (refreshButton) {
    refreshButton.addEventListener("click", () => refreshTab(refreshButton.dataset.refresh));
  }
}

function redrawFlow(id) {
  const rec = tabPanes.get(id);
  if (!rec) {
    return;
  }
  const board = rec.body.querySelector(".flow-board");
  if (board) {
    drawFlow(board);
  }
}

function syncTenantIdLabel() {
  const id = tenantSelect.value || state.tenantId || "";
  tenantIdLabel.textContent = id ? `ID ${id}` : "";
}

/**
 * 只请求并渲染指定页签。进行中的旧请求用 gen 作废，避免写进别的页。
 */
async function loadPane(tab) {
  const rec = tabPanes.get(tab);
  if (!rec) {
    return;
  }
  const session = sessionOf(tab);
  rec.gen += 1;
  const gen = rec.gen;
  session.loading = true;
  session.loaded = false;
  try {
    if (!state.authorized || !state.tenantId) {
      if (rec.gen !== gen) {
        return;
      }
      rec.body.innerHTML = `<p class="tab-empty">${state.authorized ? "还没有组织，无法查看。" : "未授权，无法查看。"}</p>`;
      session.loaded = true;
      return;
    }
    if (tab === "organisation") {
      const data = await xeroGet("/xero/api/organisation");
      if (rec.gen !== gen) {
        return;
      }
      const org = first(data, "Organisations");
      const info = org ? orgTable(org) : `<pre class="detail">${esc(JSON.stringify(data, null, 2))}</pre>`;
      rec.body.innerHTML = `<div class="org-page"><div class="org-block">${info}</div>${flowHtml()}</div>`;
      bindFlow(rec.body);
      session.loaded = true;
      return;
    }
    const spec = tabSpec(tab);
    if (spec.payroll) {
      await loadPayrollPane(tab, rec, session, gen);
      if (rec.gen === gen) {
        session.loaded = true;
      }
      return;
    }
    const idFilter = (session.filters.id || "").trim();
    let rows;
    if (idFilter && spec.detail) {
      const data = await xeroGet(spec.detail + encodeURIComponent(idFilter));
      if (rec.gen !== gen) {
        return;
      }
      const item = first(data, spec.array);
      rows = item ? [item] : [];
    } else {
      const data = await xeroGet(spec.list, spec.paged !== false, {
        page: session.page,
        filters: session.filters
      });
      if (rec.gen !== gen) {
        return;
      }
      rows = (data.body && data.body[spec.array]) || [];
    }
    const pager = spec.paged === false ? "" : pagerHtml(session.page);
    rec.body.innerHTML = spec.form() + filterHtml(spec, tab, session.filters) + tableHtml(spec, rows, session, tab) + pager;
    if (spec.paged !== false) {
      bindPager(rec.body, tab, idFilter ? Math.min(rows.length, PAGE_SIZE) : rows.length);
    }
    bindFilters(rec.body, tab);
    bindRows(rec.body, tab, spec, rows);
    if (spec.after) {
      await spec.after(rec.body, tab);
    }
    if (rec.gen !== gen) {
      return;
    }
    session.loaded = true;
  } finally {
    if (tabPanes.get(tab) === rec && rec.gen === gen) {
      session.loading = false;
    }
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
      after: bindContactForm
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
      after: bindInvoiceForm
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
      after: bindPaymentForm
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
      after: bindBankForm
    };
  }
  if (tab === "employees" || tab === "payrollSettings" || tab === "timesheets" || tab === "payRuns" || tab === "payslips") {
    return payrollTabSpec(tab);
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
    after: bindTransferForm
  };
}

function orgTable(org) {
  const fields = [
    ["名称", org.Name],
    ["法定名称", org.LegalName],
    ["状态", org.OrganisationStatus],
    ["订阅类型", org.Class],
    ["本位币", org.BaseCurrency],
    ["国家", org.CountryCode],
    ["短码", org.ShortCode],
    ["组织 ID", org.OrganisationID]
  ];
  return `<table class="kv"><tbody>${fields.map(([label, value]) =>
    `<tr><th>${esc(label)}</th><td>${esc(value || "")}</td></tr>`).join("")}</tbody></table>`;
}

let flowWatcher = null;

function flowNode(id, open, name, go, icon) {
  const body = `<span class="mark" aria-hidden="true">${icon}</span><span class="copy"><span class="name">${esc(name)}</span><span class="go">${esc(go)}</span></span>`;
  if (!open) {
    return `<div class="flow-node dead" data-id="${id}">${body}</div>`;
  }
  return `<button type="button" class="flow-node live" data-id="${id}" data-open="${open}">${body}</button>`;
}

function flowHtml() {
  const person = `<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3"></circle><path d="M6 19c1.2-3 3.2-4.5 6-4.5S16.8 16 18 19"></path></svg>`;
  const invoice = `<svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v14H7z"></path><path d="M14 3v5h5M9 12h6M9 16h6"></path></svg>`;
  const bill = `<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21z"></path><path d="M9 8h6M9 12h6"></path></svg>`;
  const receive = `<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="6"></circle><path d="M12 3v6M9 6l3 3 3-3"></path></svg>`;
  const pay = `<svg viewBox="0 0 24 24"><circle cx="12" cy="11" r="6"></circle><path d="M12 21v-6M9 18l3-3 3 3"></path></svg>`;
  const note = `<svg viewBox="0 0 24 24"><path d="M5 4h14v16H5z"></path><path d="M8 8h8M8 12h8M8 16h5"></path></svg>`;
  const slip = `<svg viewBox="0 0 24 24"><path d="M5 7h11l3 3v9H5z"></path><path d="M16 7v3h3M8 14h5"></path></svg>`;
  const bank = `<svg viewBox="0 0 24 24"><path d="M4 10h16M6 10v8M10 10v8M14 10v8M18 10v8M3 18h18M12 4l9 6H3z"></path></svg>`;
  const done = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"></circle><path d="M8 12.5l2.5 2.5L16 9"></path></svg>`;
  const wait = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"></circle><path d="M12 8v5"></path></svg>`;
  const stmt = `<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h10" stroke-dasharray="2.5 2"></path></svg>`;
  return `<div class="flow-board" aria-label="对账单据流转">
    <div class="flow-key"><span><i class="live"></i>可打开标签</span><span><i class="dead"></i>不能点</span></div>
    <svg aria-hidden="true"></svg>
    ${flowNode("contact", "contacts", "联系人", "打开联系人", person)}
    ${flowNode("invoice", "invoices", "销售发票", "打开发票与账单", invoice)}
    ${flowNode("bill", "invoices", "采购账单", "打开发票与账单", bill)}
    ${flowNode("receive", "payments", "收款", "打开收付款", receive)}
    ${flowNode("pay", "payments", "付款", "打开收付款", pay)}
    ${flowNode("alloc", "", "贷项与预收预付", "不能点", note)}
    ${flowNode("spend", "bankTransactions", "不挂发票的收支", "打开银行收支", slip)}
    ${flowNode("bank", "bankTransactions", "银行科目上的交易", "打开银行收支", bank)}
    ${flowNode("rec", "", "已对账", "不能点", done)}
    ${flowNode("unrec", "", "未对账", "不能点", wait)}
    ${flowNode("stmt", "", "对账单行", "不能点", stmt)}
  </div>`;
}

/**
 * 画流转箭头，坐标相对箭头层本身，避免主区域横向滚动后错位。
 */
function bindFlow(root) {
  const board = root.querySelector(".flow-board");
  if (!board) {
    return;
  }
  if (flowWatcher) {
    flowWatcher.disconnect();
  }
  const draw = () => drawFlow(board);
  flowWatcher = new ResizeObserver(draw);
  flowWatcher.observe(board);
  draw();
  board.querySelectorAll("button[data-open]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.querySelector(`.side button[data-tab="${button.dataset.open}"]`);
      if (target) {
        target.click();
      }
    });
  });
}

function drawFlow(board) {
  const svg = board.querySelector("svg");
  const ns = "http://www.w3.org/2000/svg";
  svg.replaceChildren();
  const width = board.clientWidth;
  const height = board.clientHeight;
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  const defs = document.createElementNS(ns, "defs");
  [["flow-head", ""], ["flow-head-dim", " dim"]].forEach(([id, tone]) => {
    const marker = document.createElementNS(ns, "marker");
    marker.setAttribute("id", id);
    marker.setAttribute("viewBox", "0 0 10 10");
    marker.setAttribute("refX", "8");
    marker.setAttribute("refY", "5");
    marker.setAttribute("markerWidth", "8");
    marker.setAttribute("markerHeight", "8");
    marker.setAttribute("orient", "auto");
    const head = document.createElementNS(ns, "path");
    head.setAttribute("d", "M 0 1 L 9 5 L 0 9 Z");
    head.setAttribute("class", "arrow-head" + tone);
    marker.appendChild(head);
    defs.appendChild(marker);
  });
  svg.appendChild(defs);
  const box = (id) => {
    const el = board.querySelector(`[data-id="${id}"]`);
    const er = el.getBoundingClientRect();
    const br = board.getBoundingClientRect();
    return {
      x: er.left - br.left,
      y: er.top - br.top,
      r: er.right - br.left,
      b: er.bottom - br.top,
      cx: er.left - br.left + er.width / 2,
      cy: er.top - br.top + er.height / 2
    };
  };
  const contact = box("contact");
  const invoice = box("invoice");
  const bill = box("bill");
  const receive = box("receive");
  const pay = box("pay");
  const alloc = box("alloc");
  const spend = box("spend");
  const bank = box("bank");
  const rec = box("rec");
  const unrec = box("unrec");
  const stmt = box("stmt");
  const trunk = width - 16;
  const splitY = (contact.b + invoice.y) / 2;
  const joinY = (receive.b + alloc.y) / 2;
  const forkY = (bank.b + rec.y) / 2;
  const stmtY = (unrec.b + stmt.y) / 2;
  addFlow(svg, [[contact.cx, contact.b], [contact.cx, splitY], [invoice.cx, splitY], [invoice.cx, invoice.y]]);
  addFlow(svg, [[contact.cx, contact.b], [contact.cx, splitY], [bill.cx, splitY], [bill.cx, bill.y]]);
  addFlow(svg, [[invoice.cx, invoice.b], [receive.cx, receive.y]]);
  addFlow(svg, [[bill.cx, bill.b], [pay.cx, pay.y]]);
  addFlow(svg, [[receive.cx, receive.b], [receive.cx, joinY], [trunk, joinY], [trunk, bank.cy], [bank.r, bank.cy]]);
  addFlow(svg, [[pay.r, pay.cy], [trunk, pay.cy], [trunk, bank.cy], [bank.r, bank.cy]]);
  addFlow(svg, [[spend.r, spend.cy], [bank.x, bank.cy]]);
  addFlow(svg, [[bank.cx, bank.b], [bank.cx, forkY], [rec.cx, forkY], [rec.cx, rec.y]]);
  addFlow(svg, [[bank.cx, bank.b], [unrec.cx, unrec.y]]);
  addFlow(svg, [[stmt.cx, stmt.y], [stmt.cx, stmtY], [unrec.cx, stmtY], [unrec.cx, unrec.b]], true);
}

function addFlow(svg, points, dotted) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", roundedFlow(points));
  path.setAttribute("class", dotted ? "flow-line dotted" : "flow-line");
  path.setAttribute("marker-end", dotted ? "url(#flow-head-dim)" : "url(#flow-head)");
  svg.appendChild(path);
}

function roundedFlow(points) {
  const pts = simplifyFlow(points);
  if (pts.length < 2) {
    return "";
  }
  if (pts.length === 2) {
    return `M ${pts[0][0]} ${pts[0][1]} L ${pts[1][0]} ${pts[1][1]}`;
  }
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const inLen = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]) || 1;
    const outLen = Math.hypot(next[0] - curr[0], next[1] - curr[1]) || 1;
    const rad = Math.min(10, inLen / 2, outLen / 2);
    const ax = curr[0] - ((curr[0] - prev[0]) / inLen) * rad;
    const ay = curr[1] - ((curr[1] - prev[1]) / inLen) * rad;
    const bx = curr[0] + ((next[0] - curr[0]) / outLen) * rad;
    const by = curr[1] + ((next[1] - curr[1]) / outLen) * rad;
    d += ` L ${ax} ${ay} Q ${curr[0]} ${curr[1]} ${bx} ${by}`;
  }
  const end = pts[pts.length - 1];
  d += ` L ${end[0]} ${end[1]}`;
  return d;
}

function simplifyFlow(points) {
  const kept = [];
  points.forEach((point) => {
    const prev = kept[kept.length - 1];
    if (!prev || Math.hypot(point[0] - prev[0], point[1] - prev[1]) > 0.8) {
      kept.push(point);
    }
  });
  const clean = [];
  for (let i = 0; i < kept.length; i += 1) {
    if (i === 0 || i === kept.length - 1) {
      clean.push(kept[i]);
      continue;
    }
    const a = clean[clean.length - 1];
    const b = kept[i];
    const c = kept[i + 1];
    const colinear = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 1.5;
    if (!colinear) {
      clean.push(b);
    }
  }
  return clean;
}

function filterHtml(spec, tab, filters) {
  if (!spec.filters.length) {
    return "";
  }
  let html = `<div class="filters">`;
  if (spec.filters.includes("type")) {
    const options = tab === "invoices"
      ? [["", "全部类型"], ["ACCREC", "销售发票"], ["ACCPAY", "采购账单"]]
      : [["", "全部类型"], ["SPEND", "付款"], ["RECEIVE", "收款"]];
    html += `<label>类型<select id="filter-type">${options.map(([v, t]) =>
      `<option value="${esc(v)}"${filters.type === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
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
      `<option value="${esc(v)}"${filters.status === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  }
  if (spec.filters.includes("reconciled")) {
    const options = [["", "全部对账"], ["true", "已对账"], ["false", "未对账"]];
    html += `<label>对账<select id="filter-reconciled">${options.map(([v, t]) =>
      `<option value="${esc(v)}"${filters.reconciled === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  }
  if (spec.filters.includes("id")) {
    html += `<label>ID<input id="filter-id" class="filter-id" type="text" placeholder="粘贴单据 ID" value="${esc(filters.id || "")}" autocomplete="off" spellcheck="false"></label>`;
    html += `<button type="button" class="ghost" id="filter-apply">筛选</button>`;
  }
  return html + `</div>`;
}

function payCell(row, tab) {
  if (tab !== "invoices") {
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

function tableHtml(spec, rows, session, tab) {
  const extra = tab === "invoices" ? "<th></th>" : "";
  const head = `<th></th>` + spec.columns.map((col) => `<th>${esc(col.label)}</th>`).join("") + extra;
  const span = spec.columns.length + (tab === "invoices" ? 2 : 1);
  const body = rows.map((row) => {
    const open = session.openRow === String(row[spec.id]);
    const cells = spec.columns.map((col) => `<td>${esc(displayCell(row, col))}</td>`).join("");
    return `<tr class="clickable${open ? " expanded" : ""}" data-id="${esc(row[spec.id])}">
      <td>${open ? "▼" : "▶"}</td>${cells}${payCell(row, tab)}</tr>
      <tr class="detail-row" data-detail-for="${esc(row[spec.id])}" ${open ? "" : "hidden"}>
        <td colspan="${span}"><pre class="detail">加载中…</pre></td>
      </tr>`;
  }).join("");
  return `<table class="list-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function pagerHtml(page) {
  return `<div class="pager"><button type="button" class="ghost" id="prev">上一页</button><span>第 ${page} 页 · 每页 ${PAGE_SIZE} 条</span><button type="button" class="ghost" id="next">下一页</button></div>`;
}

/**
 * 翻页只重载这一页签，并把页码记在它自己的会话里。
 */
function bindPager(root, tab, count) {
  const session = sessionOf(tab);
  root.querySelector("#prev").disabled = session.page <= 1;
  root.querySelector("#next").disabled = count < PAGE_SIZE;
  root.querySelector("#prev").onclick = () => {
    session.page -= 1;
    session.openRow = null;
    syncActiveSession();
    loadPane(tab);
  };
  root.querySelector("#next").onclick = () => {
    session.page += 1;
    session.openRow = null;
    syncActiveSession();
    loadPane(tab);
  };
}

/**
 * 筛选条件留在页签会话里。改筛选才重新请求这一页。
 */
function bindFilters(root, tab) {
  const session = sessionOf(tab);
  const reload = () => {
    session.page = 1;
    session.openRow = null;
    const type = root.querySelector("#filter-type");
    const status = root.querySelector("#filter-status");
    const reconciled = root.querySelector("#filter-reconciled");
    const idInput = root.querySelector("#filter-id");
    if (type) {
      session.filters.type = type.value;
    }
    if (status) {
      session.filters.status = status.value;
    }
    if (reconciled) {
      session.filters.reconciled = reconciled.value;
    }
    if (idInput) {
      session.filters.id = idInput.value.trim();
    }
    syncActiveSession();
    loadPane(tab);
  };
  ["filter-type", "filter-status", "filter-reconciled"].forEach((id) => {
    const el = root.querySelector("#" + id);
    if (el) {
      el.addEventListener("change", reload);
    }
  });
  const idInput = root.querySelector("#filter-id");
  if (idInput) {
    idInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        reload();
      }
    });
  }
  const apply = root.querySelector("#filter-apply");
  if (apply) {
    apply.addEventListener("click", reload);
  }
}

function bindRows(root, tab, spec, rows) {
  const session = sessionOf(tab);
  root.querySelectorAll("tr.clickable").forEach((tr) => {
    tr.addEventListener("click", async () => {
      const id = tr.dataset.id;
      const detailRow = Array.from(root.querySelectorAll("tr.detail-row"))
        .find((row) => row.dataset.detailFor === id);
      if (!detailRow) {
        return;
      }
      if (session.openRow === id) {
        session.openRow = null;
        if (state.tab === tab) {
          state.openRow = null;
        }
        detailRow.hidden = true;
        tr.classList.remove("expanded");
        tr.querySelector("td").textContent = "▶";
        return;
      }
      root.querySelectorAll("tr.clickable.expanded").forEach((open) => {
        open.classList.remove("expanded");
        open.querySelector("td").textContent = "▶";
      });
      root.querySelectorAll("tr.detail-row").forEach((row) => {
        row.hidden = true;
      });
      session.openRow = id;
      if (state.tab === tab) {
        state.openRow = id;
      }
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
      if (!detailRow.isConnected) {
        return;
      }
      const item = first(data, spec.array) || data.body || data;
      box.textContent = JSON.stringify(item, null, 2);
    });
  });
  root.querySelectorAll(".pay-btn").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const row = rows.find((item) => item.InvoiceID === button.dataset.pay);
      if (!row) {
        return;
      }
      state.pendingInvoice = row;
      openTab("payments", { reload: true });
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
  return `<form id="write" class="panel edit-fold">
    <details>
    <summary class="panel__title">联系人 · PUT 新建 / POST 更新</summary>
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
    </details>
  </form>`;
}

function invoiceForm() {
  return `<form id="write" class="panel edit-fold">
    <details>
    <summary class="panel__title">发票与账单 · PUT 新建 / POST 更新</summary>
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
    </details>
  </form>`;
}

function paymentForm() {
  return `<form id="write" class="panel edit-fold">
    <details>
    <summary class="panel__title">收付款 · POST / PUT 新建</summary>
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
    </details>
  </form>`;
}

function bankForm() {
  return `<form id="write" class="panel edit-fold">
    <details>
    <summary class="panel__title">银行收支 · POST 新建</summary>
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
    </details>
  </form>`;
}

function transferForm() {
  return `<form id="write" class="panel edit-fold">
    <details>
    <summary class="panel__title">转账 · PUT 新建</summary>
    <table class="form-grid"><tbody>${fieldRow([
      ["转出账户", `<select name="fromBankAccountId" id="fromBank"></select>`],
      ["转入账户", `<select name="toBankAccountId" id="toBank"></select>`],
      ["金额", `<input name="amount" type="number" step="0.01" required>`],
      ["日期", `<input name="date" type="date" required>`]
    ])}</tbody></table>
    <div class="actions"><button class="primary" type="submit">新建</button></div>
    </details>
  </form>`;
}

/**
 * 下拉和提交都限定在当前页签里，避免多个已打开页面抢同一个 id。
 */
function bindContactForm(root, tab) {
  const form = root.querySelector("#write");
  if (!form) {
    return;
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const mode = event.submitter.dataset.mode;
    const body = formBody(form);
    const path = mode === "update" ? "/xero/api/contacts/" + encodeURIComponent(body.contactId || "") : "/xero/api/contacts";
    await xeroSend("POST", path, body);
    loadPane(tab);
  });
}

async function bindInvoiceForm(root, tab) {
  const gen = tabPanes.get(tab).gen;
  await ensureLookups();
  if (!samePane(tab, gen)) {
    return;
  }
  fillSelect(root, "contactId", state.contacts.map((item) => [item.ContactID, item.Name]));
  fillSelect(root, "accountCode", state.accounts.filter((item) => item.Type !== "BANK").map((item) => [item.Code, item.Code + " " + item.Name]));
  fillSelect(root, "taxType", state.taxRates.map((item) => [item.TaxType, item.Name]));
  const today = todayText();
  root.querySelector("[name=date]").value = today;
  root.querySelector("[name=dueDate]").value = today;
  const form = root.querySelector("#write");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const mode = event.submitter.dataset.mode;
    const body = lineBody(formBody(form));
    const path = mode === "update" ? "/xero/api/invoices/" + encodeURIComponent(body.invoiceId || "") : "/xero/api/invoices";
    await xeroSend("POST", path, body);
    loadPane(tab);
  });
}

async function bindPaymentForm(root, tab) {
  const gen = tabPanes.get(tab).gen;
  await ensureLookups();
  const invoices = await xeroGet("/xero/api/invoices", true, { pageSize: 100, skipFilters: true });
  if (!samePane(tab, gen)) {
    return;
  }
  state.invoices = (invoices.body && invoices.body.Invoices) || [];
  const pending = state.pendingInvoice;
  state.pendingInvoice = null;
  if (pending && !state.invoices.some((item) => item.InvoiceID === pending.InvoiceID)) {
    state.invoices.unshift(pending);
  }
  fillSelect(root, "invoiceId", state.invoices.map((item) => [
    item.InvoiceID,
    (item.InvoiceNumber || item.InvoiceID) + " " + labelType(item.Type) + " 尚欠 " + item.AmountDue
  ]));
  if (pending) {
    const select = root.querySelector("#invoiceId");
    if (select) {
      select.value = pending.InvoiceID;
    }
    const details = root.querySelector("#write > details");
    if (details) {
      details.open = true;
    }
  }
  fillSelect(root, "bankAccountId", state.accounts.filter((item) => item.Type === "BANK").map((item) => [item.AccountID, item.Name]));
  root.querySelector("[name=date]").value = todayText();
  const form = root.querySelector("#write");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = formBody(form);
    body.isReconciled = form.querySelector("[name=isReconciled]").checked;
    body.amount = Number(body.amount);
    const method = event.submitter.dataset.mode === "put" ? "PUT" : "POST";
    await xeroSend(method, "/xero/api/payments", body);
    loadPane(tab);
  });
}

async function bindBankForm(root, tab) {
  const gen = tabPanes.get(tab).gen;
  await ensureLookups();
  if (!samePane(tab, gen)) {
    return;
  }
  fillSelect(root, "contactId", state.contacts.map((item) => [item.ContactID, item.Name]));
  fillSelect(root, "bankAccountId", state.accounts.filter((item) => item.Type === "BANK").map((item) => [item.AccountID, item.Name]));
  fillSelect(root, "accountCode", state.accounts.filter((item) => item.Type !== "BANK").map((item) => [item.Code, item.Code + " " + item.Name]));
  fillSelect(root, "taxType", state.taxRates.map((item) => [item.TaxType, item.Name]));
  root.querySelector("[name=date]").value = todayText();
  const form = root.querySelector("#write");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = lineBody(formBody(form));
    body.isReconciled = form.querySelector("[name=isReconciled]").checked;
    await xeroSend("POST", "/xero/api/bank-transactions", body);
    loadPane(tab);
  });
}

async function bindTransferForm(root, tab) {
  const gen = tabPanes.get(tab).gen;
  await ensureLookups();
  if (!samePane(tab, gen)) {
    return;
  }
  const banks = state.accounts.filter((item) => item.Type === "BANK").map((item) => [item.AccountID, item.Name]);
  fillSelect(root, "fromBank", banks);
  fillSelect(root, "toBank", banks);
  root.querySelector("[name=date]").value = todayText();
  const form = root.querySelector("#write");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = formBody(form);
    body.amount = Number(body.amount);
    await xeroSend("POST", "/xero/api/bank-transfers", body);
    loadPane(tab);
  });
}

/**
 * 页签在等待期间被刷新或关掉时，丢弃这次绑定。
 */
function samePane(tab, gen) {
  const rec = tabPanes.get(tab);
  return !!rec && rec.gen === gen;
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

function fillSelect(root, id, pairs) {
  const select = root.querySelector("#" + id);
  if (!select) {
    return;
  }
  select.innerHTML = pairs.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join("");
}

async function xeroGet(path, paged, options) {
  options = options || {};
  const filters = options.filters || state.filters;
  const joiner = path.includes("?") ? "&" : "?";
  const isDetail = /\/(contacts|invoices|payments|bank-transactions|bank-transfers)\/[^?]+/.test(path);
  const isLookup = path.includes("/organisation") || path.includes("/accounts") || path.includes("/tax-rates");
  let url = path + joiner + "tenantId=" + encodeURIComponent(state.tenantId);
  if (paged && !isDetail && !isLookup) {
    const size = options.pageSize || PAGE_SIZE;
    const page = options.pageSize && options.skipFilters ? 1 : (options.page != null ? options.page : state.page);
    url += `&page=${page}&pageSize=${size}`;
    if (!options.skipFilters) {
      if (filters.type) {
        url += "&type=" + encodeURIComponent(filters.type);
      }
      if (filters.status) {
        url += "&status=" + encodeURIComponent(filters.status);
      }
      if (filters.reconciled) {
        url += "&reconciled=" + encodeURIComponent(filters.reconciled);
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

window.xeroPage = {
  state,
  sessionOf,
  syncActiveSession,
  loadPane,
  openTab,
  esc,
  showBanner,
  showResult,
  fillSelect,
  tabPanes
};
