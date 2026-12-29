"use client";

// Chatbot Sỹ Anh → Cài đặt chung → Luật chat chung (22/12/2026; chuyển vào Cài đặt chung 28/12/2026): chủ shop dán luật, bot
// theo ở mọi page có bật (trả lời, chào, nhắc, lên đơn). Chỉ giám đốc — route không trả luật cho người khác nên phần này ẩn.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Card, api, btnCls, btnPrimary, inputCls, useFlash } from "../ai-chatbot/shared";
import { PAGES_HREF, SETTINGS_API, type BotData } from "./types";

// Khớp HOUSE_RULES_MAX (lib/ai-chatbot/takeover.ts) — máy chủ từ chối bản dài hơn.
const MAX = 50_000;
const TEMPLATE = `XƯNG HÔ VÀ GIỌNG
-

BÁO GIÁ
-

GIAO HÀNG VÀ TRẢ TIỀN
-

ĐỔI TRẢ, BẢO HÀNH
-

KHI KHÁCH CHÊ ĐẮT HOẶC LƯỠNG LỰ
-

CHỐT ĐƠN CẦN HỎI GÌ
-

KHÔNG ĐƯỢC NÓI
-
`;

/** Luật có sẵn trong bộ máy — chủ shop không cần viết lại, và luật dán vào không bỏ được. */
const BUILT_IN = [
    "Giá, tồn kho, chính sách chỉ nói theo hồ sơ sản phẩm, kiến thức đã duyệt và luật ở đây. Không có thì chuyển sale, không bịa.",
    "Trả lời bằng ngôn ngữ khách đang dùng.",
    "Sale vừa nhắn khách thì bot im.",
    "Khách khiếu nại hoặc đòi gặp người thì chuyển sale ngay.",
    "Một câu của khách chỉ trả lời một lần.",
    "Khách chưa chốt chỉ được nhắc trong 24 giờ Facebook cho phép, không nhắc lúc nửa đêm theo giờ của khách.",
    "Bot gửi xong câu nào cũng đánh dấu hội thoại chưa đọc trên Pancake để sale xem lại.",
    "Khách chỉ gửi ghi âm thì bot nhờ khách nhắn chữ, gửi ghi âm lần nữa thì chuyển sale.",
    "Khách xin nói tiếng khác (Hindi, Urdu, Ả Rập…) thì bot đổi hẳn sang tiếng đó.",
    "Số lượng không có trong bảng giá thì bot không tự tính, chuyển sale báo giá.",
];

type Heading = { title: string; start: number; end: number; tag: boolean };

/**
 * Mục lục của bộ luật: dòng viết HOA toàn bộ (tên phần) và dòng thẻ thị trường "=== … ===". Bộ luật dài vài chục nghìn ký tự —
 * bấm tên phần là ô soạn nhảy tới đúng chỗ, khỏi kéo tìm.
 */
function outline(text: string): Heading[] {
    const out: Heading[] = [];
    let pos = 0;
    for (const line of text.split("\n")) {
        const t = line.trim();
        const tag = /^={2,}.*={2,}$/.test(t);
        const caps = t.length >= 3 && t.length <= 90 && !/^[-•*\d]/.test(t) && /\p{L}/u.test(t) && t === t.toUpperCase() && t !== t.toLowerCase();
        if (tag || caps) out.push({ title: tag ? t.replace(/^=+\s*|\s*=+$/g, "") : t, start: pos, end: pos + line.length, tag });
        pos += line.length + 1;
    }
    return out;
}

/** Phần phụ thu gọn được (lưu ý, luật có sẵn) — nhường chỗ cho ô soạn. */
function Fold({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <details className="group rounded-xl border border-border bg-card">
            <summary className="cursor-pointer list-none rounded-xl px-3 py-2.5 text-sm font-semibold outline-none ring-orange-400 focus-visible:ring-2 md:px-4">
                <span className="mr-1.5 inline-block text-muted-foreground transition-transform group-open:rotate-90" aria-hidden>›</span>{title}
            </summary>
            <div className="border-t border-border/60 px-3 py-3 md:px-4">{children}</div>
        </details>
    );
}

