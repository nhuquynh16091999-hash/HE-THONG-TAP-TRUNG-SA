import { NextRequest, NextResponse } from "next/server";
import { fetchProductPhotoUrl, isPosImageUrl } from "@/lib/talpha/pos-images";
import { productKey } from "@/lib/talpha/product-profile";
import { firstProductImage } from "@/lib/talpha/product-profile-store";
import { ACTIVE_MARKETS, SHOP_POS } from "@/lib/talpha/rules";

export const dynamic = "force-dynamic";

// GET ?market=JP&code=097 — ảnh sản phẩm cho nút WhatsApp chép vào bộ nhớ tạm (Sỹ Anh 20/12/2026). Lấy ảnh đầu tiên trong hồ sơ
// sản phẩm (tab Sản phẩm & Kho → bấm một dòng); chưa có thì ảnh trên shop POS của nước đó. Ảnh POS phải đi vòng qua máy chủ: trình duyệt không được đọc điểm ảnh của kho ảnh Pancake.
// 404 = cả hai chỗ đều chưa có ảnh.

const MAX_BYTES = 10 * 1024 * 1024;
const fail = (error: string, status: number) =>
    NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: NextRequest) {
    const market = String(req.nextUrl.searchParams.get("market") || "").toUpperCase();
    const code = String(req.nextUrl.searchParams.get("code") || "");
    const shop = SHOP_POS.find((s) => s.label.toUpperCase() === market && ACTIVE_MARKETS.has(s.name));
    if (!shop || !/^\d{3}$/.test(code)) return fail("Thiếu nước hoặc mã sản phẩm 3 số", 400);
    const send = (body: BodyInit, type: string) => new NextResponse(body, {
        headers: { "Content-Type": type, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
    });
    try {
        const own = await firstProductImage(productKey(shop.label, code));
        if (own) return send(new Uint8Array(own.bytes), own.mime);
        const url = await fetchProductPhotoUrl(shop.name, code);
        if (!url) return fail(`Sản phẩm ${code} chưa có ảnh`, 404);
        if (!isPosImageUrl(url)) return fail(`Ảnh của ${code} không nằm ở kho ảnh Pancake`, 502);
        const r = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
        const type = (r.headers.get("content-type") || "").split(";")[0].trim();
        if (!r.ok || !/^image\/(png|jpe?g|webp|gif)$/.test(type)) return fail(`Không tải được ảnh ${code}`, 502);
        const bytes = await r.arrayBuffer();
        if (bytes.byteLength > MAX_BYTES) return fail(`Ảnh ${code} quá 10 MB`, 502);
        return send(bytes, type);
    } catch (e) {
        console.error(`order-ledger/photo ${market} ${code}:`, e instanceof Error ? e.message : e);
        return fail("Không lấy được ảnh", 502);
    }
}
