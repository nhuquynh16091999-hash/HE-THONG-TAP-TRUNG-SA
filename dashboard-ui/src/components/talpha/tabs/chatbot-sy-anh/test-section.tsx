"use client";

// Chatbot Sỹ Anh → Cài đặt chung → Chạy thử (22/12/2026; chuyển vào Cài đặt chung 28/12/2026): chọn page rồi chat như khách —
// dùng chung phần Chạy thử của Cài đặt theo page. Page đang chọn nằm ở tham số ?page_id= trên địa chỉ trang.
import Link from "next/link";
import SearchableSelect from "@/components/ui/searchable-select";
import { useUrlParam } from "../../url-state";
import { Empty, useFlash } from "../ai-chatbot/shared";
import { PageTest } from "../ai-chatbot/pages/page-test";
import { LEVEL_LABELS, PAGES_HREF, type BotData } from "./types";
import { Toast } from "./toast";

export function TestSection({ data }: { data: BotData }) {
    const [param, setParam] = useUrlParam("page_id");
    const flash = useFlash();
    const pages = data.pages;
    const page = pages.find((p) => p.page_id === param) || pages[0] || null;
    if (!page) return <Empty>Chưa có page nào để thử. <Link className="font-medium underline" href={PAGES_HREF}>Thêm page ở Tổng quan</Link> trước, rồi quay lại chạy thử.</Empty>;
    const product = data.products.find((x) => x.key === page.product_key);
    return (
        <div className="mx-auto max-w-4xl space-y-3">
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
                <span className="text-sm font-medium">Thử với page</span>
                <SearchableSelect className="w-full sm:w-80" ariaLabel="Page để chạy thử" placeholder="Chọn page" value={page.page_id} onChange={setParam}
                    options={pages.map((p) => ({ value: p.page_id, label: p.name, hint: `${p.market || "chưa gán nước"} · ${LEVEL_LABELS[p.level]}` }))} />
                <p className="text-sm text-muted-foreground">
                    {page.script.count ? `Kịch bản ${page.script.count} câu` : "Chưa tải kịch bản"}
                    {product ? `. Sản phẩm chính: ${product.name}${page.product_ready ? "" : " (bot chưa dùng được)"}` : ""}
                    {page.opening ? "" : ". Chào khách mới đang tắt"}
                </p>
            </div>
            <Toast>{flash.node}</Toast>
            <PageTest key={page.page_id} page={page} flash={flash} followupHours={data.followup_hours} />
        </div>
    );
}
