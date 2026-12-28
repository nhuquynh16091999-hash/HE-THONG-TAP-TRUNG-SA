// ═══════════════════════════════════════════════════════════════════
// BẢN CẬP NHẬT HỆ THỐNG (28/12/2026 — Sỹ Anh: "thay đổi kiểu như các bản vá cập nhật hệ thống giống với android, ios. nội
// dung là giao diện, tính năng, các bản vá thay thế bản bị sai, hệ thống sao cho chạy mượt").
//
// Mỗi lượt deploy thành công là MỘT bản cập nhật; sổ thô do ops/releases/record.py ghi lúc deploy (data/releases/, chỉ lưu
// commit). File này THUẦN: xếp từng commit vào một loại rồi dựng ghi chú phát hành — làm lúc ĐỌC, nên sửa luật xếp loại là
// cả lịch sử xếp lại. Test: tests/system-releases.test.cjs.
//
// Người viết commit quyết được loại bằng dòng cuối thông điệp commit (git trailer), thắng mọi luật đoán:
//     Loai: tinh-nang | giao-dien | ban-va | he-thong | so-lieu
//     Sua-cho: <mã commit bị sai>      ← bản vá thay cho một thay đổi trước đó; màn ghi "thay cho thay đổi ở bản …"
// ═══════════════════════════════════════════════════════════════════

export type Kind = "tinh-nang" | "giao-dien" | "ban-va" | "he-thong" | "so-lieu";
export const KIND_ORDER: Kind[] = ["tinh-nang", "giao-dien", "ban-va", "he-thong", "so-lieu"];
export const KIND_LABEL: Record<Kind, string> = {
    "tinh-nang": "Tính năng mới",
    "giao-dien": "Giao diện",
    "ban-va": "Bản vá lỗi",
    "he-thong": "Hệ thống & độ mượt",
    "so-lieu": "Số liệu & cấu hình",
};

export type RawCommit = { h: string; t: number; s: string; loai?: string | null; fixes?: string | null };
export type RawRelease = {
    version: string | null; status: "ok" | "failed"; source?: "deploy" | "backfill";
    from?: string | null; to: string; started_at?: number | null; finished_at?: number | null; commits: RawCommit[];
};

export type NoteItem = {
    h: string; kind: Kind;
    /** Mảng việc đứng trước dấu hai chấm của commit ("Tổng quan", "AI Chatbot") — không có thì rỗng. */
    area: string; text: string;
    /** Bản vá này thay cho một thay đổi ở bản nào (số bản; "" = không tìm thấy bản chứa commit bị sai). */
    replaces?: string;
    /** Thay đổi này đã bị thay bằng bản vá ở bản nào. */
    fixed_in?: string;
};
export type ReleaseNote = {
    version: string | null; status: "ok" | "failed"; backfilled: boolean; to: string;
    started_at: number | null; finished_at: number | null; total: number;
    groups: { kind: Kind; label: string; items: NoteItem[] }[];
};

const lower = (s: string) => s.toLocaleLowerCase("vi-VN");

/** "feat(chatbot): bỏ bước…" → { area: "chatbot", text: "bỏ bước…" } · "Tổng quan: dời…" → { area: "Tổng quan", … }. */
export function splitSubject(subject: string): { area: string; text: string; conventional: string } {
    let s = subject.trim();
    let area = "";
    let conventional = "";
    const conv = /^(feat|fix|chore|refactor|perf|style|docs|test)(?:\(([^)]*)\))?!?:\s*/i.exec(s);
    if (conv) {
        conventional = conv[1].toLowerCase();
        area = conv[2] || "";
        s = s.slice(conv[0].length);
    }
    // Mảng việc = phần trước dấu ": " ĐẦU TIÊN, đủ ngắn để là một cái tên (không phải nửa câu).
    const colon = s.indexOf(": ");
    if (!area && colon > 0 && colon <= 40) {
        area = s.slice(0, colon).trim();
        s = s.slice(colon + 2);
    }
    const text = s.trim();
    return { area, text: text ? text[0].toLocaleUpperCase("vi-VN") + text.slice(1) : subject.trim(), conventional };
}

