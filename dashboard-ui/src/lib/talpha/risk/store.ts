// Sổ cảnh báo trong Postgres (bảng risk_alerts · risk_alert_runs, migration 0019).
import { query, withTransaction } from "@/lib/db";
import type { Finding } from "./types";
import { keysToResolve, planUpsert, type ExistingAlert } from "./reconcile";

export type AlertRow = {
    key: string; agent: string; severity: string; market: string | null;
    title: string; detail: string; action: string; tab: string | null; tab_query: string | null; money_vnd: number | null;
    status: string; first_seen_at: string; last_seen_at: string; resolved_at: string | null; seen_count: number;
    ack_at: string | null; ack_by_name: string | null; ack_note: string;
};
const COLUMNS = `key, agent, severity, market, title, detail, action, tab, tab_query, money_vnd, status,
    first_seen_at, last_seen_at, resolved_at, seen_count, ack_at, ack_by_name, ack_note`;

/** Ghi kết quả một lượt quét trong MỘT transaction. Trả số cảnh báo mới mở và số tự đóng. */
export async function saveScan(findings: Finding[], completeAgentIds: string[]): Promise<{ opened: number; resolved: number; open: number }> {
    return withTransaction(async (q) => {
        const existing = await q<ExistingAlert & { agent: string }>(`SELECT key, agent, status, severity, ack_at FROM risk_alerts FOR UPDATE`);
        const byKey = new Map(existing.map((r) => [r.key, r]));
        let opened = 0;
        for (const f of findings) {
            const plan = planUpsert(byKey.get(f.key), f.severity);
            if (plan.reopen) opened++;
            await q(`
                INSERT INTO risk_alerts (key, agent, severity, market, title, detail, action, tab, tab_query, money_vnd)
                VALUES (@key, @agent, @severity, @market, @title, @detail, @action, @tab, @tab_query, @money_vnd)
                ON CONFLICT (key) DO UPDATE SET
                    agent = EXCLUDED.agent, severity = EXCLUDED.severity, market = EXCLUDED.market, title = EXCLUDED.title,
                    detail = EXCLUDED.detail, action = EXCLUDED.action, tab = EXCLUDED.tab, tab_query = EXCLUDED.tab_query,
                    money_vnd = EXCLUDED.money_vnd, status = 'open', resolved_at = NULL, last_seen_at = now(),
                    first_seen_at = CASE WHEN @reopen::boolean THEN now() ELSE risk_alerts.first_seen_at END,
                    seen_count = CASE WHEN @reopen::boolean THEN 1 ELSE risk_alerts.seen_count + 1 END,
                    ack_at = CASE WHEN @clear_ack::boolean THEN NULL ELSE risk_alerts.ack_at END,
                    ack_by = CASE WHEN @clear_ack::boolean THEN NULL ELSE risk_alerts.ack_by END,
                    ack_by_name = CASE WHEN @clear_ack::boolean THEN NULL ELSE risk_alerts.ack_by_name END,
                    ack_note = CASE WHEN @clear_ack::boolean THEN '' ELSE risk_alerts.ack_note END`,
                {
                    key: f.key, agent: f.agent, severity: f.severity, market: f.market, title: f.title, detail: f.detail, action: f.action,
                    tab: f.tab ?? null, tab_query: f.tab_query ?? null,
                    money_vnd: f.money_vnd != null && Number.isFinite(f.money_vnd) ? Math.round(f.money_vnd) : null,
                    reopen: plan.reopen, clear_ack: plan.clear_ack,
                });
        }
        const found = new Set(findings.map((f) => f.key));
        const toResolve = keysToResolve(existing.filter((r) => r.status === "open"), found, completeAgentIds);
        if (toResolve.length) {
            await q(`UPDATE risk_alerts SET status = 'resolved', resolved_at = now() WHERE key = ANY(@keys)`, { keys: toResolve });
        }
        const [{ n }] = await q<{ n: number }>(`SELECT COUNT(*) AS n FROM risk_alerts WHERE status = 'open'`);
        return { opened, resolved: toResolve.length, open: Number(n) };
    });
}

/** Cảnh báo đang mở + cảnh báo đã tự đóng trong `resolvedDays` ngày gần đây. */
export async function listAlerts(resolvedDays = 7): Promise<AlertRow[]> {
    return query<AlertRow>(`
        SELECT ${COLUMNS} FROM risk_alerts
        WHERE status = 'open' OR resolved_at >= now() - make_interval(days => @days::int)
        ORDER BY last_seen_at DESC`, { days: resolvedDays });
}

export async function countOpen(): Promise<{ critical: number; warning: number; info: number; unacked: number }> {
    const rows = await query<{ severity: string; n: number; unacked: number }>(`
        SELECT severity, COUNT(*) AS n, COUNT(*) FILTER (WHERE ack_at IS NULL) AS unacked
        FROM risk_alerts WHERE status = 'open' GROUP BY 1`);
    const out = { critical: 0, warning: 0, info: 0, unacked: 0 };
    for (const r of rows) {
        if (r.severity === "critical" || r.severity === "warning" || r.severity === "info") out[r.severity] = Number(r.n);
        // Chấm đỏ trên menu chỉ đếm việc CẦN LÀM chưa ai nhận: bỏ mức "Theo dõi".
        if (r.severity !== "info") out.unacked += Number(r.unacked);
    }
    return out;
}

