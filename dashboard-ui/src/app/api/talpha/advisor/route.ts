import { NextRequest, NextResponse } from "next/server";
import { getAccess, unauthorized, forbidden } from "@/lib/talpha/access";
import { MARKETS_PUBLIC } from "@/lib/talpha/rules";
import { generateBrief, isGenerating } from "@/lib/talpha/advisor/engine";
import { briefDates, briefDigest, latestBrief, setTaskDone, type BriefRow } from "@/lib/talpha/advisor/store";
import { checkBrief, type BriefCheck } from "@/lib/talpha/advisor/verify";

export const dynamic = "force-dynamic";
// Một lượt lập: đọc ~15 route của dashboard (2 route một lúc) rồi chờ AI suy nghĩ — có khi vài phút.
export const maxDuration = 600;

// ═══════════════════════════════════════════════════════════════════
// QUÂN SƯ AI — mục 📒 Sổ tay quản lí → Quân sư AI (Sỹ Anh yêu cầu 22/12/2026). Chỉ giám đốc + việc nền (API_RULES: full).
//
//   GET [?date=YYYY-MM-DD]                          — bản tham mưu mới nhất (của ngày đó) + các ngày đã có bản.
//   POST { action: "generate" }                     — lập bản mới (nút "Lập lại", lịch mỗi sáng qua ops/deploy/advisor-brief.sh).
//   POST { action: "task", id, task_id, done }      — tích / bỏ tích một việc.
//
// Bản nào trả ra cũng kèm `check` = kết quả SOÁT SỐ (verify.ts): con số AI viết mà không có trong bản tóm số đã đưa cho nó,
// hoặc bị gắn kỳ khác. Soát lúc ĐỌC, không lưu — bản cũ cũng được soát. Bản dự phòng dựng bằng luật thì không soát (`check: null`).
//
// Gom số + lời nhắc + làm sạch + soát số: lib/talpha/advisor/ (digest.ts, brief.ts, verify.ts thuần — test tests/advisor.test.cjs).
// ═══════════════════════════════════════════════════════════════════

async function withCheck(brief: BriefRow | null): Promise<(BriefRow & { check: BriefCheck | null }) | null> {
    if (!brief) return null;
    let check: BriefCheck | null = null;
    try {
        const digest = brief.source === "ai" ? await briefDigest(brief.id) : null;
        if (digest) check = checkBrief(brief.content, digest);
    } catch (e) {
        console.error("advisor: không soát được số của bản", brief.id, e);      // soát hỏng thì vẫn trả bản, chỉ không có dấu
    }
    return { ...brief, check };
}

const meta = async () => ({
    dates: await briefDates(), generating: isGenerating(),
    markets: MARKETS_PUBLIC.markets.map((m) => ({ code: m.code, display: m.display })),
});

export async function GET(req: NextRequest) {
    try {
        const date = req.nextUrl.searchParams.get("date");
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "date phải dạng YYYY-MM-DD" }, { status: 400 });
        return NextResponse.json({ brief: await withCheck(await latestBrief(date)), ...(await meta()) });
    } catch (e: any) {
        if (e?.code === "42P01") return NextResponse.json({ error: "Chưa có bảng advisor_briefs — chạy migration 0020 trước" }, { status: 500 });
        console.error("advisor GET lỗi:", e);
        return NextResponse.json({ error: "Không đọc được sổ bản tham mưu" }, { status: 500 });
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
        if (action === "generate") {
            const brief = await withCheck(await generateBrief(a.kind === "internal" ? "lịch" : a.name));
            return NextResponse.json({ ok: true, brief, ...(await meta()) });
        }
        if (action === "task") {
            const id = Number(body?.id), taskId = String(body?.task_id || "");
            if (!Number.isInteger(id) || !/^v\d{1,2}$/.test(taskId)) return NextResponse.json({ error: "Thiếu id / task_id" }, { status: 400 });
            const brief = await withCheck(await setTaskDone(id, taskId, !!body?.done, a.name));
            if (!brief) return NextResponse.json({ error: "Không có bản tham mưu này — tải lại trang" }, { status: 404 });
            return NextResponse.json({ brief });
        }
        return NextResponse.json({ error: "action phải là generate hoặc task" }, { status: 400 });
    } catch (e) {
        console.error("advisor POST lỗi:", e);
        return NextResponse.json({ ok: false, error: "Không lập / ghi được bản tham mưu" }, { status: 500 });
    }
}
