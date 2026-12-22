import { NextRequest } from "next/server";
import { getAccess, unauthorized } from "@/lib/talpha/access";
import { bad, ok, readJson, scopeOf } from "@/lib/ai-chatbot/route-helpers";
import { comboNameError, sanitizeParts } from "@/lib/talpha/product-combo";
import { ComboError, comboByKey, comboShops, createCombo, listCombos, removeCombo, saveComboParts, shopItems } from "@/lib/talpha/product-combo-store";
import { allProfiles, productShops } from "@/lib/talpha/product-profile-store";

export const dynamic = "force-dynamic";

// Combo sản phẩm (21/12/2026, Tuân: "tạm thêm 1 sản phẩm là combo … sp ở kho của tôi là sp lẻ") — tab 📦 Sản phẩm → "Combo". Combo là
// một món chỉ có trên dashboard (bảng product_combos): hồ sơ + ảnh sửa ở /api/talpha/product-profile như món POS; ở đây tạo / bỏ combo và
// khai các món lẻ trên POS trong combo (để sau này lên đơn POS tách combo thành món lẻ).
//   GET → combo người xem thấy + shop tạo được · GET ?items=<shop> → món lẻ POS của shop để chọn
//   POST {shop, name} → tạo combo (trả key) · PUT {key, parts} → lưu món lẻ · DELETE ?key= → bỏ combo
// Ai thấy shop nào thì tạo / sửa combo shop đó; combo đã có hồ sơ duyệt (AI đang dùng): chỉ giám đốc sửa / bỏ.
type Scope = ReturnType<typeof scopeOf>;

const canShop = (scope: Scope, shop: string) => scope.full || scope.codes.includes(shop.toUpperCase());

function fail(e: unknown, where: string) {
    if (e instanceof ComboError) return bad(e.message, e.status);
    const status = (e as { status?: number })?.status;
    const msg = e instanceof Error ? e.message : String(e);
    if (status) return bad(msg, status);
    console.error(`[combo] ${where}:`, msg);
    return bad(/product_combos/.test(msg) ? "Kho số chưa có bảng combo (migration 0020)" : "Lỗi máy chủ khi xử lý combo", 500);
}

/** Combo sửa được không — trả combo, hoặc ném lỗi. */
async function editable(scope: Scope, key: string) {
    const combo = key ? await comboByKey(key) : null;
    if (!combo || !canShop(scope, combo.shop)) throw new ComboError("Không có combo này", 404);
    if (!scope.full && (await allProfiles()).get(key)?.status === "approved") throw new ComboError("Hồ sơ combo đã duyệt, AI đang dùng. Chỉ giám đốc sửa được", 403);
    return combo;
}

export async function GET(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    const scope = scopeOf(a);
    try {
        const shop = (req.nextUrl.searchParams.get("items") || "").toUpperCase();
        if (shop) {
            if (!canShop(scope, shop)) return bad("Không có shop này", 404);
            return ok({ items: [...(await shopItems(shop))].map(([value, label]) => ({ value, label })) });
        }
        const combos = (await listCombos()).filter((c) => canShop(scope, c.shop));
        return ok({
            combos: combos.map((c) => ({ key: c.key, shop: c.shop, name: c.name, parts: c.parts.length, updated_by: c.updatedBy, updated_at: c.updatedAt })),
            shops: a.kind === "user" ? comboShops().filter((s) => canShop(scope, s.code)) : [],
        });
    } catch (e) { return fail(e, "GET"); }
}

export async function POST(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập tạo được combo", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        const shop = String(b?.shop || "").toUpperCase();
        const name = String(b?.name || "").replace(/\s+/g, " ").trim();
        if (!comboShops().some((s) => s.code === shop) || !canShop(scope, shop)) return bad("Chọn shop của nước đang bán");
        const err = comboNameError(name);
        if (err) return bad(err);
        const posKeys = new Set([...(await productShops())].filter(([, list]) => list.some((p) => !p.combo)).map(([k]) => k));
        const key = await createCombo(shop, name, posKeys, scope.actor);
        console.log(`[combo] ${scope.actor} tạo combo ${key}`);
        return ok({ key });
    } catch (e) { return fail(e, "POST"); }
}

export async function PUT(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập sửa được combo", 403);
    const scope = scopeOf(a);
    try {
        const b = await readJson(req);
        const combo = await editable(scope, String(b?.key || ""));
        const parts = sanitizeParts(b?.parts, await shopItems(combo.shop));
        await saveComboParts(combo.key, parts, scope.actor);
        return ok({ ok: true, parts });
    } catch (e) { return fail(e, "PUT"); }
}

export async function DELETE(req: NextRequest) {
    const a = await getAccess(req);
    if (!a) return unauthorized();
    if (a.kind !== "user") return bad("Chỉ người dùng đăng nhập bỏ được combo", 403);
    const scope = scopeOf(a);
    try {
        const combo = await editable(scope, req.nextUrl.searchParams.get("key") || "");
        await removeCombo(combo.key, scope.actor);
        console.log(`[combo] ${scope.actor} bỏ combo ${combo.key}`);
        return ok({ ok: true });
    } catch (e) { return fail(e, "DELETE"); }
}
