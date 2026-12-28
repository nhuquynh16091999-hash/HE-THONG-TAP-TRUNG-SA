"use client";

// Chatbot Sỹ Anh → Cài đặt chung → Luật chat chung (22/12/2026; chuyển vào Cài đặt chung 28/12/2026): chủ shop dán luật, bot
// theo ở mọi page có bật (trả lời, chào, nhắc, lên đơn). Chỉ giám đốc — route không trả luật cho người khác nên phần này ẩn.
import { useEffect, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Card, api, btnCls, btnPrimary, inputCls, useFlash } from "../ai-chatbot/shared";
import { PAGES_HREF, SETTINGS_API, type BotData } from "./types";

const MAX = 30_000;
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
    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0 space-y-3">
                <Card title="Luật chat chung cho mọi page" actions={!value.trim() && data.can_manage
                    ? <button type="button" className={btnCls} onClick={() => setText(TEMPLATE)}>Chèn khung có sẵn</button> : null}>
                    <textarea className={cn(inputCls, "min-h-[55vh] leading-relaxed", over && "border-rose-400")} aria-label="Luật chat chung" disabled={!data.can_manage}
                        value={value} onChange={(e) => setText(e.target.value)} placeholder="Dán luật chat vào đây. Viết tiếng Việt bình thường, bot tự áp dụng cho khách nói tiếng khác." />
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                        <button type="button" className={btnPrimary} disabled={busy || !dirty || over || !data.can_manage} onClick={save}>{busy ? "Đang lưu…" : "Lưu luật"}</button>
                        {dirty && <button type="button" className={btnCls} onClick={() => setText(null)}>Bỏ thay đổi</button>}
                        {dirty && <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Chưa lưu</span>}
                        <span className={cn("ml-auto text-xs tabular-nums", over ? "font-medium text-rose-600" : "text-muted-foreground")}>{value.length.toLocaleString("vi-VN")} trên {MAX.toLocaleString("vi-VN")} ký tự</span>
                    </div>
                    {flash.node && <div className="mt-2">{flash.node}</div>}
                </Card>
            </div>
            <div className="space-y-3">
                <Card title="Lưu ý khi viết">
                    <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
                        <li>Con số ghi ở đây bot được phép nói với khách. Giá vốn và mức giảm tối đa thì đừng ghi vào.</li>
                        <li>Giá và mô tả từng món để ở <Link className="underline" href="/talpha/products">hồ sơ sản phẩm</Link>, không chép vào đây.</li>
                        <li>Điều chỉ đúng với một page thì ghi ở luật riêng của <Link className="underline" href={PAGES_HREF}>page đó</Link>.</li>
                        <li>Đoạn chỉ đúng với vài nước thì đặt dưới một dòng thẻ, ví dụ <code>=== CHỈ THỊ TRƯỜNG: US, AU ===</code> hoặc <code>=== TRỪ THỊ TRƯỜNG: US, AU ===</code>. Hết đoạn riêng ghi <code>=== MỌI THỊ TRƯỜNG ===</code>.</li>
                        <li>Xoá trắng rồi lưu thì bot quay về bộ luật gốc.</li>
                        <li>Sửa xong nên <button type="button" className="underline" onClick={onTest}>chạy thử</button> vài câu.</li>
                    </ul>
                </Card>
                <Card title="Bot luôn theo, không cần ghi">
                    <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">{BUILT_IN.map((x) => <li key={x}>{x}</li>)}</ul>
                </Card>
            </div>
        </div>
    );
}
