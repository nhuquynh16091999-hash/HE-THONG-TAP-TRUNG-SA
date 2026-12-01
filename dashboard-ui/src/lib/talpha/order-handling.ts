/**
 * XỬ LÝ ĐƠN — hai cột nhập tay của Sổ đơn hàng (Sỹ Anh yêu cầu 01/12/2026: "1 cột trạng thái sale, vận đơn xử lí
 * chưa. 1 cột là ghi chú xử lí gì rồi").
 *
 * Sổ đọc trạng thái GIAO HÀNG từ hãng, nhưng không có chỗ ghi NGƯỜI của mình đã làm gì với đơn: gọi khách chưa, hẹn
 * giao lại hôm nào, báo kho chưa… — hai người cùng mở sổ là gọi trùng một khách, hoặc tưởng người kia đã gọi.
 *   • "Xử lý": bấm là đánh dấu đã xử lý, bấm lần nữa là bỏ.
 *   • "Ghi chú xử lý": một dòng chữ tự do.
 * Lưu ở bảng order_handling (migration 0016), khoá = mã nước + mã đơn (đúng chữ cột "Mã đơn" của sổ), kèm người và
 * lúc sửa gần nhất. Route /api/talpha/order-handling chỉ nhận / trả; luật soát đầu vào nằm ở đây.
 *
 * Hàm thuần — để test được.
 */

export const HANDLING_NOTE_MAX = 500;
export const HANDLING_ORDER_NO_MAX = 80;

/** Trạng thái lưu trong bảng: '' = chưa xử lý, 'done' = đã xử lý. */
export const HANDLING_DONE = "done";

export type HandlingItem = {
    done: boolean; note: string;
    /** Người sửa gần nhất (đánh dấu hoặc ghi chú) và lúc sửa (ISO). */
    by: string | null; at: string | null;
};
/** `done` / `note` bỏ trống = giữ nguyên giá trị đang lưu. */
export type HandlingPatch = { order_no: string; done?: boolean; note?: string };
export type HandlingRow = {
    order_no: string; status: string | null; note: string | null;
    updated_by_name: string | null; updated_at: Date | string | null;
};

/**
 * Soát body của POST. Sai là từ chối cả lượt — ghi chú bị cắt cụt lặng lẽ thì người ghi tưởng đã lưu đủ.
 * Ghi chú gom về MỘT dòng (xuống dòng, nhiều dấu cách → một dấu cách): ô trong bảng chỉ có một dòng.
 */
export function parseHandlingPatch(body: unknown): { ok: true; patch: HandlingPatch } | { ok: false; error: string } {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const orderNo = typeof b.order_no === "string" || typeof b.order_no === "number" ? String(b.order_no).trim() : "";
    if (!orderNo) return { ok: false, error: "Thiếu mã đơn (order_no)" };
    if (orderNo.length > HANDLING_ORDER_NO_MAX) return { ok: false, error: "Mã đơn dài quá" };
    const patch: HandlingPatch = { order_no: orderNo };
    if (b.done !== undefined) {
        if (typeof b.done !== "boolean") return { ok: false, error: "done phải là true / false" };
        patch.done = b.done;
    }
    if (b.note !== undefined) {
        if (typeof b.note !== "string") return { ok: false, error: "note phải là chữ" };
        const note = b.note.replace(/\s+/g, " ").trim();
        if (note.length > HANDLING_NOTE_MAX) return { ok: false, error: `Ghi chú dài quá ${HANDLING_NOTE_MAX} ký tự` };
        patch.note = note;
    }
    if (patch.done === undefined && patch.note === undefined) return { ok: false, error: "Không có gì để lưu (done hoặc note)" };
    return { ok: true, patch };
}

/** Giá trị cột `status` cho câu ghi: null = không đụng tới cột. */
export function handlingStatusValue(done: boolean | undefined): string | null {
    return done === undefined ? null : done ? HANDLING_DONE : "";
}

/** Một dòng bảng → thứ giao diện đọc. */
export function handlingItem(r: HandlingRow): HandlingItem {
    const at = r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at ? String(r.updated_at) : null;
    return { done: r.status === HANDLING_DONE, note: String(r.note || ""), by: r.updated_by_name || null, at };
}
