import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { MARKETS_PUBLIC } from "@/lib/talpha/rules";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { handlingItem, handlingStatusValue, parseHandlingPatch, type HandlingItem, type HandlingRow } from "@/lib/talpha/order-handling";

export const dynamic = "force-dynamic";

// ═══════════════════════════════════════════════════════════════════
// XỬ LÝ ĐƠN — hai cột nhập tay của Sổ đơn hàng (Sỹ Anh yêu cầu 01/12/2026)
//
//   GET  ?market=AEL — { items: { <mã đơn>: { done, note, by, at } } } của MỘT nước. Đơn chưa ai đụng thì không có.
//   POST ?market=AEL — body { order_no, done?, note? }: ghi một trong hai (hoặc cả hai) cho một đơn, trả lại dòng
//                      vừa lưu. Ô nào không gửi thì giữ nguyên.
//
// Nước nằm ở ?market= (không ở body) để cửa proxy soát quyền theo nước như mọi route của Sổ đơn
// (API_RULES: tabs order-ledger, market "param") — ai thấy Sổ đơn của nước đó thì ghi được.
// Bảng order_handling (migration 0016); luật soát đầu vào ở lib/talpha/order-handling.ts.
// ═══════════════════════════════════════════════════════════════════

function marketCode(req: NextRequest): string | null {
    const code = String(req.nextUrl.searchParams.get("market") || "").toUpperCase();
    return MARKETS_PUBLIC.markets.some((m) => m.code === code) ? code : null;
}
const badMarket = () => NextResponse.json({ error: "market phải là mã một nước đã khai (TW, SG, AE…)" }, { status: 400 });

export async function GET(req: NextRequest) {
    const code = marketCode(req);
    if (!code) return badMarket();
    try {
        const rows = await query<HandlingRow>(
            `SELECT order_no, status, note, updated_by_name, updated_at FROM order_handling WHERE market = @market`,
            { market: code },
        );
        const items: Record<string, HandlingItem> = {};
        for (const r of rows) items[r.order_no] = handlingItem(r);
        return NextResponse.json({ items });
    } catch (e) {
        console.error("order-handling GET lỗi:", e);
        return NextResponse.json({ error: "Không đọc được cột xử lý đơn" }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const code = marketCode(req);
    if (!code) return badMarket();
    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: "Body không phải JSON" }, { status: 400 });
    }
    const parsed = parseHandlingPatch(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const { order_no, done, note } = parsed.patch;
    try {
        // Một câu: chưa có dòng thì thêm, có rồi thì chỉ đổi ô được gửi lên (ô không gửi = null → giữ nguyên).
        const rows = await query<HandlingRow>(
            `INSERT INTO order_handling (market, order_no, status, note, updated_by, updated_by_name)
             VALUES (@market, @order_no, COALESCE(@status::text, ''), COALESCE(@note::text, ''), @by, @by_name)
             ON CONFLICT (market, order_no) DO UPDATE SET
                 status = COALESCE(@status::text, order_handling.status),
                 note = COALESCE(@note::text, order_handling.note),
                 updated_by = @by, updated_by_name = @by_name, updated_at = now()
             RETURNING order_no, status, note, updated_by_name, updated_at`,
            { market: code, order_no, status: handlingStatusValue(done), note: note ?? null, by: a.id, by_name: a.name },
        );
        return NextResponse.json({ ok: true, order_no, item: handlingItem(rows[0]) });
    } catch (e) {
        console.error("order-handling POST lỗi:", e);
        return NextResponse.json({ error: "Không lưu được — thử lại" }, { status: 500 });
    }
}
