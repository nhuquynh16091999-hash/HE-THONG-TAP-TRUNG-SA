// ═══════════════════════════════════════════════════════════════════
// Trạng thái cập nhật số cho NGƯỜI DÙNG (15/11/2026): đang kéo số không, kéo xong lúc nào, vòng báo
// cáo gần nhất ra sao, TKQC / shop nào đọc lỗi, yêu cầu "Cập nhật ngay" tới đâu.
//
// Nguồn: job_runs + refresh_requests (migration 0001 — sync/core/job_log.py) và sync_health (vòng báo cáo
// ghi — daily_guarded.sh). Ai ghi job_runs: bản Docker ghi MỌI lượt (ops/docker/scheduler.py); máy chủ VPS
// chỉ ghi lượt "Cập nhật ngay" (ops/deploy/refresh_request.py, 28/11/2026) — lượt mỗi giờ của systemd không
// ghi, nên giờ kéo số lấy cái MỚI HƠN giữa job_runs và sale_order.sync_time.
//
// 28/11/2026 — hai lỗi trên máy chủ VPS từ lúc chuyển Postgres (16/11), cùng một gốc: bảng job_runs chép từ
// bản Docker sang còn 19 dòng cũ. (1) "Kéo đơn + chi tiêu lần cuối" đứng ở 21:01 ngày 16/11 dù sync vẫn chạy
// mỗi giờ. (2) Dashboard tưởng máy có lịch nhận lệnh, nhận yêu cầu "Cập nhật ngay" mà không ai chạy — nút
// quay "Đang cập nhật…" tới 6 tiếng. Nay máy chủ có người nhận lệnh; và yêu cầu chờ quá UNCLAIMED_MINUTES
// phút không ai nhận thì đóng lại, báo rõ, không quay mãi.
// ═══════════════════════════════════════════════════════════════════
import { query } from "@/lib/db";
import { TIKTOK_PREFIX } from "@/lib/talpha/ad-platform";

/** Tên TKQC / shop đọc lỗi trong vòng chạy — daily_guarded.sh đặt đầu `detail` theo nhãn
 *  "TKQC_LOI=a; b || SHOP_LOI=… || MAT_QUYEN=… || TKQC_BO_QUA=…". Không có nhãn = không mục nào lỗi.
 *  bo_qua (28/10/2026): TK đọc lỗi mà vẫn còn TK khác đọc được — sync bỏ qua, vòng vẫn OK. */
export function parseFetchErrors(detail: unknown) {
    const s = String(detail || "");
    const listFor = (label: string) => {
        const m = new RegExp(`${label}=([^|]*)`).exec(s);
        return m ? m[1].split(";").map((x) => x.trim()).filter(Boolean) : [];
    };
    return { tkqc: listFor("TKQC_LOI"), shops: listFor("SHOP_LOI"), mat_quyen: listFor("MAT_QUYEN"), bo_qua: listFor("TKQC_BO_QUA") };
}

export type JobRun = { job: string; started_at: string; triggered_by: string | null };
export type YeuCau = {
    id: number; status: "pending" | "running" | "ok" | "failed"; requested_by: string | null;
    requested_at: string; started_at: string | null; finished_at: string | null;
    /** Hỏng vì KHÔNG máy nào nhận lệnh (chưa từng bắt đầu) — khác với lượt chạy rồi lỗi. */
    khong_nhan?: boolean;
};
/** Yêu cầu "Cập nhật ngay" chờ quá chừng này phút mà chưa ai nhận = không có người nhận lệnh. Người nhận
 *  hỏi 15–20 giây một lần và nhận ngay cả khi lượt mỗi giờ đang chạy, nên chờ lâu hơn là lịch không chạy. */
export const UNCLAIMED_MINUTES = 3;
/** Lượt kéo số mỗi giờ của máy chủ VPS không ghi job_runs: sale_order mới hơn job_runs chừng này thì tin sale_order. */
const NEWER_BY_MS = 5 * 60_000;
const toMs = (x: unknown) => (x ? new Date(x as string).getTime() : 0);
export type RefreshStatus = {
    /** Việc đang chạy (kéo số "sync", dựng báo cáo "bao_cao"…). */
    dang_chay: JobRun[];
    /** Yêu cầu "Cập nhật ngay" gần nhất trong 6 giờ. */
    yeu_cau: YeuCau | null;
    /** Lần kéo số gần nhất đã xong (ok hoặc hỏng). */
    lan_keo_cuoi: { luc: string; ok: boolean; ai: string | null; loi: string | null } | null;
    /** Lần kéo số THÀNH CÔNG gần nhất — số trên màn hình mới tới lúc này. */
    lan_keo_ok: string | null;
    /** Vòng dựng báo cáo gần nhất (Tổng quan, P&L, Marketing đọc số của vòng này). */
    bao_cao: { luc: string; ok: boolean; loi: ReturnType<typeof parseFetchErrors> } | null;
    /** Lần gần nhất đọc số TikTok Ads từ màn hình (không đi cùng lượt kéo mỗi giờ). */
    tiktok_luc: string | null;
    /** Máy có lịch Docker ghi sổ + nhận nút "Cập nhật ngay" không. */
    co_lich: boolean;
};

