// MỘT LƯỢT QUÉT: gọi các route của chính dashboard (đúng JSON các màn đang hiện) → chạy agent → ghi sổ.
//
// Gọi qua HTTP nội bộ với chìa nội bộ (như bot Telegram), không import thẳng phần dựng của từng route: route nào cũng
// đã có luật riêng về nguồn, bộ đệm, lỗi — đi vòng là sớm muộn cảnh báo nói một số, màn hình hiện một số.
// Gọi 2 route một lúc: máy chủ 1 CPU, pool Postgres 10 kết nối — gọi cả 40 route cùng lúc là các màn khác chờ kết nối
// tới hết hạn 15 giây (đo 22/12/2026).
import { RULES, MARKETS_PUBLIC } from "@/lib/talpha/rules";
import { INTERNAL_HEADER, internalToken } from "@/lib/talpha/internal-token";
import { todayVn } from "@/lib/talpha/order-ledger";
import { resolveRiskConfig } from "./config";
import { sourcePaths } from "./sources-plan";
import { completeAgents, runAgents } from "./run";
import { finishRun, runningRun, saveScan, startRun } from "./store";
import type { MarketRef, Source, Sources } from "./types";

const CONCURRENCY = 2;
const TIMEOUT_MS = 120_000;

const baseUrl = () => process.env.INTERNAL_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;

async function fetchSource(path: string): Promise<Source> {
    try {
        const r = await fetch(`${baseUrl()}/api/talpha/${path}`, {
            headers: { [INTERNAL_HEADER]: internalToken() }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const body = await r.json().catch(() => null);
        const error = body && typeof body === "object" && typeof body.error === "string" ? body.error : null;
        return { ok: r.status === 200 && body != null && !error, status: r.status, path, body, error: error || (body == null ? "không phải JSON" : null) };
    } catch (e) {
        return { ok: false, status: 0, path, body: null, error: String((e as Error)?.message || e).slice(0, 200) };
    }
}

export function loadSources(today: string, markets: MarketRef[], only?: string[]): Promise<Sources> {
    // `only` — chỉ đọc các khoá nguồn này (Quân sư cần một tập con, lib/talpha/advisor/engine.ts).
    return fetchPaths(Object.fromEntries(Object.entries(sourcePaths(today, markets)).filter(([k]) => !only || only.includes(k))));
}

/** Gọi một nhóm route của dashboard, 2 route một lúc. Agent kế toán dùng danh sách đường dẫn riêng (accounting-audit/). */
export async function fetchPaths(paths: Record<string, string>): Promise<Sources> {
    const queue = Object.entries(paths);
    const out: Sources = {};
    const worker = async () => {
        for (;;) {
            const item = queue.shift();
            if (!item) return;
            out[item[0]] = await fetchSource(item[1]);
        }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    return out;
}

export const activeMarkets = (): MarketRef[] =>
    MARKETS_PUBLIC.markets.filter((m) => m.status === "active").map((m) => ({ code: m.code, display: m.display }));

let inFlight: Promise<ScanSummary> | null = null;
export type ScanSummary = {
    ok: boolean; skipped?: string; ms: number; open: number; opened: number; resolved: number; found: number;
    sources: number; sources_failed: string[]; agents: ReturnType<typeof runAgents>["agents"];
};

/** Quét một lượt. Đang có lượt chạy (trong tiến trình này hoặc tiến trình khác) thì trả luôn, không quét chồng. */
export function runScan(triggeredBy: string): Promise<ScanSummary> {
    if (inFlight) return inFlight;
    inFlight = scan(triggeredBy).finally(() => { inFlight = null; });
    return inFlight;
}

async function scan(triggeredBy: string): Promise<ScanSummary> {
    const t0 = Date.now();
    const empty = { open: 0, opened: 0, resolved: 0, found: 0, sources: 0, sources_failed: [], agents: [] };
    if (await runningRun()) return { ok: false, skipped: "Đang có một lượt quét khác chạy", ms: 0, ...empty };
    const runId = await startRun(triggeredBy);
    try {
        const today = todayVn();
        const markets = activeMarkets();
        const sources = await loadSources(today, markets);
        const cfg = resolveRiskConfig((RULES as unknown as { risk_alerts?: unknown }).risk_alerts);
        const { findings, agents } = runAgents(sources, cfg, { today, now: Date.now(), markets });
        const saved = await saveScan(findings, completeAgents(agents));
        const summary: ScanSummary = {
            ok: true, ms: Date.now() - t0, ...saved, found: findings.length, sources: Object.keys(sources).length,
            sources_failed: Object.entries(sources).filter(([, s]) => !s?.ok).map(([k]) => k), agents,
        };
        await finishRun(runId, true, summary);
        return summary;
    } catch (e) {
        const error = String((e as Error)?.message || e).slice(0, 300);
        console.error("risk-alerts: lượt quét hỏng:", e);
        await finishRun(runId, false, { error }).catch(() => {});
        return { ok: false, skipped: error, ms: Date.now() - t0, ...empty };
    }
}
