/**
 * ĐƠN ĐANG Ở CHẶNG NÀO THEO HÃNG VẬN CHUYỂN — hàng ô "Theo hãng vận chuyển" của Sổ đơn hàng
 * (Sỹ Anh yêu cầu 30/11/2026: "các trạng thái theo WeShip đổ lên đây, tương tự NAZA cho Nhật,
 * Đài, Sing").
 *
 * Sổ vốn đã đọc trạng thái hãng cho TỪNG đơn (UAE / UAE LDP: WeShip; Đài, Sing, Nhật: bảng NAZA
 * + 17TRACK; Việt Nam: J&T qua POS) nhưng phần đầu sổ chỉ đếm theo ĐÈN việc phải làm — không
 * trả lời được "bao nhiêu đơn khách đã nhận, bao nhiêu đang đi giao, bao nhiêu giao hụt".
 * File này gom mã trạng thái chuẩn về MƯỜI chặng dùng chung mọi nước, để một ô cùng tên ở hai
 * nước mang cùng một nghĩa.
 *
 * `deliveryOutcome` (giao / hoàn / huỷ) là luật có từ 22/10/2026 của hai ô tỉ lệ giao / hoàn — chặng "Giao
 * thành công", "Hoàn", "Huỷ" lấy THẲNG từ nó. Hai ô tỉ lệ + hàng ô đèn đã bỏ khỏi sổ 01/12/2026 (Sỹ Anh
 * bảo xoá: đọc không hiểu); luật này vẫn là gốc của ba chặng trên.
 *
 * Hàm thuần — để test được.
 */

/** Kết quả cuối của một đơn cho tỉ lệ giao thành công / hoàn (Sỹ Anh yêu cầu 22/10/2026).
 *  Mã trạng thái chuẩn đi trước; chữ trạng thái bắt thêm đơn ĐANG hoàn — Đài ghi "Đang hoàn về
 *  kho" thành DeliveryFailure, Sing/Nhật "Đang hoàn" thành Exception. Hàng đang quay về là tiền
 *  đã mất, cùng luật tỷ lệ hoàn khi nạp bảng đối tác. null = còn đang đi / chưa gửi. */
export function deliveryOutcome(status?: string | null, statusText?: string | null): "giao" | "hoan" | "huy" | null {
    if (status === "Returned" || status === "Destroyed") return "hoan";
    if (/hoàn|tiêu hu/i.test(String(statusText || ""))) return "hoan";
    if (status === "Cancelled") return "huy";
    if (status === "Delivered") return "giao";
    // Dòng đối tác chưa có mã chuẩn (chữ chưa khai status_map) thì đọc theo chữ.
    if (!status && /thành công/i.test(String(statusText || "")) && !/không thành công/i.test(String(statusText || ""))) return "giao";
    return null;
}

/**
 * Mã trạng thái riêng của Sổ đơn cho đơn "Mới" trên POS (status_category DON_THO — chưa xác nhận). Sỹ Anh chốt
 * 02/12/2026: "Có, hiện đơn Mới" (POS Saudi 3 đơn mà sổ hiện 1, đơn 5 trạng thái Mới bị ẩn). CHỈ Sổ đơn nạp các đơn
 * này (`loadPosDraftShipments`) — Theo dõi vận đơn, Đối soát COD, bot, báo cáo vẫn bỏ đơn Mới: chưa phải đơn chốt.
 */
export const DRAFT_STATUS = "Draft";

export type DeliveryStage =
    | "da_nhan" | "hoan" | "giao_hut" | "su_co" | "dang_giao"
    | "cho_lay" | "dang_di" | "da_len_don" | "chua_gui" | "chua_xac_nhan" | "huy";

/** Thứ tự hiện trên màn: kết quả trước (nhận, hoàn), rồi việc phải gọi khách, rồi hàng đang đi
 *  từ gần khách nhất tới xa nhất. Tên ô dùng ĐÚNG chữ của nhãn trạng thái trên từng dòng sổ
 *  (ledgerStatusLabel) — bấm ô "Đang giao" thì các dòng hiện ra cũng ghi "Đang giao". */
