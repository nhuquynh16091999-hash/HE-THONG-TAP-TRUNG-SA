import { NextRequest, NextResponse } from "next/server";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { bad, intParam, ok, readJson, scopeOf } from "@/lib/ai-chatbot/route-helpers";
import { runtime } from "@/lib/ai-chatbot/runtime";
import { resyncAfterProfileChange } from "@/lib/ai-chatbot/kb-sync";
import { IMAGE_MAX_BYTES } from "@/lib/ai-chatbot/admin-pages";
import {
    approvalErrors, completeness, countryOf, profileCountries, riskyClaims, sanitizeImageTags, sanitizeInfo,
} from "@/lib/talpha/product-profile";
import { comboByKey } from "@/lib/talpha/product-combo-store";
import {
    addProductImage, allProfiles, canSeeProduct, downloadImage, ImageError, imageCounts, landingImages, listProductImages, productImage,
    productShops, removeProductImage, reorderProductImages, salesFacts, saveProfile, updateProductImage, type ShopProduct,
} from "@/lib/talpha/product-profile-store";

export const dynamic = "force-dynamic";

// Hồ sơ sản phẩm (20/12/2026) — tab Sản phẩm & Kho → bấm một dòng. Hồ sơ đã duyệt + ảnh được AI Chatbot dùng (kb-sync.ts, store-pg.ts).
//   GET               → tình trạng hồ sơ mọi món người xem thấy   · GET ?key=            → chi tiết một món
//   GET ?key=&suggest=1 → ảnh có sẵn trên POS + landing page để chọn · GET ?image=<id>    → file ảnh
//   PUT {key, info, approve}  → lưu nháp / duyệt (info khuôn mới 21/12/2026 — product-profile-fields.ts)
//   POST form {key, file, tags, countries, title} hoặc JSON {key, url, tags, countries, title} → thêm ảnh
//   PATCH {id, tags, countries, title} → sửa tag / nước của ảnh · PATCH {key, order: [id…]} → xếp lại thứ tự gửi · DELETE ?id= → bỏ ảnh
// Lưu nháp, thêm ảnh: người đăng nhập thấy MỌI shop của món. Duyệt, và mọi sửa đổi trên món ĐÃ duyệt (AI nói / gửi cho khách): chỉ giám đốc.
type Scope = ReturnType<typeof scopeOf>;

function fail(e: unknown, where: string) {
    if (e instanceof ImageError) return bad(e.message);
    const status = (e as { status?: number })?.status;
    const msg = e instanceof Error ? e.message : String(e);
    if (status) return bad(msg, status);
    console.error(`[ho-so-sp] ${where}:`, msg);
    return bad(/product_profiles|product_key/.test(msg) ? "Kho số chưa có bảng hồ sơ sản phẩm (migration 0017)" : "Lỗi máy chủ khi xử lý hồ sơ sản phẩm", 500);
}

const aiRefresh = (actor: string) => void resyncAfterProfileChange(actor).then(() => runtime().pg.invalidateKb())
    .catch((e) => console.error("[ho-so-sp] cập nhật kiến thức AI lỗi:", e));

/** Ai được sửa món này. Trả câu từ chối, hoặc null. */
/** Nước đang bán món (mã nước của hồ sơ, UAE LDP gộp UAE). */
const sellingCountries = (products: ShopProduct[] = []) => [...new Set(products.map((p) => countryOf(p.shop)))];

/** tags / countries của ảnh từ form (chuỗi JSON) hoặc JSON. Nước lạ bị bỏ. */
function imageMeta(raw: { tags?: unknown; countries?: unknown }) {
    const parse = (v: unknown) => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return []; } };
    const known = new Set(profileCountries().map((c) => c.code));
    const countries = (Array.isArray(parse(raw.countries)) ? parse(raw.countries) as unknown[] : []).filter((c): c is string => typeof c === "string" && known.has(c));
    return { tags: sanitizeImageTags(parse(raw.tags)), countries: [...new Set(countries)] };
}

