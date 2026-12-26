// Cách viết số trong câu cảnh báo — dùng chung mọi agent.

/** 12.345.678 → "12,3 triệu" · 1.234.567.890 → "1,23 tỷ" · 950.000 → "950 nghìn". */
export function vnd(n: number | null | undefined): string {
    const v = Math.round(Number(n) || 0);
    const abs = Math.abs(v);
    const sign = v < 0 ? "−" : "";
    const dec = (x: number, digits: number) => x.toFixed(digits).replace(/\.?0+$/, "").replace(".", ",");
    if (abs >= 1e9) return `${sign}${dec(abs / 1e9, 2)} tỷ`;
    if (abs >= 1e6) return `${sign}${dec(abs / 1e6, 1)} triệu`;
    if (abs >= 1e3) return `${sign}${Math.round(abs / 1e3)} nghìn`;
    return `${sign}${abs}đ`;
}

export const pct = (r: number | null | undefined, digits = 0): string =>
    r == null || !Number.isFinite(r) ? "—" : `${(r * 100).toFixed(digits).replace(".", ",")}%`;

export const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Liệt kê tối đa `max` mục, phần dư ghi "… (+n)". */
export function listSome(items: string[], max = 4): string {
    const clean = items.filter(Boolean);
    if (clean.length <= max) return clean.join(" · ");
    return `${clean.slice(0, max).join(" · ")} … (+${clean.length - max})`;
}

/** Khoá gọn cho tên tự do (tên camp, mã hàng): bỏ dấu, chữ thường, tối đa 60 ký tự. */
export function slug(s: string): string {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
        .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

/** Số giờ từ một mốc ISO tới `now`; mốc hỏng → null. */
export function hoursSince(iso: string | null | undefined, now: number): number | null {
    const t = Date.parse(String(iso || ""));
    return Number.isNaN(t) ? null : (now - t) / 3_600_000;
}

/** Số ngày giữa hai ngày "YYYY-MM-DD" (b − a). */
export function dayDiff(a: string, b: string): number | null {
    const ta = Date.parse(`${String(a).slice(0, 10)}T00:00:00Z`), tb = Date.parse(`${String(b).slice(0, 10)}T00:00:00Z`);
    return Number.isNaN(ta) || Number.isNaN(tb) ? null : Math.round((tb - ta) / 86_400_000);
}