export const DELIVERY_STAGES: { id: DeliveryStage; label: string; hint: string }[] = [
    { id: "da_nhan", label: "Giao thành công", hint: "Hãng báo khách đã nhận hàng." },
    { id: "hoan", label: "Hoàn", hint: "Đã hoàn hoặc đang hoàn về kho — tiền đơn này không về." },
    { id: "giao_hut", label: "Giao hỏng", hint: "Hãng đã đi giao nhưng chưa được, chờ giao lại: khách từ chối, hẹn lại, không nghe máy, sai địa chỉ… Còn cứu được — gọi khách." },
    { id: "su_co", label: "Sự cố", hint: "Hãng báo sự cố hoặc ngừng cập nhật — cần hỏi hãng." },
    { id: "dang_giao", label: "Đang giao", hint: "Người giao hàng đang mang hàng tới khách." },
    { id: "cho_lay", label: "Đợi khách lấy", hint: "Hàng đã tới cửa hàng / điểm nhận, chờ khách ra lấy." },
    { id: "dang_di", label: "Đang trung chuyển", hint: "Hàng đang trên đường hoặc trong kho của hãng." },
    { id: "da_len_don", label: "Đã lên đơn", hint: "Đã có vận đơn, hãng chưa lấy hàng đi." },
    { id: "chua_gui", label: "Chờ gửi hàng", hint: "Đơn đã chốt nhưng chưa có vận đơn bên hãng." },
    { id: "chua_xac_nhan", label: "Chưa xác nhận", hint: "Đơn còn trạng thái \"Mới\" trên POS — chưa phải đơn chốt, kho chưa gửi. Gọi khách rồi xác nhận (hoặc huỷ) đơn trên POS; xác nhận xong, lần nạp sau đơn sang ô Chờ gửi hàng." },
    { id: "huy", label: "Huỷ", hint: "Đơn huỷ — không tính vào tỉ lệ giao / hoàn." },
];

/**
 * Chặng của một đơn.
 * @param status       mã trạng thái chuẩn (Delivered, InTransit…) — đã gộp hãng + bảng đối tác
 * @param statusText   chữ trạng thái đang hiện trên dòng (chữ NAZA ghi, hoặc nhãn của sổ)
 * @param hasTracking  đơn đã có mã vận đơn chưa. Bỏ trống (sổ Đài: khoá dòng không phải lúc
 *                     nào cũng là mã vận đơn) thì đọc theo mã trạng thái: "Đã lên đơn" là có.
 */
export function deliveryStage(status?: string | null, statusText?: string | null, hasTracking?: boolean): DeliveryStage {
    if (status === DRAFT_STATUS) return "chua_xac_nhan";
    const outcome = deliveryOutcome(status, statusText);
    if (outcome === "giao") return "da_nhan";
    if (outcome === "hoan") return "hoan";
    if (outcome === "huy") return "huy";
    if (status === "DeliveryFailure") return "giao_hut";
    // Expired = 17TRACK thôi theo dõi mà đối tác chưa ghi kết quả: không biết hàng ở đâu.
    if (status === "Exception" || status === "Expired") return "su_co";
    if (status === "OutForDelivery") return "dang_giao";
    if (status === "AvailableForPickup") return "cho_lay";
    if (status === "InTransit") return "dang_di";
    if (!status) {
        // Chữ đối tác chưa khai status_map: đoán theo chữ, kẻo đơn đang đi rơi hết vào "chưa có vận đơn".
        const t = String(statusText || "").toLowerCase();
        // Chữ NAZA đo trên bảng thật 30/11/2026: "Người nhận vắng mặt", "Địa chỉ này không tồn tại",
        // "Đơn hàng có vấn đề" (bảng Nhật gõ "VẤN ĐÈ"), "Hàng bị thất lạc".
        if (/không thành công|từ chối|hẹn|vắng mặt|không tồn tại|không liên lạc|không nghe/.test(t)) return "giao_hut";
        if (/vấn đ[eèề]|thất lạc|sự cố/.test(t)) return "su_co";
        if (/đang giao/.test(t)) return "dang_giao";
        if (/đợi khách|đến lấy/.test(t)) return "cho_lay";
        if (/trung chuyển|chuyển tiếp|xuất kho|vận chuyển/.test(t)) return "dang_di";
    }
    if (hasTracking === undefined) return status === "InfoReceived" ? "da_len_don" : "chua_gui";
    return hasTracking ? "da_len_don" : "chua_gui";
}

export type StageCount = { id: DeliveryStage; label: string; hint: string; n: number; money: number };

/**
 * Đếm đơn + cộng tiền theo chặng, đủ mọi chặng theo đúng thứ tự DELIVERY_STAGES (chặng không
 * có đơn vẫn trả n = 0 — màn hình tự quyết ẩn hay hiện).
 * @param get  lấy [mã trạng thái, chữ trạng thái, có mã vận đơn?, tiền của đơn] từ một dòng sổ
 */
export function countDeliveryStages<T>(
    rows: T[],
    get: (r: T) => { status?: string | null; text?: string | null; hasTracking?: boolean; money?: number | null },
): StageCount[] {
    const by = new Map<DeliveryStage, { n: number; money: number }>();
    for (const r of rows) {
        const x = get(r);
        const k = deliveryStage(x.status, x.text, x.hasTracking);
        const cur = by.get(k) || { n: 0, money: 0 };
        cur.n++; cur.money += Number(x.money) || 0;
        by.set(k, cur);
    }
    return DELIVERY_STAGES.map((s) => ({ ...s, n: by.get(s.id)?.n ?? 0, money: by.get(s.id)?.money ?? 0 }));
}
