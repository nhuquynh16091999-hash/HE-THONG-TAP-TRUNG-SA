import { NextRequest, NextResponse } from "next/server";
import { getAccess } from "@/lib/talpha/access";
import { SHOP2MKT } from "@/lib/talpha/rules";
import { enqueueZaloRequest, getZaloOverview } from "@/lib/talpha/zalo-bot";
import { parseZaloRequest } from "@/lib/talpha/zalo-bot-rules";

export const dynamic = "force-dynamic";

// Bot báo cáo điều khiển từ trang — /admin → Khoá kết nối → Telegram (bản Zalo 16/11/2026; Telegram 30/11/2026, đường
// dẫn giữ tên cũ). Chỉ giám đốc (API_RULES full).
//
//   GET   → trạng thái bot (kết nối chưa, bot nào, nhóm bot đang ở, nhóm chung + nhóm từng nước đang nhận tin) + yêu cầu gần đây
//   POST  {action, payload} → ghi yêu cầu cho bot: pair (kết nối lại bằng token đang lưu) · refresh_groups ·
//         set_group {market, group_id} · send_test {market}. Bot (ops/zalo-alerts/bot_control.js) nhặt trong vài giây.
//         market = "ALL" (01/12/2026): NHÓM CHUNG nhận báo cáo của mọi thị trường (tin ngày 08:30, sửa mỗi giờ).
//         market = "MOC" (10/12/2026): NHÓM TIN THEO MỐC — nhóm thứ hai, mỗi ngày 3 tin mới 08:00 · 13:30 · 22:00; send_test
//         của nhóm này gửi luôn một tin báo cáo thật. Trang chỉ dùng hai mã này.

export async function GET() {
    return NextResponse.json(await getZaloOverview(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
    // Chỉ nhận JSON: trang lạ không gửi được JSON kèm cookie đăng nhập mà không qua bước hỏi trước.
    if (!(req.headers.get("content-type") || "").includes("application/json")) {
        return NextResponse.json({ error: "Chỉ nhận JSON" }, { status: 415 });
    }
    const a = await getAccess(req);
    if (!a || !a.admin || a.kind === "internal") return NextResponse.json({ error: "Không có quyền điều khiển bot" }, { status: 403 });

    const overview = await getZaloOverview();
    // Bot không chạy thì KHÔNG xếp yêu cầu: để dồn lại là lúc bot bật lên nó gửi tin thử / đổi nhóm bất ngờ.
    if (!overview.online) {
        return NextResponse.json({
            error: "Bot báo cáo chưa chạy trên máy chủ — bật bot rồi bấm lại (pm2: talpha-zalo-alerts · Docker: docker compose --profile zalo up -d zalo).",
            ...overview,
        }, { status: 409 });
    }
    const markets = overview.status?.markets?.length ? overview.status.markets : Object.keys(SHOP2MKT);
    const parsed = parseZaloRequest(await req.json().catch(() => null), markets);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const actor = a.email || a.name || "?";
    const { id, duplicate } = await enqueueZaloRequest(parsed, actor);
    console.log(`[zalo] ${actor} yêu cầu ${parsed.action} ${JSON.stringify(parsed.payload)} (#${id}${duplicate ? ", đã có" : ""})`);
    return NextResponse.json({ ok: true, id, da_co: duplicate, ...(await getZaloOverview()) });
}
