// ═══════════════════════════════════════════════════════════════════
// HỒ SƠ SẢN PHẨM — đọc / ghi kho số + gom số liệu tự động (20/12/2026). Luật thuần ở product-profile.ts.
// Bản nháp máy soạn sẵn: config/product_profiles_seed.json — hiện khi món chưa có hồ sơ lưu, KHÔNG đưa cho AI tới khi người duyệt.
// ═══════════════════════════════════════════════════════════════════
import crypto from "crypto";
import fs from "fs";
import { query } from "@/lib/db";
import { IMAGE_MAX_BYTES, sniffImageMime } from "@/lib/ai-chatbot/admin-pages";
import { configPath } from "./config-path";
import { listCombos } from "./product-combo-store";
import { SHOP2MKT, RULES, posMoneyDivisor } from "./rules";
import {
    comboFromNote, countryOf, imageKindOf, imagesFromHtml, landingFromNote, landingProductFromNote, ownImageUrl, productKey, readProfile,
    shopsOfCountries, type ProfileInfo,
} from "./product-profile";

/** combo: món chỉ có trên dashboard (product_combos, 21/12/2026) — không có mã POS, không có giá / tồn / đơn. */
export type ShopProduct = {
    shop: string; market: string; flag: string; currency: string; name: string; variationId: string; price: number | null; image: string | null; combo?: boolean;
};
/**
 * oldForm: hồ sơ CÒN khuôn 17 ô cũ — info là bản máy vừa chuyển, chưa ai lưu (lưu là ghi đè bằng khuôn mới, không giữ bản cũ).
 * unsure: dòng giá / giao hàng cũ không rõ nước.
 */
export type ProfileRow = {
    info: ProfileInfo; status: "draft" | "approved" | "seed" | "empty"; updatedAt: string | null; updatedBy: string | null; approvedBy: string | null;
    oldForm: boolean; unsure: string[];
};

/**
 * Khoá món → các dòng sản phẩm ở từng shop (bảng product_catalog, làm mới mỗi ngày) + combo tạo trên dashboard (product_combos —
 * một dòng combo: true; khoá trùng món POS thì món POS thắng).
 */
export async function productShops(): Promise<Map<string, ShopProduct[]>> {
    const [rows, combos] = await Promise.all([
        query<{ shop_label: string; product_name: string; variation_id: string; retail_price: number | null; image: string | null }>(
            `SELECT shop_label, product_name, variation_id, retail_price, image FROM product_catalog WHERE product_name <> ''`),
        listCombos(),
    ]);
    const markets = RULES.markets as Record<string, { flag?: string; currency?: string }>;
    const out = new Map<string, ShopProduct[]>();
    for (const r of rows) {
        const shop = String(r.shop_label).toUpperCase();
        const market = SHOP2MKT[shop];
        const key = productKey(shop, r.product_name);
        if (!market || !key) continue;
        const list = out.get(key) || [];
        list.push({
            shop, market, flag: markets[market]?.flag || "", currency: markets[market]?.currency || "", name: r.product_name.trim(), variationId: r.variation_id,
            price: Number(r.retail_price) > 0 ? Number(r.retail_price) / posMoneyDivisor(shop) : null, image: r.image || null,
        });
        out.set(key, list);
    }
    for (const c of combos) {
        const market = SHOP2MKT[c.shop];
        if (!market || out.has(c.key)) continue;
        out.set(c.key, [{ shop: c.shop, market, flag: markets[market]?.flag || "", currency: markets[market]?.currency || "", name: c.name, variationId: "", price: null, image: null, combo: true }]);
    }
    return out;
}

export const canSeeProduct = (shops: Map<string, ShopProduct[]>, key: string, codes: string[]) =>
    (shops.get(key) || []).some((p) => codes.includes(p.shop));

function seeds(): Record<string, unknown> {
    try {
        const raw = JSON.parse(fs.readFileSync(configPath("product_profiles_seed.json"), "utf8")) as { products?: Record<string, unknown> };
        return raw.products || {};
    } catch (e) {
        console.error("[ho-so-sp] không đọc được bản nháp soạn sẵn:", e instanceof Error ? e.message : e);
        return {};
    }
}

export async function allProfiles(): Promise<Map<string, ProfileRow>> {
    const out = new Map<string, ProfileRow>();
    for (const [k, raw] of Object.entries(seeds())) {
        const { legacy, ...p } = readProfile(k, raw);
        out.set(k, { ...p, oldForm: !!legacy, status: "seed", updatedAt: null, updatedBy: null, approvedBy: null });
    }
    const rows = await query(`SELECT product_key, info, status, updated_at, updated_by, approved_by FROM product_profiles`);
    for (const r of rows) {
        const { legacy, ...p } = readProfile(r.product_key, r.info);
        out.set(r.product_key, {
            ...p, oldForm: !!legacy,
            status: r.status, updatedAt: r.updated_at, updatedBy: r.updated_by, approvedBy: r.approved_by,
        });
    }
    return out;
}

