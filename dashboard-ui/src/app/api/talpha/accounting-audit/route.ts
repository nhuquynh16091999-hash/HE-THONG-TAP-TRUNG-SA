import { NextRequest, NextResponse } from "next/server";
import { getAccess, unauthorized, forbidden } from "@/lib/talpha/access";
import { MARKETS_PUBLIC } from "@/lib/talpha/rules";
import { isAuditing, runAudit } from "@/lib/talpha/accounting-audit/engine";
import { markHandled, readAudit } from "@/lib/talpha/accounting-audit/store";

export const dynamic = "force-dynamic";
export const maxDuration = 600;

// ═══════════════════════════════════════════════════════════════════
// AGENT KẾ TOÁN — 📒 Sổ tay quản lí → Agent kế toán (23/12/2026). Chỉ giám đốc + việc nền (API_RULES: full).
//   GET                                       — lượt soát mới nhất, lỗi nào mới / đã hết / đã đánh dấu.
//   POST { action: "run" }                    — soát ngay (nút trên màn, lịch 08:05 qua ops/deploy/accounting-audit.sh).
//   POST { action: "handled", id, handled }   — đánh dấu / bỏ dấu "đã xử lý" một lỗi.
// Agent CHỈ ĐỌC số liệu kế toán; thứ duy nhất nó ghi là sổ của chính nó và một dòng Thông báo.
// ═══════════════════════════════════════════════════════════════════

const view = async () => ({ ...(await readAudit()), running: isAuditing(), markets: MARKETS_PUBLIC.markets.map((m) => ({ code: m.code, display: m.display })) });

export async function GET() {
    try {
        return NextResponse.json(await view());
    } catch (e) {
        console.error("accounting-audit GET lỗi:", e);
        return NextResponse.json({ error: "Không đọc được sổ của Agent kế toán" }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (!a.full) return forbidden();
    const body = await req.json().catch(() => null) as { action?: string; id?: string; handled?: boolean } | null;
    try {
        if (body?.action === "run") {
            await runAudit(a.kind === "internal" ? "lịch" : a.name);
            return NextResponse.json({ ok: true, ...(await view()) });
        }
        if (body?.action === "handled" && body.id) {
            if (!(await markHandled(String(body.id), !!body.handled, a.name))) return NextResponse.json({ error: "Lượt soát mới nhất không còn lỗi này, tải lại trang" }, { status: 404 });
            return NextResponse.json({ ok: true, ...(await view()) });
        }
        return NextResponse.json({ error: "action phải là run hoặc handled" }, { status: 400 });
    } catch (e) {
        console.error("accounting-audit POST lỗi:", e);
        return NextResponse.json({ ok: false, error: "Không soát / ghi được, thử lại sau ít phút" }, { status: 500 });
    }
}
