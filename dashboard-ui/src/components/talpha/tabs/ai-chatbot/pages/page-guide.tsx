"use client";

// Cài đặt theo page → Hướng dẫn (29/11/2026, user: "thêm 1 tab hướng dẫn ở sau cùng, để hướng dẫn mỗi lần cấu hình cho page mới").
// Các bước cấu hình một page mới theo đúng thứ tự nên làm; mỗi bước tự soát đã xong chưa bằng dữ liệu THẬT của page (kết nối, kiến
// thức, ảnh, cài đặt, câu hỏi mẫu, công tắc AI) và có nút mở thẳng tab cần làm. Chỉ đọc — không lưu gì.
import type { ReactNode } from "react";
import { CheckCircle2, Circle, CircleDashed } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, Loading, btnCls, useApi } from "../shared";
import type { PageItem, PageTab } from "./types";

type Status = "done" | "todo" | "optional";
type Step = { title: string; status: Status; summary: ReactNode; how: ReactNode[]; go?: [PageTab, string] };

type SettingsData = {
    settings: Record<string, any>;
    general: { mode?: string; telegram_on?: boolean; postal_markets?: string[]; order_markets?: string[]; orders?: { enabled?: boolean } };
};
type ImagesData = { images: { id: number; kind: string; enabled: boolean; entry_id: number | null }[] };
type TestsData = { cases: unknown[] };

const ICON: Record<Status, ReactNode> = {
    done: <CheckCircle2 className="h-5 w-5 text-emerald-500" />,
    todo: <Circle className="h-5 w-5 text-amber-500" />,
    optional: <CircleDashed className="h-5 w-5 text-muted-foreground" />,
};
const LABEL: Record<Status, string> = { done: "Xong", todo: "Cần làm", optional: "Tuỳ chọn" };