export function RulesSection({ data, reload, onTest }: { data: BotData; reload: () => Promise<void>; onTest: () => void }) {
    const [text, setText] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const flash = useFlash();
    const saved = data.house_rules || "";
    const value = text ?? saved;
    const dirty = text !== null && text.trim() !== saved.trim();
    useEffect(() => {
        if (!dirty) return;
        const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);
    const save = async () => {
        setBusy(true);
        try {
            await api(SETTINGS_API, { method: "PUT", json: { settings: { house_rules: value.trim() } } });
            flash.ok("Đã lưu. Bot theo luật mới từ tin khách kế tiếp");
            await reload();
            setText(null);
        } catch (e) { flash.err(e); } finally { setBusy(false); }
    };
    const over = value.length > MAX;
    const area = useRef<HTMLTextAreaElement>(null);
    const heads = useMemo(() => outline(value), [value]);
    const jump = (h: Heading) => {
        const el = area.current;
        if (!el) return;
        // Đặt con trỏ rồi mới focus: trình duyệt tự cuộn ô soạn tới con trỏ. Sau đó bôi cả dòng tên phần cho dễ thấy.
        el.blur(); el.setSelectionRange(h.start, h.start); el.focus(); el.setSelectionRange(h.start, h.end);
    };
    const pct = Math.min(100, Math.round((value.length / MAX) * 100));
    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div className="min-w-0 space-y-3">
                <Card title="Luật chat chung cho mọi page" actions={!value.trim() && data.can_manage
                    ? <button type="button" className={btnCls} onClick={() => setText(TEMPLATE)}>Chèn khung có sẵn</button> : null}>
                    <textarea ref={area} className={cn(inputCls, "h-[68vh] min-h-80 resize-y text-[13px] leading-relaxed", over && "border-rose-400")} aria-label="Luật chat chung" disabled={!data.can_manage}
                        value={value} onChange={(e) => setText(e.target.value)} placeholder="Dán luật chat vào đây. Viết tiếng Việt bình thường, bot tự áp dụng cho khách nói tiếng khác." />
                    {/* Thanh lưu dính đáy màn hình: luật dài, không phải kéo xuống mới thấy nút Lưu. */}
                    <div className="sticky bottom-0 -mx-3 -mb-3 mt-2 flex flex-wrap items-center gap-3 rounded-b-xl border-t border-border/60 bg-card px-3 py-2.5 md:-mx-4 md:-mb-4 md:px-4">
                        <button type="button" className={btnPrimary} disabled={busy || !dirty || over || !data.can_manage} onClick={save}>{busy ? "Đang lưu…" : "Lưu luật"}</button>
                        {dirty && <button type="button" className={btnCls} onClick={() => setText(null)}>Bỏ thay đổi</button>}
                        {dirty && <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Chưa lưu</span>}
                        <div className="ml-auto flex items-center gap-2">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
                                <div className={cn("h-full rounded-full", over ? "bg-rose-500" : pct >= 90 ? "bg-amber-500" : "bg-emerald-500")} style={{ width: `${pct}%` }} />
                            </div>
                            <span className={cn("text-xs tabular-nums", over ? "font-medium text-rose-600" : "text-muted-foreground")}>
                                {value.length.toLocaleString("vi-VN")} trên {MAX.toLocaleString("vi-VN")} ký tự{over ? `, dư ${(value.length - MAX).toLocaleString("vi-VN")}` : ""}
                            </span>
                        </div>
                    </div>
                    {flash.node && <div className="mt-5">{flash.node}</div>}
                </Card>
            </div>
            <div className="space-y-3">
                {heads.length > 1 && (
                    <Card title={`Mục lục (${heads.length} phần)`} className="lg:sticky lg:top-4">
                        <ol className="max-h-[52vh] space-y-0.5 overflow-y-auto text-sm">
                            {heads.map((h) => (
                                <li key={h.start}>
                                    <button type="button" onClick={() => jump(h)} title={h.title}
                                        className={cn("block w-full truncate rounded-md px-2 py-1 text-left outline-none ring-orange-400 hover:bg-muted focus-visible:ring-2",
                                            h.tag ? "text-xs text-sky-700 dark:text-sky-400" : "text-muted-foreground hover:text-foreground")}>
                                        {h.title}
                                    </button>
                                </li>
                            ))}
                        </ol>
                    </Card>
                )}
                <Fold title="Lưu ý khi viết">
                    <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
                        <li>Luật đi kèm mọi câu bot soạn. Luật càng dài thì tiền AI mỗi câu càng cao, nên bỏ đoạn trùng lặp.</li>
                        <li>Con số ghi ở đây bot được phép nói với khách. Giá vốn và mức giảm tối đa thì đừng ghi vào.</li>
                        <li>Giá và mô tả từng món để ở <Link className="underline" href="/talpha/products">hồ sơ sản phẩm</Link>, không chép vào đây.</li>
                        <li>Điều chỉ đúng với một page thì ghi ở luật riêng của <Link className="underline" href={PAGES_HREF}>page đó</Link>.</li>
                        <li>Đoạn chỉ đúng với vài nước thì đặt dưới một dòng thẻ, ví dụ <code>=== CHỈ THỊ TRƯỜNG: US, AU ===</code> hoặc <code>=== TRỪ THỊ TRƯỜNG: US, AU ===</code>. Hết đoạn riêng ghi <code>=== MỌI THỊ TRƯỜNG ===</code>.</li>
                        <li>Tên mỗi phần viết HOA cả dòng thì hiện ở Mục lục.</li>
                        <li>Xoá trắng rồi lưu thì bot quay về bộ luật gốc.</li>
                        <li>Sửa xong nên <button type="button" className="underline" onClick={onTest}>chạy thử</button> vài câu.</li>
                    </ul>
                </Fold>
                <Fold title="Bot luôn theo, không cần ghi">
                    <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">{BUILT_IN.map((x) => <li key={x}>{x}</li>)}</ul>
                </Fold>
            </div>
        </div>
    );
}
