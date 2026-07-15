import {
  CATEGORY_META,
  addDaysIso,
  calculateGuarantee,
  calculateInventory,
  summarize,
} from "./calculator.js";

const STORAGE_KEY = "used-car-funding-interest-calculator-v1";
const moneyFormatter = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const numberFormatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });

const $ = (selector) => document.querySelector(selector);
const todayIso = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const firstDayOfMonth = (date) => `${date.slice(0, 7)}-01`;
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;

function createDefaultState() {
  const cutoff = todayIso();
  return {
    version: 1,
    activeTab: "auction",
    params: {
      cutoffDate: cutoff,
      periodStart: firstDayOfMonth(cutoff),
      annualRate: 0.08,
      dayBasis: 365,
      depositRatio: 0.2,
      tolerance: 1,
      auctionWarningDays: 7,
      transferWarningDays: 30,
      inventoryWarningDays: 45,
    },
    records: {
      auction: [{
        id: makeId(), include: false, businessNo: "示例-JP001", platform: "某竞拍平台", project: "示例项目",
        vin: "VIN-DEMO-001", result: "成功", companyPaidDate: addDaysIso(cutoff, -14), companyPaidAmount: 50000,
        companyReturnDate: addDaysIso(cutoff, -9), companyReturnAmount: 50000,
        downstreamReceivedDate: addDaysIso(cutoff, -12), downstreamAmount: 20000,
        downstreamReturnDate: addDaysIso(cutoff, -10), downstreamReturnAmount: 20000,
      }],
      transfer: [{
        id: makeId(), include: false, businessNo: "示例-GH001", platform: "某上游平台", project: "示例项目",
        vin: "VIN-DEMO-001", client: "示例客户", companyPaidDate: addDaysIso(cutoff, -9), companyPaidAmount: 100000,
        companyReturnDate: addDaysIso(cutoff, -1), companyReturnAmount: 100000,
        downstreamReceivedDate: addDaysIso(cutoff, -7), downstreamAmount: 80000,
        downstreamReturnDate: addDaysIso(cutoff, -2), downstreamReturnAmount: 80000,
      }],
      inventory: [{
        id: makeId(), include: false, businessNo: "示例-CL001", project: "示例项目", vin: "VIN-DEMO-002", vehicleStatus: "待售",
        purchasePrice: 100000, upstreamMethod: "20%定金", stockInDate: addDaysIso(cutoff, -11), contractDate: addDaysIso(cutoff, -5),
        customer: "示例客户", downstreamMethod: "20%定金",
        u1Date: addDaysIso(cutoff, -14), u1Amount: 20000, u2Date: addDaysIso(cutoff, -12), u2Amount: 80000,
        u3Date: "", u3Amount: null, d1Date: addDaysIso(cutoff, -5), d1Amount: 20000,
        d2Date: "", d2Amount: null, d3Date: "", d3Amount: null,
      }],
    },
  };
}

function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (stored?.version === 1 && stored.params && stored.records) {
      for (const type of ["auction", "transfer", "inventory"]) {
        if (!Array.isArray(stored.records[type])) stored.records[type] = [];
      }
      return stored;
    }
  } catch {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage can be unavailable in hardened privacy modes.
    }
  }
  return createDefaultState();
}

let state = loadState();
let currentSummary = summarize(state);
let confirmAction = null;
let toastTimer = null;

const parameterElements = {
  cutoffDate: $("#cutoffDate"),
  periodStart: $("#periodStart"),
  annualRate: $("#annualRate"),
  dayBasis: $("#dayBasis"),
  depositRatio: $("#depositRatio"),
  tolerance: $("#tolerance"),
};