export function PageGuide({ page, onGo }: { page: PageItem; onGo: (tab: PageTab) => void }) {
    const id = encodeURIComponent(page.page_id);
    const st = useApi<SettingsData>(`/api/talpha/ai-chatbot/pages?settings=${id}`);
    const im = useApi<ImagesData>(`/api/talpha/ai-chatbot/images?page_id=${id}`);
    const ts = useApi<TestsData>(`/api/talpha/ai-chatbot/tests?page_id=${id}`);
    if (!st.data && !st.error) return <Loading />;

    const s = st.data?.settings || {};
    const g = st.data?.general || {};
    const images = (im.data?.images || []).filter((x) => x.enabled);
    const productImages = images.filter((x) => x.kind === "product").length;
    const cases = ts.data?.cases.length || 0;
    const mode = (s.mode || g.mode || "shadow") as string;
    const liveList: string[] = Array.isArray(s.live_test_conversations) ? s.live_test_conversations : [];
    const orders = s.orders || {};
    const ordersOn = orders.enabled === true;
    const ordersReady = ordersOn && Array.isArray(orders.products) && orders.products.length > 0 && orders.products.every((p: { name?: string }) => (p.name || "").trim());
    const ownSettings = ["voice", "handoff_message", "handoff_enabled", "active_hours", "forbidden_topics", "persona"].filter((k) => s[k] !== undefined && s[k] !== "").length;

    const steps: Step[] = [
        {
            title: "Kết nối page",
            status: page.market && page.has_page_token ? "done" : "todo",
            summary: <>Nước: <b>{page.market || "chưa gán"}</b> · token page: <b>{page.has_page_token ? "có" : "chưa có"}</b></>,
            how: [
                <>Page mới nối Pancake chưa có trong danh sách → cột trái bấm <b>Thêm page</b> → <b>Tải lại từ Pancake</b>.</>,
                <>Token page máy tự đọc mỗi 30 phút từ tài khoản Pancake là admin của page; chưa có token thì AI chỉ chạy thử, không gửi được.</>,
                <>Nước tự gán theo tên camp quảng cáo — chưa có nước thì AI không dùng được sản phẩm POS của nước đó. Camp đặt tên lệch quy ước
                    (page hiện “Chưa gán nước”) →<b>Tổng quan</b> → ô <b>Nước</b> chọn tay.</>,
            ],
            go: ["overview", "Mở Tổng quan"],
        },
        {
            title: "Nạp kiến thức",
            status: (page.kb_total || 0) > 0 ? "done" : "todo",
            summary: <>{page.kb_total || 0} mục riêng của page · trả lời nhanh {page.qr_active || 0} câu · tự học từ tin nhắn {page.chat_kb || 0} mục</>,
            how: [
                <>Trên Pancake: <b>Cài đặt page → Trả lời nhanh → Xuất Excel</b>, rồi tab Kiến thức → <b>Tải file</b>.</>,
                <>Bấm <b>Học từ tin nhắn</b>: máy lấy nội dung tin chào hàng / tin mẫu page hay gửi làm kiến thức (và lấy luôn ảnh trong đó).</>,
                <>Còn thiếu gì (chính sách đổi trả, cách dùng, FAQ) thì <b>Thêm mục</b> tay. Sản phẩm + giá lấy từ POS — nút <b>Đồng bộ sản phẩm POS</b> ở mục dùng chung.</>,
            ],
            go: ["knowledge", "Mở Kiến thức"],
        },
        {
            title: "Ảnh sản phẩm",
            status: productImages > 0 ? "done" : "todo",
            summary: <>{productImages} ảnh sản phẩm · {images.length - productImages} ảnh phản hồi của khách</>,
            how: [
                <>Ảnh trong tin chào hàng tự về đây khi bấm <b>Học từ tin nhắn</b> — xem lại, ảnh nào không phải ảnh sản phẩm thì đổi loại hoặc xoá.</>,
                <>Ảnh chưa gắn sản phẩm = ảnh chung: AI gửi khi khách <b>xin xem ảnh</b>. Gắn với mục sản phẩm thì AI còn tự gửi khi trả lời về sản phẩm đó.</>,
                <>Ảnh phản hồi của khách: che tên / ảnh đại diện / SĐT trước khi tải lên.</>,
            ],
            go: ["images", "Mở Ảnh"],
        },
        {
            title: "Cài đặt riêng (giọng, câu chờ, giờ làm việc…)",
            status: ownSettings > 0 ? "done" : "optional",
            summary: ownSettings > 0 ? <>Đã đặt riêng {ownSettings} mục — phần còn lại theo cài đặt chung</> : <>Đang theo cài đặt chung — được, nếu page không cần gì khác</>,
            how: [
                <><b>Giọng của page</b>: xưng hô, ngôn ngữ chính (câu khách quá ngắn thì AI trả lời bằng ngôn ngữ này), lời chào.</>,
                <><b>Câu chờ khi chuyển Sale</b>: viết như người của shop (“đợi em kiểm tra rồi báo ngay”), đừng nhắc “nhân viên”, “AI”.</>,
                <><b>Tag trên Pancake</b> phải tạo sẵn trên Pancake. <b>Chủ đề AI không được trả lời</b>: giá sỉ, đại lý, cam kết chữa bệnh…</>,
            ],
            go: ["settings", "Mở Cài đặt"],
        },
        {
            title: "AI tự lên đơn",
            status: ordersReady ? "done" : ordersOn ? "todo" : "optional",
            summary: !ordersOn ? <>Đang tắt — khách chốt đơn thì AI gửi câu chờ và chuyển Sale hỏi thông tin, lên đơn</>
                : ordersReady ? <>Đang bật · {orders.products.length} sản phẩm đã đặt tên gọi — AI tự tạo đơn POS</> : <>Đang bật nhưng chưa chọn sản phẩm / chưa đặt tên gọi — AI vẫn hỏi thông tin khách, xong gửi Sale lên đơn tay (chưa tự tạo đơn POS)</>,
            how: [
                <>Tab Cài đặt → <b>AI tự lên đơn</b>: tick bật, chọn sản phẩm page bán, đặt <b>tên gọi với khách</b> (trên POS thường chỉ là mã “093”).</>,
                <>Page chào giá combo (vd 2 set = 15.999) thì bấm <b>Giá combo</b> khai đúng số đó — không khai thì AI tính giá POS × số lượng.</>,
                <>{page.market && (g.postal_markets || []).includes(page.market) ? "Mã bưu chính máy tự tra từ địa chỉ — khách không cần nhớ mã. " : ""}Đơn tạo ở trạng thái “Mới”, Sale nhận Telegram rồi xác nhận trên POS.</>,
            ],
            go: ["settings", "Mở Cài đặt"],
        },
        {
            title: "Chạy thử",
            status: cases > 0 ? "done" : "todo",
            summary: <>{cases} câu trong bộ câu hỏi mẫu</>,
            how: [
                <>Hỏi thử như khách thật: giá, ship mấy ngày, hàng thật không, <b>xin ảnh</b>, chốt đơn (“lấy 2 set”), đưa địa chỉ thiếu / sai. Chạy thử không gửi gì cho khách.</>,
                <>Câu trả lời sai / thiếu → sửa kiến thức rồi hỏi lại. Lưu các câu hay gặp vào <b>Bộ câu hỏi mẫu</b> — sửa xong bấm <b>Chạy cả bộ</b> để soát lại một lượt.</>,
            ],
            go: ["test", "Mở Chạy thử"],
        },
        {
            title: "Bật AI cho page",
            status: page.on && mode === "live" && !liveList.length ? "done" : "todo",
            summary: !page.on ? <>Công tắc AI của page đang <b>tắt</b></>
                : mode !== "live" ? <>Đang bật ở chế độ <b>thử</b> — AI soạn nhưng không gửi; xem câu soạn ở Nhật ký AI</>
                    : liveList.length ? <>Gửi thật cho <b>{liveList.length} hội thoại thử</b> — chưa mở cho mọi khách</>
                        : <>Đang <b>gửi thật cho mọi khách</b></>,
            how: [
                <><b>1. Thử:</b> Cài đặt → Chế độ = “Thử”, bật công tắc AI (góc trên) → đọc <b>Nhật ký AI</b> 1–2 ngày xem AI định trả lời gì.</>,
                <><b>2. Một hội thoại thật:</b> Chế độ = “Gửi thật”, tick “Chỉ gửi thật cho vài hội thoại thử”, dán mã hội thoại của nick mình → nhắn page thử (AI trả lời sau khoảng 1 phút).</>,
                <><b>3. Mọi khách:</b> xoá danh sách hội thoại thử. AI tự im ở hội thoại có tag tạm dừng, đã giao Sale, hoặc POS / bot của page trả lời trước. Đừng bật cùng page với bot AI Sale cũ.</>,
                ...(g.telegram_on === false ? [<span key="tg" className="text-amber-700 dark:text-amber-400">Telegram báo Sale đang tắt (Cài đặt chung) — bật để Sale biết khi AI chuyển hội thoại / lên đơn.</span>] : []),
            ],
            go: ["settings", "Mở Cài đặt"],
        },
    ];
    const done = steps.filter((x) => x.status === "done").length;
    const need = steps.filter((x) => x.status === "todo").length;

    return (
        <Card title={<span>Cấu hình page mới — {done}/{steps.length} bước xong{need ? ` · còn ${need} bước cần làm` : ""}</span>}>
            <ol className="space-y-3">
                {steps.map((x, i) => (
                    <li key={x.title} className={cn("rounded-lg border p-3", x.status === "todo" ? "border-amber-300 dark:border-amber-500/40" : "border-border")}>
                        <div className="flex flex-wrap items-center gap-2">
                            {ICON[x.status]}
                            <span className="text-sm font-semibold">{i + 1}. {x.title}</span>
                            <span className={cn("rounded-full px-2 py-0.5 text-[11px]",
                                x.status === "done" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                    : x.status === "todo" ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "bg-muted text-muted-foreground")}>{LABEL[x.status]}</span>
                            {x.go && <button type="button" className={cn(btnCls, "ml-auto px-2 py-1 text-xs")} onClick={() => onGo(x.go![0])}>{x.go[1]}</button>}
                        </div>
                        <p className="mt-1 pl-7 text-xs text-muted-foreground">{x.summary}</p>
                        <ul className="mt-1.5 list-disc space-y-0.5 pl-12 text-xs">{x.how.map((h, j) => <li key={j}>{h}</li>)}</ul>
                    </li>
                ))}
            </ol>
            <p className="mt-3 text-[11px] text-muted-foreground">Làm nhanh hơn: page bán cùng sản phẩm với một page đã cấu hình thì bấm <b>Sao chép từ page khác</b> (góc trên) để lấy kiến thức, ảnh, cài đặt — rồi chỉ cần chạy thử và bật.</p>
        </Card>
    );
}
