import { NextResponse } from "next/server";
import { RULES } from "@/lib/talpha/rules";
import { requireAccess, forbidden } from "@/lib/talpha/access";
import { canMarket } from "@/lib/talpha/access-rules";
import { buildMarginPresets } from "@/lib/talpha/margin-calc";

export const dynamic = "force-dynamic";

// Tab 🧮 Tính biên lợi nhuận (28/11/2026): số MẶC ĐỊNH từng nước cho bảng tính — tiền, tỷ giá (markets, đã phủ phần nhập
// ở /admin → Thị trường), phí FFM một đơn (shipping_fees.<mã> kiểu phí cố định), cộng nước đang cân nhắc khai ở
// talpha_rules.json → margin_calculator.extra_markets. Không đọc kho số. Chỉ giám đốc gọi được (18/12/2026 — cửa
// proxy.ts + chặn lại ở đây); số người dùng sửa trên trang nằm ở trình duyệt của họ, không gửi về đây.
export async function GET(req: Request) {
    const { a, res } = await requireAccess(req);
    if (res) return res;
    if (!a.full) return forbidden("Chỉ giám đốc xem được mục này");
    return NextResponse.json(buildMarginPresets(RULES, (key) => a.full || canMarket(a, key)));
}