async function writeBlocked(scope: Scope, key: string): Promise<{ error: string; status: number } | null> {
    const products = (await productShops()).get(key);
    if (!products || (!scope.full && !products.some((p) => scope.codes.includes(p.shop)))) return { error: "Không có sản phẩm này", status: 404 };
    if (scope.full) return null;
    if (!products.every((p) => scope.codes.includes(p.shop))) return { error: "Món này bán ở cả nước khác, nhờ giám đốc sửa", status: 403 };
    if ((await allProfiles()).get(key)?.status === "approved") return { error: "Hồ sơ đã duyệt, AI đang dùng. Chỉ giám đốc sửa được", status: 403 };
    return null;
}

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    const sp = req.nextUrl.searchParams;
    try {
        const shops = await productShops();
        const visible = (key: string) => shops.has(key) && (scope.full || canSeeProduct(shops, key, scope.codes));
        if (sp.get("image")) {
            const id = intParam(sp.get("image"));
            const img = id ? await productImage(id) : null;
            if (!img || !visible(img.key)) return bad("Không có ảnh này", 404);
            return new NextResponse(new Uint8Array(img.bytes), {
                headers: { "Content-Type": img.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
            });
        }
        const profiles = await allProfiles();
        const key = sp.get("key");
        if (!key) {
            const images = await imageCounts();
            return ok({ products: Object.fromEntries([...shops.keys()].filter(visible).map((k) => {
                const p = profiles.get(k);
                const c = completeness(p?.info || {}, sellingCountries(shops.get(k)));
                return [k, { status: p?.status || "empty", filled: c.filled, total: c.total, images: images.get(k) || 0, name: p?.info.name || null }];
            })) });
        }
        if (!visible(key)) return bad("Không có sản phẩm này", 404);
        const products = shops.get(key)!.filter((p) => scope.full || scope.codes.includes(p.shop));
        const facts = await salesFacts(products);
        if (sp.get("suggest") === "1") {
            const pos = [...new Set(products.map((p) => p.image).filter((x): x is string => !!x))];
            return ok({ pos, landings: await landingImages(facts.landings.map((l) => l.value)) });
        }
        const row = profiles.get(key) || { info: {}, status: "empty" as const, updatedAt: null, updatedBy: null, approvedBy: null, oldForm: false, unsure: [] };
        return ok({
            key, ...row, products: products.map(({ variationId: _v, ...p }) => p), facts, images: await listProductImages(key),
            // Combo tạo trên dashboard (21/12/2026): món lẻ POS trong combo — sửa ở /api/talpha/product-combos.
            combo: products.some((p) => p.combo) ? await comboByKey(key) : null,
            countries: profileCountries(), selling: sellingCountries(shops.get(key)),
            risky: riskyClaims(row.info), can_approve: a.kind === "user" && scope.full,
            can_write: a.kind === "user" && !(await writeBlocked(scope, key)),
        });
    } catch (e) { return fail(e, "GET"); }
}

export async function PUT(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập sửa được hồ sơ", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        const key = String(b?.key || "");
        const blocked = await writeBlocked(scope, key);
        if (blocked) return bad(blocked.error, blocked.status);
        const info = sanitizeInfo(b.info);
        const approve = b.approve === true;
        if (approve) {
            if (!scope.full) return bad("Chỉ giám đốc duyệt được hồ sơ cho AI dùng", 403);
            const errs = approvalErrors(info);
            if (errs.length) return bad(errs);
        }
        const current = (await allProfiles()).get(key);
        const wasApproved = current?.status === "approved";
        await saveProfile(key, info, approve ? "approved" : "draft", scope.actor);
        if (approve || wasApproved) aiRefresh(scope.actor);      // duyệt → đưa vào kiến thức; gỡ duyệt → rút ra
        console.log(`[ho-so-sp] ${scope.actor} ${approve ? "duyệt" : "lưu nháp"} hồ sơ ${key}`);
        return ok({ ok: true });
    } catch (e) { return fail(e, "PUT"); }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập thêm được ảnh", 403);
    const scope = scopeOf(a);
    try {
        const isForm = (req.headers.get("content-type") || "").includes("multipart/form-data");
        const form = isForm ? await req.formData() : null;
        const json = form ? null : await readJson(req);
        const key = String(form?.get("key") || json?.key || "");
        const blocked = await writeBlocked(scope, key);
        if (blocked) return bad(blocked.error, blocked.status);
        const meta = imageMeta(form ? { tags: form.get("tags"), countries: form.get("countries") } : json || {});
        const title = String(form?.get("title") || json?.title || "").trim();
        if (form) {
            const file = form.get("file");
            if (!(file instanceof File)) return bad("Chưa chọn ảnh");
            if (file.size > IMAGE_MAX_BYTES) return bad("Ảnh tối đa 3 MB, thu nhỏ rồi tải lại");
            const id = await addProductImage(key, Buffer.from(await file.arrayBuffer()), { ...meta, title: title || file.name.replace(/\.[^.]+$/, ""), source: null }, scope.actor);
            return ok({ ok: true, id });
        }
        const url = String(json?.url || "");
        return ok({ ok: true, id: await addProductImage(key, await downloadImage(url), { ...meta, title, source: url }, scope.actor) });
    } catch (e) { return fail(e, "POST"); }
}

export async function PATCH(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập sửa được ảnh", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        if (Array.isArray(b?.order)) {
            const key = String(b.key || "");
            const blocked = await writeBlocked(scope, key);
            if (blocked) return bad(blocked.error, blocked.status);
            const ids = b.order.map((x: unknown) => intParam(String(x))).filter((x: number | null): x is number => !!x).slice(0, 500);
            await reorderProductImages(key, ids, scope.actor);
            return ok({ ok: true });
        }
        const id = intParam(String(b?.id ?? ""));
        const img = id ? await productImage(id) : null;
        if (!id || !img) return bad("Không có ảnh này", 404);
        const blocked = await writeBlocked(scope, img.key);
        if (blocked) return bad(blocked.error, blocked.status);
        await updateProductImage(id, { ...imageMeta(b), title: String(b.title || "").trim() }, scope.actor);
        return ok({ ok: true });
    } catch (e) { return fail(e, "PATCH"); }
}

export async function DELETE(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập bỏ được ảnh", 403);
    const scope = scopeOf(a);
    try {
        const id = intParam(req.nextUrl.searchParams.get("id"));
        const img = id ? await productImage(id) : null;
        if (!id || !img) return bad("Không có ảnh này", 404);
        const blocked = await writeBlocked(scope, img.key);
        if (blocked) return bad(blocked.error, blocked.status);
        await removeProductImage(id, scope.actor);
        return ok({ ok: true });
    } catch (e) { return fail(e, "DELETE"); }
}