/** Bấm "Đã nắm" / bỏ dấu. Trả dòng sau khi ghi; null = không có cảnh báo đang mở với khoá đó. */
export async function setAck(key: string, ack: boolean, by: { id: string | null; name: string }, note: string): Promise<AlertRow | null> {
    const rows = await query<AlertRow>(`
        UPDATE risk_alerts SET
            ack_at = CASE WHEN @ack::boolean THEN now() ELSE NULL END,
            ack_by = CASE WHEN @ack::boolean THEN @by_id ELSE NULL END,
            ack_by_name = CASE WHEN @ack::boolean THEN @by_name ELSE NULL END,
            ack_note = CASE WHEN @ack::boolean THEN @note ELSE '' END
        WHERE key = @key AND status = 'open'
        RETURNING ${COLUMNS}`, { key, ack, by_id: by.id, by_name: by.name, note });
    return rows[0] || null;
}

export type RunRow = { id: number; started_at: string; finished_at: string | null; triggered_by: string; ok: boolean | null; summary: any };

export async function startRun(triggeredBy: string): Promise<number> {
    const [r] = await query<{ id: number }>(`INSERT INTO risk_alert_runs (triggered_by) VALUES (@by) RETURNING id`, { by: triggeredBy });
    return Number(r.id);
}
export async function finishRun(id: number, ok: boolean, summary: unknown): Promise<void> {
    await query(`UPDATE risk_alert_runs SET finished_at = now(), ok = @ok, summary = @summary::jsonb WHERE id = @id`,
        { id, ok, summary: JSON.stringify(summary) });
    // Nhật ký chỉ giữ 30 ngày (quét mỗi giờ ≈ 720 dòng) — dòng cũ không ai đọc.
    await query(`DELETE FROM risk_alert_runs WHERE started_at < now() - interval '30 days'`);
}
export async function lastRun(): Promise<RunRow | null> {
    const rows = await query<RunRow>(`SELECT id, started_at, finished_at, triggered_by, ok, summary FROM risk_alert_runs ORDER BY id DESC LIMIT 1`);
    return rows[0] || null;
}
/** Lượt đang chạy dở (chưa quá 10 phút — quá thì coi như tiến trình đã chết giữa chừng). */
export async function runningRun(): Promise<RunRow | null> {
    const rows = await query<RunRow>(`
        SELECT id, started_at, finished_at, triggered_by, ok, summary FROM risk_alert_runs
        WHERE finished_at IS NULL AND started_at > now() - interval '10 minutes' ORDER BY id DESC LIMIT 1`);
    return rows[0] || null;
}

/** Một agent ngoài lượt quét (EXTERNAL_AGENTS) giữ đúng MỘT dòng ở Thông báo: có việc thì mở / cập nhật, null thì đóng.
 *  "Đã nắm" chỉ mất khi câu tiêu đề đổi (số lỗi tăng / giảm) hoặc dòng vừa mở lại. */
export async function publishExternal(
    agent: string, alert: { key: string; severity: Finding["severity"]; title: string; detail: string; action: string; tab?: string } | null,
): Promise<void> {
    if (!alert) {
        await query(`UPDATE risk_alerts SET status = 'resolved', resolved_at = now() WHERE agent = @agent AND status = 'open'`, { agent });
        return;
    }
    await query(`
        INSERT INTO risk_alerts (key, agent, severity, market, title, detail, action, tab)
        VALUES (@key, @agent, @severity, NULL, @title, @detail, @action, @tab)
        ON CONFLICT (key) DO UPDATE SET
            severity = EXCLUDED.severity, title = EXCLUDED.title, detail = EXCLUDED.detail, action = EXCLUDED.action, tab = EXCLUDED.tab,
            last_seen_at = now(), resolved_at = NULL, status = 'open',
            first_seen_at = CASE WHEN risk_alerts.status <> 'open' THEN now() ELSE risk_alerts.first_seen_at END,
            seen_count = CASE WHEN risk_alerts.status <> 'open' THEN 1 ELSE risk_alerts.seen_count + 1 END,
            ack_at = CASE WHEN risk_alerts.status <> 'open' OR risk_alerts.title <> EXCLUDED.title THEN NULL ELSE risk_alerts.ack_at END,
            ack_by = CASE WHEN risk_alerts.status <> 'open' OR risk_alerts.title <> EXCLUDED.title THEN NULL ELSE risk_alerts.ack_by END,
            ack_by_name = CASE WHEN risk_alerts.status <> 'open' OR risk_alerts.title <> EXCLUDED.title THEN NULL ELSE risk_alerts.ack_by_name END,
            ack_note = CASE WHEN risk_alerts.status <> 'open' OR risk_alerts.title <> EXCLUDED.title THEN '' ELSE risk_alerts.ack_note END`,
        { agent, ...alert, tab: alert.tab ?? null });
}
