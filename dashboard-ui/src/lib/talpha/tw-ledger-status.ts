/**
 * CHỮ TRẠNG THÁI CỦA SỔ ĐƠN ĐÀI (28/12/2026).
 *
 * `raw_status` trong kho là chữ NAZA, và nó ĐỨNG LẠI từ lúc 17TRACK nhận theo dõi đơn (route tracking/import
 * bỏ qua dòng đó). Sổ in thẳng chữ này nên 161/571 dòng sai: đơn đã giao vẫn ghi "Đang trung chuyển", đơn hoàn
 * rơi vào ô Sự cố. Nay nguồn là 17TRACK thì chữ suy từ mã 17TRACK — cùng luật với Sing / Nhật
 * (ledgerStatusLabel); nguồn là NAZA thì giữ chữ NAZA.
 *
 * Hàm thuần — để test được.
 */
import { ledgerStatusLabel } from "./market-ledger";
import { statusMismatch, type Shipment } from "./tracking";

export type TwSavedStatus = {
    status: string | null; sub_status?: string | null; raw_status?: string | null; source?: string | null;
    t17_status?: string | null; t17_sub_status?: string | null;
};

export function twLedgerStatus(st: TwSavedStatus | undefined, code?: string | null): { text: string; note: string } {
    if (!st) return { text: "", note: "" };
    if (st.source === "17track" && st.status) {
        return { text: ledgerStatusLabel({ ...st, track17_code: code || null } as Shipment), note: "" };
    }
    const raw = st.raw_status || "";
    const note = statusMismatch(st.status, st.t17_status, st.t17_sub_status) || "";
    if (!note) return { text: raw, note: "" };
    // Hai bên nói khác nhau: vẫn theo NAZA (bên trả tiền) nhưng phải thấy ngay trên dòng. Cố ý không dùng chữ
    // "hoàn" — deliveryOutcome bắt chữ đó và sẽ đẩy đơn NAZA ghi đã giao sang ô Hoàn.
    const t17 = st.t17_status === "Delivered" ? "khách đã nhận"
        : /Return/i.test(String(st.t17_sub_status || "")) ? "hàng trả về" : "có vấn đề";
    return { text: `${raw} · 17TRACK báo ${t17}`, note };
}