const formGroups = {
  auction: [
    {
      title: "业务信息",
      fields: [
        { name: "include", label: "纳入测算", type: "checkbox" },
        { name: "businessNo", label: "业务编号", type: "text", required: true },
        { name: "platform", label: "竞拍平台", type: "text" },
        { name: "project", label: "项目名称", type: "text", span: 2 },
        { name: "vin", label: "车牌 / VIN", type: "text" },
        { name: "result", label: "竞拍结果", type: "select", options: ["进行中", "成功", "失败"] },
      ],
    },
    {
      title: "我方资金",
      fields: [
        { name: "companyPaidDate", label: "我方支付日期", type: "date", required: true },
        { name: "companyPaidAmount", label: "我方支付金额（元）", type: "number", required: true },
        { name: "companyReturnDate", label: "退款 / 转过户日期", type: "date" },
        { name: "companyReturnAmount", label: "收回 / 转过户金额（元）", type: "number" },
      ],
    },
    {
      title: "下游保证金",
      fields: [
        { name: "downstreamReceivedDate", label: "下游到账日期", type: "date" },
        { name: "downstreamAmount", label: "下游保证金（元）", type: "number" },
        { name: "downstreamReturnDate", label: "下游退还日期", type: "date" },
        { name: "downstreamReturnAmount", label: "下游退还金额（元）", type: "number" },
      ],
    },
  ],
  transfer: [
    {
      title: "业务信息",
      fields: [
        { name: "include", label: "纳入测算", type: "checkbox" },
        { name: "businessNo", label: "业务编号", type: "text", required: true },
        { name: "platform", label: "上游平台 / 供应商", type: "text" },
        { name: "project", label: "项目名称", type: "text", span: 2 },
        { name: "vin", label: "车牌 / VIN", type: "text" },
        { name: "client", label: "下游客户", type: "text" },
      ],
    },
    {
      title: "上游过户保证金",
      fields: [
        { name: "companyPaidDate", label: "我方支付日期", type: "date", required: true },
        { name: "companyPaidAmount", label: "我方支付金额（元）", type: "number", required: true },
        { name: "companyReturnDate", label: "上游退款日期", type: "date" },
        { name: "companyReturnAmount", label: "我方收回金额（元）", type: "number" },
      ],
    },
    {
      title: "下游过户保证金",
      fields: [
        { name: "downstreamReceivedDate", label: "下游到账日期", type: "date" },
        { name: "downstreamAmount", label: "下游保证金（元）", type: "number" },
        { name: "downstreamReturnDate", label: "下游退还日期", type: "date" },
        { name: "downstreamReturnAmount", label: "下游退还金额（元）", type: "number" },
      ],
    },
  ],
  inventory: [
    {
      title: "车辆与业务信息",
      fields: [
        { name: "include", label: "纳入测算", type: "checkbox" },
        { name: "businessNo", label: "业务编号", type: "text", required: true },
        { name: "project", label: "项目名称", type: "text", span: 2 },
        { name: "vin", label: "车牌 / VIN", type: "text" },
        { name: "vehicleStatus", label: "车辆状态", type: "select", options: ["待售", "已锁定", "已售待交付", "已完成"], required: true },
        { name: "purchasePrice", label: "采购价（元）", type: "number", required: true },
        { name: "upstreamMethod", label: "上游付款方式", type: "select", options: ["20%定金", "全款", "其他"], required: true },
        { name: "stockInDate", label: "采购入库日期", type: "date" },
        { name: "contractDate", label: "销售签约日期", type: "date" },
        { name: "customer", label: "下游客户", type: "text" },
        { name: "downstreamMethod", label: "下游收款方式", type: "select", options: ["未收款", "20%定金", "全款", "其他"] },
      ],
    },
    {
      title: "上游车款（按发生先后）",
      fields: [
        { name: "u1Date", label: "第1笔付款日期", type: "date" }, { name: "u1Amount", label: "第1笔付款金额", type: "number" },
        { name: "u2Date", label: "第2笔付款日期", type: "date" }, { name: "u2Amount", label: "第2笔付款金额", type: "number" },
        { name: "u3Date", label: "第3笔付款日期", type: "date" }, { name: "u3Amount", label: "第3笔付款金额", type: "number" },
      ],
    },
    {
      title: "下游车款（按发生先后）",
      fields: [
        { name: "d1Date", label: "第1笔收款日期", type: "date" }, { name: "d1Amount", label: "第1笔收款金额", type: "number" },
        { name: "d2Date", label: "第2笔收款日期", type: "date" }, { name: "d2Amount", label: "第2笔收款金额", type: "number" },
        { name: "d3Date", label: "第3笔收款日期", type: "date" }, { name: "d3Amount", label: "第3笔收款金额", type: "number" },
      ],
    },
  ],
};