/** Hồ sơ đã duyệt — thứ duy nhất AI Chatbot đọc. Bảng chưa có (chưa chạy migration 0017) → không có hồ sơ nào, đồng bộ vẫn chạy. */
export async function approvedProfiles(): Promise<Map<string, ProfileInfo>> {
    try {
        const rows = await query(`SELECT product_key, info FROM product_profiles WHERE status = 'approved'`);
        return new Map(rows.map((r) => [r.product_key, readProfile(r.product_key, r.info).info]));
    } catch (e) {
        if (/product_profiles.* does not exist/i.test(String(e))) return new Map();
        throw e;
    }
}

/** Lưu khuôn mới — ghi đè info; hồ sơ 17 ô cũ không giữ lại bản nào. */
export async function saveProfile(key: string, info: ProfileInfo, status: "draft" | "approved", actor: string) {
    await query(`INSERT INTO product_profiles (product_key, info, status, updated_by, approved_at, approved_by)
        VALUES (@key, @info::jsonb, @status, @actor, CASE WHEN @status = 'approved' THEN now() END, CASE WHEN @status = 'approved' THEN @actor END)
        ON CONFLICT (product_key) DO UPDATE SET info = EXCLUDED.info, status = EXCLUDED.status, updated_at = now(), updated_by = EXCLUDED.updated_by,
            approved_at = EXCLUDED.approved_at, approved_by = EXCLUDED.approved_by`,
    { key, info: JSON.stringify(info), status, actor });
}

// ─── Ảnh ─────────────────────────────────────────────────────────────

export async function imageCounts(): Promise<Map<string, number>> {
    const rows = await query(`SELECT product_key, count(*)::int AS n FROM ai_kb_images WHERE product_key IS NOT NULL AND deleted_at IS NULL GROUP BY 1`);
    return new Map(rows.map((r) => [r.product_key, Number(r.n)]));
}
export type ProductImage = { id: number; title: string; source: string | null; tags: string[]; countries: string[] };

/** Ảnh của món theo thứ tự gửi. countries: mã nước (cột markets lưu mã shop đã nở theo nhóm → gộp lại). */
export async function listProductImages(key: string): Promise<ProductImage[]> {
    const rows = await query(`SELECT id, title, source_ref, tags, markets FROM ai_kb_images WHERE product_key = @key AND deleted_at IS NULL ORDER BY sort_order, id`, { key });
    return rows.map((r) => ({
        id: Number(r.id), title: r.title as string, source: (r.source_ref || null) as string | null,
        tags: (r.tags || []) as string[], countries: [...new Set(((r.markets || []) as string[]).map(countryOf))],
    }));
}
export async function productImage(id: number): Promise<{ key: string; mime: string; bytes: Buffer } | null> {
    const [r] = await query(`SELECT product_key, mime, bytes FROM ai_kb_images WHERE id = @id AND product_key IS NOT NULL AND deleted_at IS NULL`, { id });
    return r ? { key: r.product_key, mime: r.mime, bytes: Buffer.from(r.bytes) } : null;
}
export async function removeProductImage(id: number, actor: string) {
    await query(`UPDATE ai_kb_images SET deleted_at = now(), updated_at = now(), updated_by = @actor WHERE id = @id AND product_key IS NOT NULL`, { id, actor });
}

export class ImageError extends Error {}

export async function addProductImage(key: string, bytes: Buffer, v: { tags: string[]; countries: string[]; title: string; source: string | null }, actor: string): Promise<number> {
    if (bytes.length > IMAGE_MAX_BYTES) throw new ImageError("Ảnh tối đa 3 MB, thu nhỏ rồi tải lại");
    const mime = sniffImageMime(bytes);
    if (!mime) throw new ImageError("File không phải ảnh JPG / PNG / WEBP / GIF");
    // Ảnh mới xếp CUỐI hàng gửi.
    const rows = await query(`INSERT INTO ai_kb_images (page_id, product_key, kind, title, mime, bytes, size, sha256, source_ref, tags, markets, sort_order, created_by, updated_by)
        VALUES (NULL, @key, @kind, @title, @mime, @bytes, @size, @sha256, @source, @tags::text[], @markets::text[],
            (SELECT COALESCE(max(sort_order), 0) + 1 FROM ai_kb_images WHERE product_key = @key AND deleted_at IS NULL), @actor, @actor)
        ON CONFLICT (product_key, sha256) WHERE deleted_at IS NULL AND product_key IS NOT NULL DO NOTHING RETURNING id`,
    { key, kind: imageKindOf(v.tags), title: v.title.slice(0, 200), mime, bytes, size: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
        source: v.source, tags: v.tags, markets: shopsOfCountries(v.countries), actor });
    if (!rows.length) throw new ImageError("Sản phẩm đã có đúng ảnh này");
    return Number(rows[0].id);
}

