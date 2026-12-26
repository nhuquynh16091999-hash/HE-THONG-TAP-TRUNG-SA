import { NextRequest, NextResponse } from "next/server";
import { getAccess, unauthorized, forbidden } from "@/lib/talpha/access";
import { MARKETS_PUBLIC } from "@/lib/talpha/rules";
import { runScan } from "@/lib/talpha/risk/engine";
import { countOpen, lastRun, listAlerts, runningRun, setAck } from "@/lib/talpha/risk/store";
import { AGENT_LABEL, AGENT_ORDER, EXTERNAL_AGENTS } from "@/lib/talpha/risk/types";

export const dynamic = "force-dynamic";
// Một lượt quét gọi ~40 route của dashboard, 2 route một lúc — chậm nhất vài phút khi máy chủ đang bận.
export const maxDuration = 600;

// ═══════════════════════════════════════════════════════════════════
// CẢNH BÁO RỦI RO — mục 🔔 Thông báo (Sỹ Anh yêu cầu 22/12/2026). Chỉ giám đốc + việc nền (API_RULES: full).
//
//   GET            — cảnh báo đang mở + đã tự đóng 7 ngày gần đây, lượt quét gần nhất, danh mục agent / nước.
//   GET  ?count=1  — chỉ số đếm cho chấm đỏ trên menu (nhẹ, shell hỏi mỗi 5 phút).
//   POST { action: "scan" }                       — quét ngay (nút "Quét ngay", và lịch mỗi giờ qua ops/deploy/risk-scan.sh).
//   POST { action: "ack" | "unack", key, note? }  — "Đã nắm" / bỏ dấu một cảnh báo đang mở.
//
// Agent + ngưỡng: lib/talpha/risk/ (hàm thuần, test tests/risk-alerts.test.cjs); sổ: bảng risk_alerts (migration 0019).
// ═══════════════════════════════════════════════════════════════════

export async function GET(req: NextRequest) {
    try {
        if (req.nextUrl.searchParams.get("count")) return NextResponse.json(await countOpen());
        const [alerts, last, running, counts] = await Promise.all([listAlerts(7), lastRun(), runningRun(), countOpen()]);
        return NextResponse.json({
            alerts, counts,
            last_run: last ? { started_at: last.started_at, finished_at: last.finished_at, ok: last.ok, triggered_by: last.triggered_by, summary: last.summary } : null,
            scanning: !!running,
            agents: [...AGENT_ORDER.map((id) => ({ id, label: AGENT_LABEL[id] })), ...EXTERNAL_AGENTS],
            markets: MARKETS_PUBLIC.markets.map((m) => ({ code: m.code, display: m.display })),
        });
    } catch (e: any) {
        // Chưa chạy migration 0019 → nói rõ thay vì lỗi trắng.
        if (e?.code === "42P01") return NextResponse.json({ error: "Chưa có bảng risk_alerts — chạy migration 0019 trước" }, { status: 500 });
        console.error("risk-alerts GET lỗi:", e);
        return NextResponse.json({ error: "Không đọc được sổ cảnh báo" }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (!a.full) return forbidden();
    let body: any;
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: "Body không phải JSON" }, { status: 400 });
    }
    const action = String(body?.action || "");
    try {
        if (action === "scan") {
            const summary = await runScan(a.kind === "internal" ? "lịch" : a.name);
            return NextResponse.json(summary, { status: summary.ok || summary.skipped ? 200 : 500 });
        }
        if (action === "ack" || action === "unack") {
            const key = String(body?.key || "");
            if (!key) return NextResponse.json({ error: "Thiếu key" }, { status: 400 });
            if (a.kind !== "user" && a.kind !== "public") return forbidden("Chỉ người đăng nhập mới đánh dấu được");
            const note = String(body?.note || "").trim().slice(0, 500);
            const row = await setAck(key, action === "ack", { id: a.id, name: a.name }, note);
            if (!row) return NextResponse.json({ error: "Cảnh báo này đã tự đóng — tải lại danh sách" }, { status: 404 });
            return NextResponse.json({ alert: row, counts: await countOpen() });
        }
        return NextResponse.json({ error: "action phải là scan, ack hoặc unack" }, { status: 400 });
    } catch (e) {
        console.error("risk-alerts POST lỗi:", e);
        return NextResponse.json({ error: "Không ghi được sổ cảnh báo" }, { status: 500 });
    }
}