const AREA_DATA = /^(giá vốn|tỷ giá|bảng giá|bảng phí|phí ship|phí 3pl|ngưỡng|quy chế|cơ chế)/;
const AREA_SYSTEM = /^(bộ canh gác|canh gác|deploy|máy chủ|ci|chạy thử|phép thử|hệ thống|sổ bản cập nhật)/;
const TEXT_SYSTEM = /(nhanh hơn|tăng tốc|đỡ chậm|chạy mượt|hết ram|bộ nhớ|bộ đệm|cache|timeout|quá hạn chờ|next build|lượt build|deploy|tối ưu|đỡ nặng|giảm tải)/;
const TEXT_FIX = /(^sửa\b|^sửa |sửa lỗi|bị sai|báo nhầm|nhầm|không sập|khỏi sập|bị sập|lỗi|bị đứng|bị lệch|lệch |hỏng|bị sót|tính trùng|bị trùng|đếm thiếu|thay cho bản)/;
const TEXT_UI = /(giao diện|biểu đồ|màu |bố cục|gọn còn|gọn lại|dời |icon|đổi tên|sắp lại|dễ đọc|cỡ chữ|menu|chế độ tối|trên điện thoại)/;

/** Xếp MỘT commit vào một loại. Dòng `Loai:` của commit thắng; không có thì đoán theo mảng việc + câu chữ. */
export function classify(c: RawCommit): Kind {
    const declared = (c.loai || "").trim().toLowerCase() as Kind;
    if (KIND_ORDER.includes(declared)) return declared;
    const { area, text, conventional } = splitSubject(c.s);
    const a = lower(area);
    const t = lower(text);
    if (c.fixes || /^revert\b/i.test(c.s)) return "ban-va";
    if (AREA_DATA.test(a)) return "so-lieu";
    if (AREA_SYSTEM.test(a) || conventional === "perf" || conventional === "chore" || conventional === "test") return "he-thong";
    if (conventional === "fix" || /^fix\b/i.test(c.s) || TEXT_FIX.test(t)) return "ban-va";
    if (TEXT_SYSTEM.test(t)) return "he-thong";
    if (conventional === "style" || TEXT_UI.test(t)) return "giao-dien";
    return "tinh-nang";
}

const sameCommit = (a: string, b: string) => !!a && !!b && (a.startsWith(b) || b.startsWith(a));

/** Sổ thô (cũ nhất trước) → ghi chú phát hành (mới nhất trước), tối đa `limit` bản. */
export function buildNotes(raw: RawRelease[], limit = 30): ReleaseNote[] {
    // commit nào nằm ở bản ĐÃ CÀI nào — để nối bản vá với thay đổi nó thay.
    const shippedIn: { h: string; version: string }[] = [];
    for (const r of raw) if (r.status === "ok" && r.version) for (const c of r.commits) shippedIn.push({ h: c.h, version: r.version });
    const versionOf = (h: string) => shippedIn.find((x) => sameCommit(x.h, h))?.version;
    // thay đổi nào đã bị một bản vá (đã cài) thay.
    const fixedIn = new Map<string, string>();
    for (const r of raw) {
        if (r.status !== "ok" || !r.version) continue;
        for (const c of r.commits) if (c.fixes) fixedIn.set(c.fixes, r.version);
    }
    const fixedVersion = (h: string) => { for (const [bad, v] of fixedIn) if (sameCommit(bad, h)) return v; return undefined; };

    return raw.slice(-limit).reverse().map((r) => {
        const items: NoteItem[] = r.commits.map((c) => {
            const { area, text } = splitSubject(c.s);
            const item: NoteItem = { h: c.h, kind: classify(c), area, text };
            if (c.fixes) item.replaces = versionOf(c.fixes) || "";
            const fv = fixedVersion(c.h);
            if (fv && fv !== r.version) item.fixed_in = fv;
            return item;
        });
        return {
            version: r.version, status: r.status, backfilled: r.source === "backfill", to: r.to,
            started_at: r.started_at ?? null, finished_at: r.finished_at ?? null, total: items.length,
            groups: KIND_ORDER.map((kind) => ({ kind, label: KIND_LABEL[kind], items: items.filter((i) => i.kind === kind) })).filter((g) => g.items.length > 0),
        };
    });
}

/** Một dòng đếm: "3 tính năng mới · 2 bản vá lỗi". */
export function countLine(note: ReleaseNote): string {
    return note.groups.map((g) => `${g.items.length} ${lower(g.label)}`).join(" · ");
}

export type PendingState = "none" | "installing" | "stuck";
/** Dấu "đang cài" còn nằm đó: dưới `stuckAfterMin` phút là đang cài, quá thì coi là lượt cài chết dở (build bị giết). */
export function pendingState(startedAt: number | null | undefined, nowSec: number, stuckAfterMin = 40): PendingState {
    if (!startedAt) return "none";
    return nowSec - startedAt > stuckAfterMin * 60 ? "stuck" : "installing";
}
