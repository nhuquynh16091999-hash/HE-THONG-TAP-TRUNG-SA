"use client";

// Chatbot Sỹ Anh → Tổng quan (22/12/2026; gộp quản lý page vào đây 28/12/2026 — Sỹ Anh: "page tích hợp vào tổng quan").
// 29/12/2026 (Sỹ Anh: "lược bỏ các thành phần tổng mà thêm vào trong box page"): bỏ dải trạng thái, bảng các bước và dòng tổng — trang chỉ
// còn các box page (pages-section.tsx), mỗi box có số, tiền AI và việc cần làm của riêng page; công tắc tổng nằm trên dòng tiêu đề.
import { ErrorBox, Loading, Notice, api, fmtTime, fmtUsd, useApi, useFlash } from "../ai-chatbot/shared";
import { Switch } from "../ai-chatbot/pages/page-list";
import { BOT_API, SETTINGS_API, type BotData } from "./types";
import { PagesSection } from "./pages-section";
import { Toast } from "./toast";

export default function ChatbotOverviewTab() {
    const { data, error, reload } = useApi<BotData>(BOT_API);
    const flash = useFlash();
    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;
    const { today: t, pages } = data;
    const count = (l: string) => pages.filter((p) => p.level === l).length;
    const live = count("live");
    // Việc của từng page đã nằm trong box page; ở đây chỉ nhắc phần nối CHUNG còn thiếu (khoá AI / Pancake, luật chat, hồ sơ sản phẩm).
    const missing = data.steps.filter((s) => !s.ok && ["keys", "rules", "profiles"].includes(s.key));
    const toggle = async (on: boolean) => {
        const text = on
            ? `Bật chatbot?\n\n${live ? `${live} page đang để Gửi thật sẽ trả lời khách ngay.` : "Chưa page nào để Gửi thật, bot chỉ soạn thử, khách không nhận gì."}`
            : "Tắt chatbot ở MỌI page? Khách nhắn tới sẽ chỉ còn sale trả lời.";
        if (!window.confirm(text)) return;
        try { await api(SETTINGS_API, { method: "PUT", json: { settings: { enabled: on } } }); flash.ok(on ? "Đã bật chatbot" : "Đã tắt chatbot"); await reload(); }
        catch (e) { flash.err(e); }
    };
    const limit = data.daily_cost_limit;
    const nearLimit = !!limit && t.cost_usd >= limit * 0.8;
    const master = data.can_manage ? (
        <label className="flex items-center gap-2 text-sm font-medium">
            Chatbot {data.enabled ? "đang bật" : "đang tắt"}
            <Switch on={data.enabled} label={data.enabled ? "Tắt chatbot ở mọi page" : "Bật chatbot"} onChange={toggle} />
        </label>
    ) : null;
    return (
        // flex + gap (không dùng space-y): lớp phủ "Thêm page" của phần Các page không bị lề đẩy lệch.
        <div className="flex flex-col gap-4">
            <Toast>{flash.node}</Toast>
            {/* Chỉ hiện khi có chuyện cần biết — bình thường trang chỉ có các box page. */}
            {data.enabled && !data.worker.started && <Notice tone="warn">Máy chủ chưa chạy bộ xử lý tin nên bot chưa trả lời. Khởi động lại dashboard, vẫn vậy thì xem log máy chủ.</Notice>}
            {data.worker.last_error && <Notice tone="warn">Lỗi gần nhất lúc {fmtTime(data.worker.last_tick_at)}: {data.worker.last_error}</Notice>}
            {nearLimit && limit && <Notice tone="warn">Tiền AI hôm nay {fmtUsd(t.cost_usd)}, sắp chạm mức chặn {fmtUsd(limit)} một ngày. Chạm mức này thì bot chuyển hết cho sale.</Notice>}
            {missing.length > 0 && <Notice tone="warn">Chưa xong phần nối chung: {missing.map((s) => s.label).join(" · ")}. Xem ở Cài đặt chung và trang quản trị.</Notice>}
            <PagesSection data={data} reload={reload} flash={flash} master={master} />
        </div>
    );
}
