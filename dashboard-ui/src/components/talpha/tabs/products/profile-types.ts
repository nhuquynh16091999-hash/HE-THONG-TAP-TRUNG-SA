// Kiểu dữ liệu chi tiết một món — GET /api/talpha/product-profile?key= (route.ts). Dùng chung các file trong products/.
import type { ProfileCountry, ProfileInfo } from "@/lib/talpha/product-profile-fields";

export type Top = { value: string; orders: number };
export type ProductImageRow = { id: number; title: string; source: string | null; tags: string[]; countries: string[] };

export type Detail = {
    info: ProfileInfo; status: "draft" | "approved" | "seed" | "empty"; updatedAt: string | null; updatedBy: string | null; approvedBy: string | null;
    oldForm: boolean; unsure: string[];
    products: { shop: string; market: string; flag: string; currency: string; name: string; price: number | null; image: string | null }[];
    facts: { shops: { shop: string; orders: number; qty: number; combos: Top[] }[]; landings: Top[]; soldAs: Top[] };
    images: ProductImageRow[];
    /** Mọi nước chọn được ở "+ Thêm nước"; selling: mã nước đang bán món này. */
    countries: ProfileCountry[]; selling: string[];
    can_approve: boolean; can_write: boolean;
    /** Combo tạo trên dashboard (21/12/2026) — null = món POS. */
    combo?: { key: string; shop: string; name: string; parts: ComboPartRow[] } | null;
};
export type ComboPartRow = { variation_id: string; name: string; qty: number; variant: string };

export const PROFILE_API = "/api/talpha/product-profile";

export const countryName = (countries: ProfileCountry[], code: string) => {
    const c = countries.find((x) => x.code === code);
    return c ? `${c.flag} ${c.label}`.trim() : code;
};
