/**
 * Chép ảnh sản phẩm vào bộ nhớ tạm rồi mở WhatsApp (Sỹ Anh 20/12/2026: "bấm nút whatsapp là kèm ảnh luôn"). Link wa.me
 * chỉ điền được chữ, nên ảnh đi đường dán: bấm nút → dán trong khung chat → gửi. Chạy ở trình duyệt.
 */

/** Trình duyệt chỉ nhận ảnh PNG vào bộ nhớ tạm, mỗi lần MỘT ảnh — đơn ghép nhiều mã thì xếp ngang thành một ảnh. */
async function toPng(blobs: Blob[]): Promise<Blob> {
    const imgs = await Promise.all(blobs.map((b) => createImageBitmap(b)));
    const h = Math.min(1200, Math.max(...imgs.map((i) => i.height)));
    const widths = imgs.map((i) => Math.round((i.width * h) / i.height));
    const canvas = document.createElement("canvas");
    canvas.width = widths.reduce((a, b) => a + b, 0);
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("không vẽ được ảnh");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, h);
    let x = 0;
    imgs.forEach((im, i) => { ctx.drawImage(im, x, 0, widths[i], h); x += widths[i]; im.close(); });
    return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("không xuất được ảnh"))), "image/png"));
}

/** `missing` = mã chưa có ảnh (hồ sơ sản phẩm lẫn POS). Thiếu một mã thì không chép ảnh nào: gửi thiếu món khách tưởng giao thiếu. */
export type WaPhoto = { png: Blob | null; missing: string[] };

const cache = new Map<string, Promise<WaPhoto>>();

/** Tải sẵn lúc rê chuột vào nút, để lúc bấm chép được ngay. Hỏng thì bỏ khỏi bộ nhớ, lần sau tải lại. */
export function loadWaPhoto(market: string, codes: string[]): Promise<WaPhoto> {
    const key = `${market}:${codes.join("+")}`;
    const old = cache.get(key);
    if (old) return old;
    const p = (async (): Promise<WaPhoto> => {
        const missing: string[] = [];
        const blobs = await Promise.all(codes.map(async (c) => {
            const r = await fetch(`/api/talpha/order-ledger/photo?market=${encodeURIComponent(market)}&code=${encodeURIComponent(c)}`);
            if (r.status === 404) { missing.push(c); return null; }
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.blob();
        }));
        return { png: missing.length ? null : await toPng(blobs as Blob[]), missing };
    })();
    cache.set(key, p);
    p.then((r) => { if (!r.png) cache.delete(key); }, () => cache.delete(key));
    return p;
}

/** Chép ảnh vào bộ nhớ tạm. Trả câu ngắn hiện ở nút. Không bao giờ ném lỗi — WhatsApp vẫn phải mở được. */
export async function copyWaPhoto(market: string, codes: string[]): Promise<{ ok: boolean; note: string }> {
    try {
        const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("quá lâu")), 3000));
        const { png, missing } = await Promise.race([loadWaPhoto(market, codes), late]);
        if (!png) return { ok: false, note: `Chưa có ảnh ${missing.join(", ")}` };
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        return { ok: true, note: "Đã chép ảnh, dán vào chat" };
    } catch (e) {
        console.warn("wa-photo:", e);
        return { ok: false, note: "Không chép được ảnh" };
    }
}
