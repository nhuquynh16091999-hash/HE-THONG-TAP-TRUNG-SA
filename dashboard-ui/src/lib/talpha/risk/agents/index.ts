import type { AgentContext, AgentId, Finding, Sources } from "../types";
import type { RiskConfig } from "../config";
import { systemAgent } from "./system";
import { adsAgent } from "./ads";
import { ordersAgent } from "./orders";
import { deliveryAgent } from "./delivery";
import { codAgent } from "./cod";
import { inventoryAgent } from "./inventory";
import { profitAgent } from "./profit";

export type AgentFn = (src: Sources, cfg: RiskConfig, ctx: AgentContext) => Finding[];

/** Mỗi agent + các nguồn nó ĐỌC (tiền tố khoá ở sources.ts — "ledger_" = sổ đơn của mọi nước). */
export const AGENTS: { id: AgentId; run: AgentFn; reads: string[] }[] = [
    { id: "system", run: systemAgent, reads: ["sync", "refresh", "adAccounts", "people", "ledger_"] },
    { id: "ads", run: adsAgent, reads: ["sheet7", "sheetPrev7", "pnl7", "adsAlerts", "delivery7_"] },
    { id: "orders", run: ordersAgent, reads: ["ledger_"] },
    { id: "delivery", run: deliveryAgent, reads: ["ledger_", "pnl7", "delivery_"] },
    { id: "cod", run: codAgent, reads: ["ledger_TW", "cod_"] },
    { id: "inventory", run: inventoryAgent, reads: ["inventory"] },
    { id: "profit", run: profitAgent, reads: ["income", "targets", "sheetMonth", "pnl7"] },
];
