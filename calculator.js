export const CATEGORY_META = {
  auction: { label: "竞拍保证金", warningKey: "auctionWarningDays" },
  transfer: { label: "过户保证金", warningKey: "transferWarningDays" },
  inventory: { label: "采购待售车辆", warningKey: "inventoryWarningDays" },
};

const DAY_MS = 24 * 60 * 60 * 1000;

function numeric(value) {
  if (value === null || value === undefined || value === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function positive(value) {
  return Math.max(0, numeric(value));
}

function isBlank(value) {
  return value === null || value === undefined || value === "";
}

function nearlyEqual(left, right, tolerance) {
  return Math.abs(numeric(left) - numeric(right)) <= tolerance;
}

export function toDay(value) {
  if (!value || typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const day = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY_MS;
  return Number.isFinite(day) ? day : null;
}

export function addDaysIso(value, days) {
  const serial = toDay(value);
  if (serial === null) return "";
  return new Date((serial + days) * DAY_MS).toISOString().slice(0, 10);
}

function pairErrors(record, dateKey, amountKey, label) {
  const dateBlank = isBlank(record[dateKey]);
  const amountBlank = isBlank(record[amountKey]);
  if (dateBlank === amountBlank) return [];
  return [`${label}的日期和金额必须同时填写`];
}

export function validateParameters(params) {
  const errors = [];
  const cutoff = toDay(params.cutoffDate);
  const periodStart = toDay(params.periodStart);
  if (cutoff === null) errors.push("请填写有效的测算截止日");
  if (periodStart === null) errors.push("请填写有效的本期开始日");
  if (cutoff !== null && periodStart !== null && cutoff < periodStart) {
    errors.push("测算截止日不能早于本期开始日");
  }
  if (!(numeric(params.annualRate) > 0 && numeric(params.annualRate) <= 1)) {
    errors.push("年化资金成本率必须大于0且不超过100%");
  }
  if (![360, 365].includes(numeric(params.dayBasis))) errors.push("计息基数只能是360或365");
  if (!(numeric(params.depositRatio) >= 0 && numeric(params.depositRatio) <= 1)) {
    errors.push("定金比例必须在0%-100%之间");
  }
  if (numeric(params.tolerance) < 0) errors.push("金额校验容差不能为负数");
  return errors;
}

export function validateGuarantee(record, params, type = "auction") {
  const errors = [];
  const tolerance = positive(params.tolerance);
  if (!record.businessNo) errors.push("缺少业务编号");
  if (!record.companyPaidDate) errors.push("缺少我方支付日期");
  if (isBlank(record.companyPaidAmount) || numeric(record.companyPaidAmount) <= 0) errors.push("我方支付金额必须大于0");

  for (const [dateKey, amountKey, label] of [
    ["companyReturnDate", "companyReturnAmount", type === "auction" ? "退款/转过户" : "上游退款"],
    ["downstreamReceivedDate", "downstreamAmount", "下游到账"],
    ["downstreamReturnDate", "downstreamReturnAmount", "下游退还"],
  ]) {
    errors.push(...pairErrors(record, dateKey, amountKey, label));
  }

  for (const [key, label] of [
    ["companyPaidAmount", "我方支付金额"],
    ["companyReturnAmount", "我方收回金额"],
    ["downstreamAmount", "下游保证金"],
    ["downstreamReturnAmount", "下游退还金额"],
  ]) {
    if (!isBlank(record[key]) && numeric(record[key]) < 0) errors.push(`${label}不能为负数`);
  }

  const paidDay = toDay(record.companyPaidDate);
  const returnDay = toDay(record.companyReturnDate);
  const downstreamDay = toDay(record.downstreamReceivedDate);
  const downstreamReturnDay = toDay(record.downstreamReturnDate);
  if (paidDay !== null && returnDay !== null && returnDay < paidDay) errors.push("我方收回日期不能早于支付日期");
  if (downstreamDay !== null && downstreamReturnDay !== null && downstreamReturnDay < downstreamDay) {
    errors.push("下游退还日期不能早于到账日期");
  }
  if (record.downstreamReturnDate && !record.downstreamReceivedDate) errors.push("存在下游退还但没有下游到账记录");
  if (record.companyReturnDate && !nearlyEqual(record.companyReturnAmount, record.companyPaidAmount, tolerance)) {
    errors.push("单行我方收回金额应等于支付金额，分批收回请拆行");
  }
  if (record.downstreamReturnDate && !nearlyEqual(record.downstreamReturnAmount, record.downstreamAmount, tolerance)) {
    errors.push("单行下游退还金额应等于到账金额，分批退还请拆行");
  }
  return errors;
}

export function calculateGuarantee(record, params, type = "auction") {
  const cutoff = toDay(params.cutoffDate) ?? 0;
  const periodStart = toDay(params.periodStart) ?? cutoff;
  const cutoffExclusive = cutoff + 1;
  const paidDay = toDay(record.companyPaidDate);
  const returnDay = toDay(record.companyReturnDate);
  const downstreamDay = toDay(record.downstreamReceivedDate);
  const downstreamReturnDay = toDay(record.downstreamReturnDate);
  const paidAmount = positive(record.companyPaidAmount);
  const returnedAmount = positive(record.companyReturnAmount);
  const downstreamAmount = positive(record.downstreamAmount);
  const downstreamReturned = positive(record.downstreamReturnAmount);

  const companyPaidAtCutoff = paidDay !== null && paidDay <= cutoff ? paidAmount : 0;
  const companyReturnedAtCutoff = returnDay !== null && returnDay <= cutoff ? returnedAmount : 0;
  const downstreamAtCutoff = downstreamDay !== null && downstreamDay <= cutoff ? downstreamAmount : 0;
  const downstreamReturnedAtCutoff = downstreamReturnDay !== null && downstreamReturnDay <= cutoff ? downstreamReturned : 0;
  const companyOutstanding = Math.max(0, companyPaidAtCutoff - companyReturnedAtCutoff);
  const downstreamOutstanding = Math.max(0, downstreamAtCutoff - downstreamReturnedAtCutoff);
  const currentNet = Math.max(0, companyOutstanding - downstreamOutstanding);

  const companyEnd = Math.min(returnDay ?? cutoffExclusive, cutoffExclusive);
  const downstreamEnd = Math.min(downstreamReturnDay ?? cutoffExclusive, cutoffExclusive);
  const grossCapitalDays = paidDay === null ? 0 : paidAmount * Math.max(0, companyEnd - paidDay);
  const offsetCapitalDays = paidDay === null || downstreamDay === null
    ? 0
    : Math.min(paidAmount, downstreamAmount)
      * Math.max(0, Math.min(companyEnd, downstreamEnd) - Math.max(paidDay, downstreamDay));
  const netCapitalDays = Math.max(0, grossCapitalDays - offsetCapitalDays);

  const periodGross = paidDay === null
    ? 0
    : paidAmount * Math.max(0, companyEnd - Math.max(paidDay, periodStart));
  const periodOffset = paidDay === null || downstreamDay === null
    ? 0
    : Math.min(paidAmount, downstreamAmount)
      * Math.max(0, Math.min(companyEnd, downstreamEnd) - Math.max(paidDay, downstreamDay, periodStart));
  const periodCapitalDays = Math.max(0, periodGross - periodOffset);
  const interest = netCapitalDays * numeric(params.annualRate) / numeric(params.dayBasis || 365);
  const periodInterest = periodCapitalDays * numeric(params.annualRate) / numeric(params.dayBasis || 365);
  const weightedDays = paidAmount > 0 ? netCapitalDays / paidAmount : 0;
  const errors = validateGuarantee(record, params, type);
  const warningDays = positive(params[CATEGORY_META[type].warningKey]);
  const elapsedDays = paidDay === null ? 0 : Math.max(0, cutoffExclusive - paidDay);

  let status = "占用中";
  if (!record.include) status = "示例";
  else if (errors.length) status = "数据待修";
  else if (companyOutstanding === 0 && downstreamOutstanding === 0) status = "已闭环";
  else if (companyOutstanding === 0 && downstreamOutstanding > 0) status = "待退下游";
  else if (elapsedDays > warningDays) status = "超期";

  return {
    companyPrincipal: companyOutstanding,
    downstreamFunds: downstreamOutstanding,
    currentNet,
    grossCapitalDays,
    offsetCapitalDays,
    netCapitalDays,
    interest,
    periodCapitalDays,
    periodInterest,
    weightedDays,
    principalBase: paidAmount,
    status,
    errors,
    riskAmount: status === "待退下游" ? downstreamOutstanding : (["超期"].includes(status) ? currentNet : 0),
  };
}

const INVENTORY_EVENT_FIELDS = {
  upstream: [["u1Date", "u1Amount"], ["u2Date", "u2Amount"], ["u3Date", "u3Amount"]],
  downstream: [["d1Date", "d1Amount"], ["d2Date", "d2Amount"], ["d3Date", "d3Amount"]],
};

function buildEvents(record, pairs, cutoff) {
  let cumulative = 0;
  return pairs.map(([dateKey, amountKey]) => {
    const day = toDay(record[dateKey]);
    const amount = day !== null && day <= cutoff ? positive(record[amountKey]) : 0;
    const prior = cumulative;
    cumulative += amount;
    return { day, amount, prior, cumulative };
  });
}

function grossCapitalDays(events, cutoffExclusive, floor = null) {
  return events.reduce((total, event) => {
    if (event.day === null || event.amount === 0) return total;
    const start = floor === null ? event.day : Math.max(event.day, floor);
    return total + event.amount * Math.max(0, cutoffExclusive - start);
  }, 0);
}

function allocatedCapitalDays(upstreamEvents, downstreamEvents, cutoffExclusive, floor = null) {
  let total = 0;
  for (const upstream of upstreamEvents) {
    for (const downstream of downstreamEvents) {
      const allocated = Math.max(
        0,
        Math.min(upstream.cumulative, downstream.cumulative) - Math.max(upstream.prior, downstream.prior),
      );
      if (allocated === 0 || upstream.day === null || downstream.day === null) continue;
      const start = floor === null
        ? Math.max(upstream.day, downstream.day)
        : Math.max(upstream.day, downstream.day, floor);
      total += allocated * Math.max(0, cutoffExclusive - start);
    }
  }
  return total;
}

function validateChronology(record, pairs, label) {
  const dated = pairs
    .map(([dateKey]) => toDay(record[dateKey]))
    .filter((day) => day !== null);
  for (let index = 1; index < dated.length; index += 1) {
    if (dated[index] < dated[index - 1]) return [`${label}必须按发生先后填写`];
  }
  return [];
}

export function validateInventory(record, params) {
  const errors = [];
  const tolerance = positive(params.tolerance);
  const purchasePrice = numeric(record.purchasePrice);
  if (!record.businessNo) errors.push("缺少业务编号");
  if (!record.vehicleStatus) errors.push("缺少车辆状态");
  if (isBlank(record.purchasePrice) || purchasePrice <= 0) errors.push("采购价必须大于0");
  if (!record.upstreamMethod) errors.push("缺少上游付款方式");

  for (const [index, [dateKey, amountKey]] of INVENTORY_EVENT_FIELDS.upstream.entries()) {
    errors.push(...pairErrors(record, dateKey, amountKey, `上游第${index + 1}笔付款`));
  }
  for (const [index, [dateKey, amountKey]] of INVENTORY_EVENT_FIELDS.downstream.entries()) {
    errors.push(...pairErrors(record, dateKey, amountKey, `下游第${index + 1}笔收款`));
  }

  for (const [key, label] of [
    ["purchasePrice", "采购价"], ["u1Amount", "上游第1笔付款"], ["u2Amount", "上游第2笔付款"],
    ["u3Amount", "上游第3笔付款"], ["d1Amount", "下游第1笔收款"], ["d2Amount", "下游第2笔收款"],
    ["d3Amount", "下游第3笔收款"],
  ]) {
    if (!isBlank(record[key]) && numeric(record[key]) < 0) errors.push(`${label}不能为负数`);
  }

  errors.push(...validateChronology(record, INVENTORY_EVENT_FIELDS.upstream, "上游付款日期"));
  errors.push(...validateChronology(record, INVENTORY_EVENT_FIELDS.downstream, "下游收款日期"));
  const upstreamTotal = INVENTORY_EVENT_FIELDS.upstream.reduce((sum, [, key]) => sum + positive(record[key]), 0);
  if (record.upstreamMethod === "全款" && !nearlyEqual(upstreamTotal, purchasePrice, tolerance)) {
    errors.push("全款方式下上游付款合计应等于采购价");
  }
  if (record.upstreamMethod === "20%定金" && !nearlyEqual(record.u1Amount, purchasePrice * numeric(params.depositRatio), tolerance)) {
    errors.push("上游首笔定金与默认定金比例不一致");
  }
  if (upstreamTotal > purchasePrice + tolerance) errors.push("上游付款合计超过采购价");
  return errors;
}

export function calculateInventory(record, params) {
  const cutoff = toDay(params.cutoffDate) ?? 0;
  const periodStart = toDay(params.periodStart) ?? cutoff;
  const cutoffExclusive = cutoff + 1;
  const upstreamEvents = buildEvents(record, INVENTORY_EVENT_FIELDS.upstream, cutoff);
  const downstreamEvents = buildEvents(record, INVENTORY_EVENT_FIELDS.downstream, cutoff);
  const companyPrincipal = upstreamEvents.at(-1)?.cumulative ?? 0;
  const downstreamFunds = downstreamEvents.at(-1)?.cumulative ?? 0;
  const currentNet = Math.max(0, companyPrincipal - downstreamFunds);
  const gross = grossCapitalDays(upstreamEvents, cutoffExclusive);
  const offset = allocatedCapitalDays(upstreamEvents, downstreamEvents, cutoffExclusive);
  const netCapitalDays = Math.max(0, gross - offset);
  const periodGross = grossCapitalDays(upstreamEvents, cutoffExclusive, periodStart);
  const periodOffset = allocatedCapitalDays(upstreamEvents, downstreamEvents, cutoffExclusive, periodStart);
  const periodCapitalDays = Math.max(0, periodGross - periodOffset);
  const interest = netCapitalDays * numeric(params.annualRate) / numeric(params.dayBasis || 365);
  const periodInterest = periodCapitalDays * numeric(params.annualRate) / numeric(params.dayBasis || 365);
  const weightedDays = companyPrincipal > 0 ? netCapitalDays / companyPrincipal : 0;
  const errors = validateInventory(record, params);
  if (record.vehicleStatus === "已完成" && currentNet > positive(params.tolerance)) {
    errors.push("车辆已完成但仍有净资金占用");
  }
  const effectiveDays = upstreamEvents.filter((event) => event.amount > 0 && event.day !== null).map((event) => event.day);
  const elapsedDays = effectiveDays.length ? Math.max(0, cutoffExclusive - Math.min(...effectiveDays)) : 0;
  let status = "占用中";
  if (!record.include) status = "示例";
  else if (errors.length) status = "数据待修";
  else if (currentNet === 0 && record.vehicleStatus === "已完成") status = "已闭环";
  else if (currentNet === 0) status = "已由下游覆盖";
  else if (elapsedDays > positive(params.inventoryWarningDays)) status = "滞销预警";

  return {
    companyPrincipal,
    downstreamFunds,
    currentNet,
    grossCapitalDays: gross,
    offsetCapitalDays: offset,
    netCapitalDays,
    interest,
    periodCapitalDays,
    periodInterest,
    weightedDays,
    principalBase: companyPrincipal,
    status,
    errors,
    riskAmount: status === "滞销预警" ? currentNet : 0,
  };
}

export function summarize(state) {
  const parameterErrors = validateParameters(state.params);
  const rows = {};
  const checks = parameterErrors.map((message) => ({ category: "参数设置", businessNo: "-", message }));

  for (const type of ["auction", "transfer", "inventory"]) {
    const records = state.records[type] ?? [];
    const calculations = records.map((record) => ({
      record,
      calculation: type === "inventory"
        ? calculateInventory(record, state.params)
        : calculateGuarantee(record, state.params, type),
    }));
    const included = calculations.filter(({ record }) => record.include);
    for (const { record, calculation } of included) {
      for (const message of calculation.errors) {
        checks.push({ category: CATEGORY_META[type].label, businessNo: record.businessNo || "未编号", message });
      }
    }
    const sum = (key) => included.reduce((total, item) => total + numeric(item.calculation[key]), 0);
    const principalBase = sum("principalBase");
    const netCapitalDays = sum("netCapitalDays");
    rows[type] = {
      calculations,
      companyPrincipal: sum("companyPrincipal"),
      downstreamFunds: sum("downstreamFunds"),
      currentNet: sum("currentNet"),
      netCapitalDays,
      interest: sum("interest"),
      periodCapitalDays: sum("periodCapitalDays"),
      periodInterest: sum("periodInterest"),
      weightedDays: principalBase > 0 ? netCapitalDays / principalBase : 0,
      count: included.length,
      riskCount: included.filter(({ calculation }) => ["超期", "待退下游", "滞销预警"].includes(calculation.status)).length,
      riskAmount: sum("riskAmount"),
      principalBase,
    };
  }

  const total = Object.values(rows).reduce((accumulator, row) => {
    for (const key of ["companyPrincipal", "downstreamFunds", "currentNet", "netCapitalDays", "interest", "periodCapitalDays", "periodInterest", "count", "riskCount", "riskAmount", "principalBase"]) {
      accumulator[key] += numeric(row[key]);
    }
    return accumulator;
  }, {
    companyPrincipal: 0, downstreamFunds: 0, currentNet: 0, netCapitalDays: 0,
    interest: 0, periodCapitalDays: 0, periodInterest: 0, count: 0, riskCount: 0,
    riskAmount: 0, principalBase: 0,
  });
  total.weightedDays = total.principalBase > 0 ? total.netCapitalDays / total.principalBase : 0;
  return { rows, total, checks, status: checks.length ? "CHECK" : "PASS" };
}
