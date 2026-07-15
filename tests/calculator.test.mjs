import assert from "node:assert/strict";
import {
  calculateGuarantee,
  calculateInventory,
  summarize,
  validateGuarantee,
  validateInventory,
} from "../calculator.js";

const params = {
  cutoffDate: "2026-07-15",
  periodStart: "2026-07-01",
  annualRate: 0.08,
  dayBasis: 365,
  depositRatio: 0.2,
  tolerance: 1,
  auctionWarningDays: 7,
  transferWarningDays: 30,
  inventoryWarningDays: 45,
};

const auction = {
  id: "auction-1",
  include: true,
  businessNo: "JP001",
  companyPaidDate: "2026-07-01",
  companyPaidAmount: 50000,
  companyReturnDate: "2026-07-06",
  companyReturnAmount: 50000,
  downstreamReceivedDate: "2026-07-03",
  downstreamAmount: 20000,
  downstreamReturnDate: "2026-07-05",
  downstreamReturnAmount: 20000,
};

const auctionResult = calculateGuarantee(auction, params, "auction");
assert.equal(auctionResult.grossCapitalDays, 250000);
assert.equal(auctionResult.offsetCapitalDays, 40000);
assert.equal(auctionResult.netCapitalDays, 210000);
assert.equal(auctionResult.currentNet, 0);
assert.equal(auctionResult.status, "已闭环");
assert.ok(Math.abs(auctionResult.interest - 210000 * 0.08 / 365) < 1e-9);

const prepaymentInventory = {
  id: "inventory-1",
  include: true,
  businessNo: "CL001",
  vehicleStatus: "待售",
  purchasePrice: 100000,
  upstreamMethod: "20%定金",
  downstreamMethod: "全款",
  u1Date: "2026-07-01",
  u1Amount: 20000,
  u2Date: "2026-07-10",
  u2Amount: 80000,
  u3Date: "",
  u3Amount: null,
  d1Date: "2026-07-03",
  d1Amount: 100000,
  d2Date: "",
  d2Amount: null,
  d3Date: "",
  d3Amount: null,
};

const inventoryResult = calculateInventory(prepaymentInventory, params);
assert.equal(inventoryResult.grossCapitalDays, 780000);
assert.equal(inventoryResult.offsetCapitalDays, 740000);
assert.equal(inventoryResult.netCapitalDays, 40000);
assert.equal(inventoryResult.periodCapitalDays, 40000);
assert.equal(inventoryResult.currentNet, 0);
assert.equal(inventoryResult.status, "已由下游覆盖");
assert.ok(Math.abs(inventoryResult.interest - 40000 * 0.08 / 365) < 1e-9);

const negativeAuction = { ...auction, companyPaidAmount: -1 };
assert.ok(validateGuarantee(negativeAuction, params, "auction").some((message) => message.includes("负数")));

const negativeInventory = { ...prepaymentInventory, u1Amount: -1 };
assert.ok(validateInventory(negativeInventory, params).some((message) => message.includes("负数")));

const reversedInventory = { ...prepaymentInventory, u2Date: "2026-06-30" };
assert.ok(validateInventory(reversedInventory, params).some((message) => message.includes("发生先后")));

const summary = summarize({
  params,
  records: { auction: [auction], transfer: [], inventory: [prepaymentInventory] },
});
assert.equal(summary.status, "PASS");
assert.equal(summary.total.currentNet, 0);
assert.ok(Math.abs(summary.total.interest - (210000 + 40000) * 0.08 / 365) < 1e-9);

console.log("calculator tests: PASS");