const isMissingTable = (e: unknown) => (e as { code?: string })?.code === "42P01";

async function tryOr<T>(run: () => Promise<T>, fallback: T): Promise<T> {
    try { return await run(); } catch (e) { if (isMissingTable(e)) return fallback; throw e; }
}

export async function getRefreshStatus(): Promise<RefreshStatus> {
    // Yêu cầu không ai nhận: đóng lại (hỏng, chưa từng bắt đầu) để nút thôi quay và người dùng bấm lại được.
    await tryOr(() => query(
        `UPDATE refresh_requests SET status = 'failed', finished_at = now()
         WHERE status = 'pending' AND requested_at < now() - interval '${UNCLAIMED_MINUTES} minutes'`), []);
    const [running, lastSync, lastOk, yc, bc, coLich, tt] = await Promise.all([
        tryOr(() => query<JobRun>(
            `SELECT job, started_at, triggered_by FROM job_runs
             WHERE status = 'running' AND started_at > now() - interval '3 hours' ORDER BY started_at`), []),
        tryOr(() => query<{ finished_at: string; status: string; triggered_by: string | null; output_tail: string | null }>(
            `SELECT finished_at, status, triggered_by, output_tail FROM job_runs
             WHERE job = 'sync' AND status <> 'running' ORDER BY started_at DESC LIMIT 1`), []),
        tryOr(() => query<{ luc: string | null }>(
            // GREATEST bỏ qua NULL: lấy cái mới hơn giữa sổ lượt chạy và giờ kéo đơn thật (xem đầu file).
            `SELECT GREATEST(
                 (SELECT max(finished_at) FROM job_runs WHERE job = 'sync' AND status = 'ok'),
                 -- sync_time là chữ ISO giờ UTC ('2026-11-15T03:06:29.6') — ép kiểu rồi mới gắn múi giờ.
                 (SELECT max(sync_time)::timestamp AT TIME ZONE 'UTC' FROM sale_order)) AS luc`), []),
        tryOr(() => query<YeuCau>(
            `SELECT id, status, requested_by, requested_at, started_at, finished_at FROM refresh_requests
             WHERE requested_at > now() - interval '6 hours' ORDER BY id DESC LIMIT 1`), []),
        tryOr(() => query<{ ts: string; ok: boolean; detail: string | null }>(
            "SELECT ts, ok, detail FROM sync_health ORDER BY ts DESC LIMIT 1"), []),
        tryOr(() => query<{ co: boolean }>("SELECT EXISTS (SELECT 1 FROM job_runs) AS co"), []),
        tryOr(() => query<{ luc: string | null }>(
            "SELECT max(sync_time)::timestamp AT TIME ZONE 'UTC' AS luc FROM fb_ads_all WHERE account_name LIKE @p",
            { p: `${TIKTOK_PREFIX}%` }), []),
    ]);
    const c = lastSync[0];
    const realLastSync = lastOk[0]?.luc ?? null;
    // Sổ lượt chạy cũ hơn lần kéo đơn thật → lượt gần nhất là lượt mỗi giờ của systemd (không ghi sổ).
    const ledgerIsStale = !!realLastSync && (!c || toMs(realLastSync) - toMs(c.finished_at) > NEWER_BY_MS);
    const request = yc[0] ? { ...yc[0], khong_nhan: yc[0].status === "failed" && !yc[0].started_at } : null;
    return {
        dang_chay: running,
        yeu_cau: request,
        lan_keo_cuoi: ledgerIsStale ? { luc: realLastSync as string, ok: true, ai: "lịch", loi: null } : c ? {
            luc: c.finished_at, ok: c.status === "ok", ai: c.triggered_by,
            // Lượt hỏng: vài dòng log cuối để người xem biết vì sao (vd token Meta chết).
            loi: c.status === "ok" ? null : (c.output_tail || "").trim().split("\n").slice(-4).join("\n") || null,
        } : null,
        lan_keo_ok: realLastSync,
        bao_cao: bc[0] ? { luc: bc[0].ts, ok: !!bc[0].ok, loi: parseFetchErrors(bc[0].detail) } : null,
        tiktok_luc: tt[0]?.luc ?? null,
        co_lich: !!coLich[0]?.co,
    };
}
