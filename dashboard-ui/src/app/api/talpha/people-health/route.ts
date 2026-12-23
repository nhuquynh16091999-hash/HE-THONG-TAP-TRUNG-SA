import { NextRequest, NextResponse } from "next/server";
import { loadPeopleHealth } from "@/lib/talpha/people-health-sources";

export const dynamic = "force-dynamic";

// Soát "người" trong số liệu (23/12/2026) — nguồn của bộ cảnh báo rủi ro (agent Hệ thống) và việc nền. Chỉ giám đốc +
// chìa nội bộ (API_RULES: full): danh sách có tên nhân viên, tên TKQC, tiền ads.
//
//   GET [?days=30&silent_hours=6] → mã người chạy lạ trên camp đang tiêu tiền, tag POS lạ, tài khoản lên đơn chưa có
//                                   trong danh bạ, TKQC đang tiêu thì mất dấu, lần ghi số TikTok gần nhất.
// Luật dùng để soát là luật MỚI NHẤT trong kho (gốc + thị trường + danh bạ /admin → Nhân sự). Chỉ đọc.
export async function GET(req: NextRequest) {
    const sp = req.nextUrl.searchParams;
    const num = (k: string) => (sp.get(k) && Number.isFinite(Number(sp.get(k))) ? Number(sp.get(k)) : undefined);
    try {
        return NextResponse.json(await loadPeopleHealth({ days: num("days"), silentHours: num("silent_hours") }));
    } catch (e) {
        console.error("people-health lỗi:", e);
        return NextResponse.json({ error: `Không soát được: ${e instanceof Error ? e.message : e}` }, { status: 500 });
    }
}