const tableHeaders = {
  guarantee: ["纳入", "业务编号", "项目名称", "车牌 / VIN", "我方未收回", "下游待退", "当前净占用", "累计利息", "本期利息", "加权天数", "状态", "操作"],
  inventory: ["纳入", "业务编号", "项目名称", "车牌 / VIN", "车辆状态", "采购价", "上游已付", "下游已收", "当前净占用", "累计利息", "本期利息", "状态", "操作"],
  checks: ["类别", "业务编号", "问题", "建议修复位置"],
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatMoney(value) {
  return moneyFormatter.format(Number(value) || 0);
}

function formatCompactMoney(value) {
  const amount = Number(value) || 0;
  if (Math.abs(amount) >= 10000) return `${numberFormatter.format(amount / 10000)}万`;
  return numberFormatter.format(amount);
}

function statusClass(status) {
  if (["已闭环"].includes(status)) return "status-closed";
  if (["已由下游覆盖"].includes(status)) return "status-covered";
  if (["超期", "滞销预警"].includes(status)) return "status-risk";
  if (["数据待修"].includes(status)) return "status-error";
  if (["待退下游"].includes(status)) return "status-pending";
  if (["示例"].includes(status)) return "status-sample";
  return "status-active";
}

function refreshIcons() {
  if (window.lucide) window.lucide.createIcons({ attrs: { "stroke-width": 1.8 } });
}

function saveState(message = "已自动保存") {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    const time = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
    $("#saveStatus").textContent = `${message} · ${time} · 仅本机`;
    return true;
  } catch {
    $("#saveStatus").textContent = "本机存储失败，请导出 JSON 备份";
    showToast("浏览器存储空间不足，请立即导出 JSON");
    return false;
  }
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function syncParameterInputs() {
  parameterElements.cutoffDate.value = state.params.cutoffDate;
  parameterElements.periodStart.value = state.params.periodStart;
  parameterElements.annualRate.value = Number((state.params.annualRate * 100).toFixed(4));
  parameterElements.dayBasis.value = String(state.params.dayBasis);
  parameterElements.depositRatio.value = Number((state.params.depositRatio * 100).toFixed(4));
  parameterElements.tolerance.value = state.params.tolerance;
}

function renderSummary() {
  currentSummary = summarize(state);
  $("#currentNetKpi").textContent = formatMoney(currentSummary.total.currentNet);
  $("#cumulativeInterestKpi").textContent = formatMoney(currentSummary.total.interest);
  $("#periodInterestKpi").textContent = formatMoney(currentSummary.total.periodInterest);
  $("#riskAmountKpi").textContent = formatMoney(currentSummary.total.riskAmount);
  const modelStatus = $("#modelStatus");
  modelStatus.textContent = currentSummary.status;
  modelStatus.dataset.status = currentSummary.status.toLowerCase();

  const categoryRows = ["auction", "transfer", "inventory"].map((type) => {
    const row = currentSummary.rows[type];
    return `<tr>
      <td>${CATEGORY_META[type].label}</td>
      <td class="numeric">${formatMoney(row.companyPrincipal)}</td>
      <td class="numeric">${formatMoney(row.downstreamFunds)}</td>
      <td class="numeric">${formatMoney(row.currentNet)}</td>
      <td class="numeric">${formatMoney(row.interest)}</td>
      <td class="numeric">${formatMoney(row.periodInterest)}</td>
      <td class="numeric">${row.riskCount}</td>
    </tr>`;
  }).join("");
  $("#summaryTableBody").innerHTML = `${categoryRows}<tr>
    <td>合计</td>
    <td class="numeric">${formatMoney(currentSummary.total.companyPrincipal)}</td>
    <td class="numeric">${formatMoney(currentSummary.total.downstreamFunds)}</td>
    <td class="numeric">${formatMoney(currentSummary.total.currentNet)}</td>
    <td class="numeric">${formatMoney(currentSummary.total.interest)}</td>
    <td class="numeric">${formatMoney(currentSummary.total.periodInterest)}</td>
    <td class="numeric">${currentSummary.total.riskCount}</td>
  </tr>`;

  const maxNet = Math.max(1, ...Object.values(currentSummary.rows).map((row) => row.currentNet));
  $("#categoryBars").innerHTML = ["auction", "transfer", "inventory"].map((type) => {
    const row = currentSummary.rows[type];
    const width = Math.max(0, Math.min(100, row.currentNet / maxNet * 100));
    return `<div class="bar-row">
      <span class="bar-label">${CATEGORY_META[type].label.replace("车辆", "")}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${width}%"></div></div>
      <span class="bar-value">${formatCompactMoney(row.currentNet)}</span>
    </div>`;
  }).join("");

  for (const type of ["auction", "transfer", "inventory"]) {
    $(`#${type}Count`).textContent = String(state.records[type].filter((record) => record.include).length);
  }
  $("#checkCount").textContent = String(currentSummary.checks.length);
}

function actionButtons(record) {
  const recordId = escapeHtml(record.id);
  return `<div class="row-actions">
    <button class="table-icon-button" type="button" data-action="edit" data-id="${recordId}" title="编辑" aria-label="编辑记录"><i data-lucide="pencil"></i></button>
    <button class="table-icon-button" type="button" data-action="delete" data-id="${recordId}" title="删除" aria-label="删除记录"><i data-lucide="trash-2"></i></button>
  </div>`;
}

function renderGuaranteeRows(type) {
  return currentSummary.rows[type].calculations.map(({ record, calculation }) => `<tr>
    <td><span class="include-tag ${record.include ? "" : "off"}">${record.include ? "是" : "否"}</span></td>
    <td>${escapeHtml(record.businessNo)}</td>
    <td>${escapeHtml(record.project || "-")}</td>
    <td>${escapeHtml(record.vin || "-")}</td>
    <td class="numeric">${formatMoney(calculation.companyPrincipal)}</td>
    <td class="numeric">${formatMoney(calculation.downstreamFunds)}</td>
    <td class="numeric">${formatMoney(calculation.currentNet)}</td>
    <td class="numeric">${formatMoney(calculation.interest)}</td>
    <td class="numeric">${formatMoney(calculation.periodInterest)}</td>
    <td class="numeric">${numberFormatter.format(calculation.weightedDays)}</td>
    <td><span class="status-tag ${statusClass(calculation.status)}">${calculation.status}</span></td>
    <td>${actionButtons(record)}</td>
  </tr>`).join("");
}

function renderInventoryRows() {
  return currentSummary.rows.inventory.calculations.map(({ record, calculation }) => `<tr>
    <td><span class="include-tag ${record.include ? "" : "off"}">${record.include ? "是" : "否"}</span></td>
    <td>${escapeHtml(record.businessNo)}</td>
    <td>${escapeHtml(record.project || "-")}</td>
    <td>${escapeHtml(record.vin || "-")}</td>
    <td>${escapeHtml(record.vehicleStatus || "-")}</td>
    <td class="numeric">${formatMoney(record.purchasePrice)}</td>
    <td class="numeric">${formatMoney(calculation.companyPrincipal)}</td>
    <td class="numeric">${formatMoney(calculation.downstreamFunds)}</td>
    <td class="numeric">${formatMoney(calculation.currentNet)}</td>
    <td class="numeric">${formatMoney(calculation.interest)}</td>
    <td class="numeric">${formatMoney(calculation.periodInterest)}</td>
    <td><span class="status-tag ${statusClass(calculation.status)}">${calculation.status}</span></td>
    <td>${actionButtons(record)}</td>
  </tr>`).join("");
}

function renderChecks() {
  const rows = currentSummary.checks.map((check) => `<tr>
    <td>${escapeHtml(check.category)}</td>
    <td>${escapeHtml(check.businessNo)}</td>
    <td class="check-message">${escapeHtml(check.message)}</td>
    <td><button class="text-button" type="button" data-jump-category="${escapeHtml(check.category)}" data-business-no="${escapeHtml(check.businessNo)}">定位记录</button></td>
  </tr>`).join("");
  $("#dataTableHead").innerHTML = `<tr>${tableHeaders.checks.map((header) => `<th>${header}</th>`).join("")}</tr>`;
  $("#dataTableBody").innerHTML = rows;
  $(".data-table").classList.add("check-list");
  $("#emptyState").hidden = currentSummary.checks.length > 0;
}

function renderWorkspace() {
  const tab = state.activeTab;
  document.querySelectorAll(".tab-button").forEach((button) => {
    const active = button.dataset.tab === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  const isChecks = tab === "checks";
  $("#workspaceEyebrow").textContent = isChecks ? "校验" : "明细";
  $("#workspaceTitle").textContent = isChecks ? "数据检查" : CATEGORY_META[tab].label;
  $("#addRecordButton").hidden = isChecks;
  $("#emptyAddButton").hidden = isChecks;
  $("#exportCsvButton").hidden = isChecks;
  $(".data-table").classList.remove("check-list");
  if (isChecks) {
    renderChecks();
    refreshIcons();
    return;
  }

  const headers = tab === "inventory" ? tableHeaders.inventory : tableHeaders.guarantee;
  $("#dataTableHead").innerHTML = `<tr>${headers.map((header) => `<th>${header}</th>`).join("")}</tr>`;
  $("#dataTableBody").innerHTML = tab === "inventory" ? renderInventoryRows() : renderGuaranteeRows(tab);
  $("#emptyState").hidden = state.records[tab].length > 0;
  refreshIcons();
}

function renderAll() {
  renderSummary();
  renderWorkspace();
  refreshIcons();
}

function renderField(field, record) {
  const value = record?.[field.name];
  const spanClass = field.span === 2 ? "field-span-2" : "";
  if (field.type === "checkbox") {
    return `<label class="${spanClass}"><span>${field.label}</span><span class="switch-field">参与汇总与校验<input name="${field.name}" type="checkbox" ${value !== false ? "checked" : ""}></span></label>`;
  }
  const required = field.required ? "required" : "";
  if (field.type === "select") {
    return `<label class="${spanClass}"><span>${field.label}</span><select name="${field.name}" ${required}>
      <option value="">请选择</option>
      ${field.options.map((option) => `<option value="${escapeHtml(option)}" ${value === option ? "selected" : ""}>${option}</option>`).join("")}
    </select></label>`;
  }
  const numberAttributes = field.type === "number" ? 'min="0" step="0.01" inputmode="decimal"' : "";
  return `<label class="${spanClass}"><span>${field.label}</span><input name="${field.name}" type="${field.type}" value="${escapeHtml(value ?? "")}" ${numberAttributes} ${required}></label>`;
}

function openRecordDialog(type, record = null) {
  const dialog = $("#recordDialog");
  const form = $("#recordForm");
  form.dataset.type = type;
  form.dataset.id = record?.id ?? "";
  $("#dialogEyebrow").textContent = CATEGORY_META[type].label;
  $("#dialogTitle").textContent = record ? "编辑记录" : "新增记录";
  $("#deleteRecordButton").hidden = !record;
  $("#recordFormBody").innerHTML = formGroups[type].map((group) => `<section class="form-section">
    <h3>${group.title}</h3>
    <div class="form-grid">${group.fields.map((field) => renderField(field, record ?? { include: true })).join("")}</div>
  </section>`).join("");
  dialog.showModal();
  refreshIcons();
}

function collectFormRecord(type, existingId) {
  const formData = new FormData($("#recordForm"));
  const record = { id: existingId || makeId(), include: formData.get("include") === "on" };
  for (const group of formGroups[type]) {
    for (const field of group.fields) {
      if (field.type === "checkbox") continue;
      const raw = formData.get(field.name);
      if (field.type === "number") {
        const parsed = Number(raw);
        record[field.name] = raw === "" || !Number.isFinite(parsed) ? null : parsed;
      } else {
        record[field.name] = String(raw ?? "").trim();
      }
    }
  }
  return record;
}

function showConfirm(title, message, action) {
  $("#confirmTitle").textContent = title;
  $("#confirmMessage").textContent = message;
  confirmAction = action;
  $("#confirmDialog").showModal();
  refreshIcons();
}

function deleteRecord(type, id) {
  const record = state.records[type].find((item) => item.id === id);
  if (!record) return;
  showConfirm("删除记录", `确认删除“${record.businessNo || "未编号"}”？此操作无法撤销。`, () => {
    state.records[type] = state.records[type].filter((item) => item.id !== id);
    $("#recordDialog").close();
    saveState();
    renderAll();
    showToast("记录已删除");
  });
}

function downloadBlob(content, fileName, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function exportJson() {
  const payload = { ...state, exportedAt: new Date().toISOString() };
  downloadBlob(`${JSON.stringify(payload, null, 2)}\n`, `二手车资金占用测算_${todayIso()}.json`, "application/json;charset=utf-8");
  showToast("已导出 JSON 备份");
}

function csvEscape(value) {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function exportCsv() {
  const type = state.activeTab;
  if (!["auction", "transfer", "inventory"].includes(type)) return;
  const calculations = currentSummary.rows[type].calculations;
  const headers = type === "inventory"
    ? ["业务编号", "项目名称", "车牌/VIN", "采购价", "上游已付", "下游已收", "当前净占用", "累计利息", "本期利息", "状态"]
    : ["业务编号", "项目名称", "车牌/VIN", "我方未收回", "下游待退", "当前净占用", "累计利息", "本期利息", "状态"];
  const rows = calculations.map(({ record, calculation }) => {
    const base = [record.businessNo, record.project, record.vin];
    const values = type === "inventory"
      ? [...base, record.purchasePrice, calculation.companyPrincipal, calculation.downstreamFunds, calculation.currentNet, calculation.interest, calculation.periodInterest, calculation.status]
      : [...base, calculation.companyPrincipal, calculation.downstreamFunds, calculation.currentNet, calculation.interest, calculation.periodInterest, calculation.status];
    return values.map(csvEscape).join(",");
  });
  downloadBlob(`\ufeff${headers.map(csvEscape).join(",")}\n${rows.join("\n")}\n`, `${CATEGORY_META[type].label}_${todayIso()}.csv`, "text/csv;charset=utf-8");
  showToast("已导出当前明细 CSV");
}

function importJson(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(reader.result);
      if (imported?.version !== 1 || !imported.params || !imported.records) throw new Error("文件格式不正确");
      for (const type of ["auction", "transfer", "inventory"]) {
        if (!Array.isArray(imported.records[type])) throw new Error(`缺少 ${type} 记录`);
        imported.records[type] = imported.records[type].map((record) => ({
          ...record,
          id: String(record.id || makeId()),
          include: record.include !== false,
        }));
      }
      showConfirm("导入数据", "导入将替换当前浏览器内的全部测算数据。", () => {
        state = { ...imported, activeTab: state.activeTab };
        saveState("导入完成");
        syncParameterInputs();
        renderAll();
        showToast("数据导入成功");
      });
    } catch (error) {
      showToast(`导入失败：${error.message}`);
    }
    $("#fileInput").value = "";
  };
  reader.readAsText(file);
}

function jumpToCheckRecord(category, businessNo) {
  const type = Object.entries(CATEGORY_META).find(([, meta]) => meta.label === category)?.[0];
  if (!type) return;
  state.activeTab = type;
  renderWorkspace();
  const record = state.records[type].find((item) => item.businessNo === businessNo);
  if (record) openRecordDialog(type, record);
}

for (const [key, element] of Object.entries(parameterElements)) {
  element.addEventListener("change", () => {
    if (key === "annualRate" || key === "depositRatio") state.params[key] = Number(element.value) / 100;
    else if (["dayBasis", "tolerance"].includes(key)) state.params[key] = Number(element.value);
    else state.params[key] = element.value;
    saveState();
    renderAll();
  });
}

document.querySelectorAll(".tab-button").forEach((button) => button.addEventListener("click", () => {
  state.activeTab = button.dataset.tab;
  saveState();
  renderWorkspace();
}));

$("#addRecordButton").addEventListener("click", () => openRecordDialog(state.activeTab));
$("#emptyAddButton").addEventListener("click", () => openRecordDialog(state.activeTab));
$("#closeDialogButton").addEventListener("click", () => $("#recordDialog").close());
$("#cancelDialogButton").addEventListener("click", () => $("#recordDialog").close());
$("#recordForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const type = event.currentTarget.dataset.type;
  const id = event.currentTarget.dataset.id;
  const record = collectFormRecord(type, id);
  if (id) state.records[type] = state.records[type].map((item) => item.id === id ? record : item);
  else state.records[type].push(record);
  $("#recordDialog").close();
  saveState();
  renderAll();
  showToast(id ? "记录已更新" : "记录已新增");
});

$("#deleteRecordButton").addEventListener("click", () => {
  const form = $("#recordForm");
  deleteRecord(form.dataset.type, form.dataset.id);
});

$("#dataTableBody").addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-action]");
  if (actionButton) {
    const type = state.activeTab;
    const record = state.records[type].find((item) => item.id === actionButton.dataset.id);
    if (actionButton.dataset.action === "edit" && record) openRecordDialog(type, record);
    if (actionButton.dataset.action === "delete") deleteRecord(type, actionButton.dataset.id);
    return;
  }
  const jumpButton = event.target.closest("[data-jump-category]");
  if (jumpButton) jumpToCheckRecord(jumpButton.dataset.jumpCategory, jumpButton.dataset.businessNo);
});

