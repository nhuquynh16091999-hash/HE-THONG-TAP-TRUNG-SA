/**
 * TẢI NHIỀU FILE SAO KÊ MỘT LƯỢT (23/12/2026 — Sỹ Anh: "1 lúc tải nhiều file đối soát của nhiều tuần
 * luôn được không và tự tách ra các tuần").
 *
 * Mỗi file vẫn là MỘT kỳ và vẫn đi qua đúng route cũ, từng file một: kho ghi cả dòng JSON nên gửi song
 * song là giành nhau. Ở đây chỉ có phần thuần: thứ tự gửi, gộp kết quả, giữ bao nhiêu kỳ, chặn nhầm nước.
 */
import { statementDateFromName } from "./statement-date";

/**
 * Số kỳ giữ lại mỗi nước. Trước 23/12/2026 Đài giữ 20, nước khác 30 bản TẢI GẦN NHẤT — tải bù một loạt
 * tuần cũ là đẩy mất kỳ mới. Nay 60 kỳ (hơn một năm, tuần một kỳ) và bỏ theo NGÀY KỲ cũ nhất.
 */
export const MAX_PERIODS = 60;

export function keepNewestPeriods<T>(list: T[], dateOf: (s: T) => string, max = MAX_PERIODS): T[] {
    if (list.length <= max) return list;
    const drop = new Set(list.map((s, i) => ({ i, d: dateOf(s) }))
        .sort((a, b) => a.d.localeCompare(b.d) || a.i - b.i).slice(0, list.length - max).map((x) => x.i));
    return list.filter((_, i) => !drop.has(i));
}

const nfc = (s: string) => s.normalize("NFC").trim();

/**
 * Thứ tự gửi: tuần cũ trước, file không ghi ngày trên tên để cuối. Hai file CÙNG tuần (bản tải lại
 * "… (1).xlsx", bản sửa) thì bản lưu về máy sau gửi sau — máy chủ cho bản sau thay bản trước.
 */
export function orderStatementFiles<T extends { name: string; lastModified: number }>(files: T[]): T[] {
    const key = (f: T) => statementDateFromName(nfc(f.name)) || "9999";
    return [...files].sort((a, b) => key(a).localeCompare(key(b))
        || a.lastModified - b.lastModified || nfc(a.name).localeCompare(nfc(b.name), "vi", { numeric: true }));
}

/** File sao kê NHẬT tải nhầm sang màn khác: cùng ngày với kỳ Đài là đè mất kỳ Đài. "CẬP NHẬT" không phải Nhật Bản. */
export function isJpFile(filename: string): boolean {
    return /(?<!CẬP\s+|CHỦ\s+)NHẬT|JAPAN|日本/.test(nfc(filename).toUpperCase());
}
export const JP_STATEMENT_REJECTED = "File này là sao kê NHẬT BẢN. Bấm nút Nhật Bản rồi tải lại ở đó.";

export type UploadResult = {
    name: string;
    ok: boolean;
    /** Ngày của kỳ (YYYY-MM-DD); null = file không ghi ngày. */
    period: string | null;
    rows: number;
    /** Kỳ cũ ĐÃ CÓ TRÊN SỔ từ trước bị file này thay. */
    replaced: string[];
    /** File khác trong cùng lượt tải đã thay file này (cùng tuần). */
    supersededBy?: string;
    notes: string[];
    error?: string;
};

/**
 * Thêm kết quả một file vào danh sách. File vừa lưu thay một file cùng lượt thì ghi vào dòng của file kia —
 * hai bản của một tuần không được đếm thành hai tuần.
 */
export function addUploadResult(list: UploadResult[], r: UploadResult): UploadResult[] {
    const replaced = new Set(r.replaced.map(nfc));
    const hit = new Set<string>();
    const next = list.map((x) => {
        if (!x.ok || x.supersededBy || !replaced.has(nfc(x.name))) return x;
        hit.add(nfc(x.name));
        return { ...x, supersededBy: r.name };
    });
    // Bản cũ cùng tên đã bị thay từ bước trước → dòng kia đã nói; ở đây chỉ còn bản vừa tải cùng lượt.
    return [...next, { ...r, replaced: r.replaced.filter((n) => !hit.has(nfc(n))) }];
}

export function summarizeUpload(list: UploadResult[]) {
    return {
        saved: list.filter((x) => x.ok && !x.supersededBy).length,
        superseded: list.filter((x) => x.ok && x.supersededBy).length,
        failed: list.filter((x) => !x.ok).length,
    };
}

/** Bảng kết quả: tuần mới nhất lên đầu như bảng các kỳ; file lỗi lên trên cùng để khỏi sót. */
export function sortUploadResults(list: UploadResult[]): UploadResult[] {
    return [...list].sort((a, b) => Number(a.ok) - Number(b.ok)
        || (b.period || "").localeCompare(a.period || "") || Number(!!a.supersededBy) - Number(!!b.supersededBy));
}
