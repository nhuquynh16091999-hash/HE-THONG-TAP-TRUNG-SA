// ═══════════════════════════════════════════════════════════════════
// Thu nhỏ ảnh trước khi tải lên Pancake (21/12/2026). Pancake từ chối ảnh quá 500 KB ("File size should not exceed 500KB") — ảnh hồ sơ
// Birthstone tải lên nguyên cỡ nên tin chào gửi chữ mà không có ảnh. Ảnh nặng hơn PANCAKE_IMAGE_MAX_BYTES được đổi sang JPEG, thu cạnh
// dài dần tới khi vừa; ảnh gốc trong kho giữ nguyên. Kết quả nhớ theo (id ảnh, sha256) trong tiến trình — gửi lại không nén lại.
// ═══════════════════════════════════════════════════════════════════
import type { ImageFile } from "./types";

/** Dưới ngưỡng 500 KB của Pancake một chút (multipart cộng thêm phần đầu). */
export const PANCAKE_IMAGE_MAX_BYTES = 480_000;
const STEPS: [number, number][] = [[1600, 82], [1600, 70], [1280, 72], [1080, 68], [900, 62], [720, 58]];
const cache = new Map<string, ImageFile>();

export async function shrinkForPancake(f: ImageFile, sha = ""): Promise<ImageFile> {
    if (f.bytes.length <= PANCAKE_IMAGE_MAX_BYTES) return f;
    const key = `${f.id}:${sha || f.bytes.length}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const sharp = (await import("sharp")).default;
    let out: Buffer | null = null;
    for (const [edge, quality] of STEPS) {
        out = await sharp(Buffer.from(f.bytes), { animated: false }).rotate()
            .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
            .flatten({ background: "#ffffff" }).jpeg({ quality, mozjpeg: true }).toBuffer();
        if (out.length <= PANCAKE_IMAGE_MAX_BYTES) break;
    }
    if (!out || out.length > PANCAKE_IMAGE_MAX_BYTES) return f;            // không nén nổi → gửi bản gốc, Pancake báo lỗi như cũ
    const small: ImageFile = { ...f, bytes: new Uint8Array(out), mime: "image/jpeg", filename: f.filename.replace(/\.[a-z0-9]+$/i, "") + ".jpg" };
    if (cache.size > 300) cache.clear();
    cache.set(key, small);
    return small;
}