$("#importButton").addEventListener("click", () => $("#fileInput").click());
$("#fileInput").addEventListener("change", () => {
  const [file] = $("#fileInput").files;
  if (file) importJson(file);
});
$("#exportButton").addEventListener("click", exportJson);
$("#exportCsvButton").addEventListener("click", exportCsv);
const openHelpDialog = () => $("#helpDialog").showModal();
$("#helpButton").addEventListener("click", openHelpDialog);
$("#inlineHelpButton").addEventListener("click", openHelpDialog);
$("#closeHelpButton").addEventListener("click", () => $("#helpDialog").close());
$("#confirmCancelButton").addEventListener("click", () => {
  confirmAction = null;
  $("#confirmDialog").close();
});
$("#confirmActionButton").addEventListener("click", () => {
  const action = confirmAction;
  confirmAction = null;
  $("#confirmDialog").close();
  action?.();
});
$("#resetParametersButton").addEventListener("click", () => {
  showConfirm("恢复默认参数", "恢复起止日期、利率、计息基数、定金比例、容差和预警天数，不删除明细数据。", () => {
    const defaults = createDefaultState().params;
    state.params = defaults;
    syncParameterInputs();
    saveState();
    renderAll();
    showToast("参数已恢复");
  });
});

window.addEventListener("load", refreshIcons);
syncParameterInputs();
renderAll();