/** Sửa tag / nước / tên ảnh. Cột kind cũ đi theo tag (đường gửi ảnh hiện tại còn đọc nó). */
export async function updateProductImage(id: number, v: { tags: string[]; countries: string[]; title: string }, actor: string) {
    await query(`UPDATE ai_kb_images SET tags = @tags::text[], markets = @markets::text[], kind = @kind, title = @title, updated_at = now(), updated_by = @actor
        WHERE id = @id AND product_key IS NOT NULL AND deleted_at IS NULL`,
    { id, tags: v.tags, markets: shopsOfCountries(v.countries), kind: imageKindOf(v.tags), title: v.title.slice(0, 200), actor });
}

/** Xếp lại thứ tự gửi: ids theo thứ tự mới, chỉ ảnh của đúng món này. */
export async function reorderProductImages(key: string, ids: number[], actor: string) {
    await query(`UPDATE ai_kb_images i SET sort_order = o.pos, updated_at = now(), updated_by = @actor
        FROM unnest(@ids::bigint[]) WITH ORDINALITY AS o(id, pos)
        WHERE i.id = o.id AND i.product_key = @key AND i.deleted_at IS NULL`, { key, ids, actor });
}

/** Tải ảnh về từ máy chủ ảnh cho phép (không theo chuyển hướng). */
export async function downloadImage(url: string): Promise<Buffer> {
    if (!ownImageUrl(url)) throw new ImageError("Chỉ lấy được ảnh từ POS và landing page của mình");
    const r = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new ImageError(`Không tải được ảnh (HTTP ${r.status})`);
    if (Number(r.headers.get("content-length") || 0) > IMAGE_MAX_BYTES) throw new ImageError("Ảnh gốc quá 3 MB, tải về thu nhỏ rồi đưa lên tay");
    return Buffer.from(await r.arrayBuffer());
}

export async function landingImages(urls: string[]): Promise<{ page: string; images: string[]; error: string | null }[]> {
    return Promise.all(urls.slice(0, 4).map(async (page) => {
        try {
            const r = await fetch(page, { redirect: "error", signal: AbortSignal.timeout(20_000), next: { revalidate: 3600 } });
            if (!r.ok) return { page, images: [], error: `HTTP ${r.status}` };
            return { page, images: imagesFromHtml(await r.text()), error: null };
        } catch { return { page, images: [], error: "không mở được trang" }; }
    }));
}

// ─── Số liệu tự động từ đơn thật ──────────────────────────────────────

const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([value, orders]) => ({ value, orders }));

/** 60 ngày gần nhất, đơn không huỷ: bán theo shop, combo khách chọn, landing page, tên đang chạy quảng cáo trên landing. */
export async function salesFacts(products: ShopProduct[]) {
    const ids = products.map((p) => p.variationId).filter(Boolean);
    const rows = ids.length ? await query<{ shop: string; id: string; note: string | null; qty: number }>(
        `SELECT UPPER(o.shop_label) AS shop, o.id, max(o.note) AS note, SUM(oi.quantity) AS qty
         FROM order_items oi JOIN sale_order o ON oi.shop_id = o.shop_id AND oi.order_id = o.id
         WHERE oi.variation_id = ANY(@ids::text[]) AND safe_ts(o.inserted_at)::date >= CURRENT_DATE - 60 AND o.status_name <> 'canceled'
         GROUP BY 1, 2`, { ids }) : [];
    const shops = new Map<string, { orders: number; qty: number; combos: Map<string, number> }>();
    const landings = new Map<string, number>(), soldAs = new Map<string, number>();
    for (const r of rows) {
        const s = shops.get(r.shop) || { orders: 0, qty: 0, combos: new Map<string, number>() };
        s.orders++; s.qty += Number(r.qty) || 0;
        const note = String(r.note || "");
        const combo = comboFromNote(note), page = landingFromNote(note), name = landingProductFromNote(note);
        if (combo) s.combos.set(combo, (s.combos.get(combo) || 0) + 1);
        if (page) landings.set(page, (landings.get(page) || 0) + 1);
        if (name) soldAs.set(name, (soldAs.get(name) || 0) + 1);
        shops.set(r.shop, s);
    }
    return {
        shops: [...shops].map(([shop, s]) => ({ shop, orders: s.orders, qty: s.qty, combos: top(s.combos, 8) })),
        landings: top(landings, 4), soldAs: top(soldAs, 5),
    };
}
