import { NextRequest, NextResponse } from "next/server";
import { getAccess, unauthorized, forbidden } from "@/lib/talpha/access";
import { coachConfig, coachStatus, loadViews, runCoach } from "@/lib/talpha/closing-coach/engine";
import { markApplied, readCoach } from "@/lib/talpha/closing-coach/store";

export const dynamic = "force-dynamic";
export const maxDuration = 800;

// ═══════════════════════════════════════════════════════════════════
// AGENT CHỐT ĐƠN — 📒 Sổ tay quản lí → Agent chốt đơn (30/12/2026). Chỉ giám đốc + việc nền (API_RULES: full).
//   GET                                        — bản đề xuất mới nhất, phễu, ghi chú từng hội thoại, đề xuất đã áp dụng.
//   GET ?code=H…                               — chép lại MỘT hội thoại dẫn chứng (SĐT / email đã che), đọc thẳng từ kho.
//   POST { action: "run", wait? }              — đọc lại ngay. Lịch 08:20 (ops/deploy/closing-coach.sh) chờ tới khi xong;
//                                                 màn gửi wait: false rồi hỏi lại GET vài giây một lần (lượt đầu mất vài phút).
//   POST { action: "applied", id, applied }    — đánh dấu / bỏ dấu "đã áp dụng" một đề xuất.
// Agent CHỈ ĐỌC hội thoại và đơn; thứ duy nhất nó ghi là sổ của chính nó (app_documents → closing_coach).
// ═══════════════════════════════════════════════════════════════════

async function view() {
    const s = await readCoach();
    return { run: s.latest, history: s.history, notes: s.notes, applied: s.applied, ...coachStatus(), days: coachConfig().days };
}

export async function GET(req: NextRequest) {
    try {
        const code = (req.nextUrl.searchParams.get("code") || "").toUpperCase();
        if (!code) return NextResponse.json(await view());
        const v = (await loadViews()).find((x) => x.code === code);
        if (!v) return NextResponse.json({ error: "Không còn thấy hội thoại này trong kho" }, { status: 404 });
        return NextResponse.json({ code, page_name: v.page_name, transcript: v.transcript });
    } catch (e) {
        console.error("closing-coach GET lỗi:", e);
        return NextResponse.json({ error: "Không đọc được sổ của Agent chốt đơn" }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (!a.full) return forbidden();
    const body = await req.json().catch(() => null) as { action?: string; id?: string; applied?: boolean; wait?: boolean } | null;
    try {
        if (body?.action === "run") {
            const job = runCoach(a.kind === "internal" ? "lịch" : a.name);
            if (body.wait === false) job.catch((e) => console.error("closing-coach: lượt chạy lỗi:", e));
            else await job;
            return NextResponse.json({ ok: true, ...(await view()) });
        }
        if (body?.action === "applied" && body.id) {
            if (!(await markApplied(String(body.id), !!body.applied, a.name))) return NextResponse.json({ error: "Bản mới nhất không còn đề xuất này, tải lại trang" }, { status: 404 });
            return NextResponse.json({ ok: true, ...(await view()) });
        }
        return NextResponse.json({ error: "action phải là run hoặc applied" }, { status: 400 });
    } catch (e) {
        console.error("closing-coach POST lỗi:", e);
        return NextResponse.json({ ok: false, error: "Không đọc / ghi được, thử lại sau ít phút" }, { status: 500 });
    }
}
