"use client";

// Chatbot Sỹ Anh → Chạy thử (22/12/2026): chọn page rồi chat như khách — dùng chung phần Chạy thử của Cài đặt theo page.
import { useMemo } from "react";
import SearchableSelect from "@/components/ui/searchable-select";
import { useUrlParam } from "../../url-state";
import { Empty, ErrorBox, Loading, useApi, useFlash } from "../ai-chatbot/shared";
import { PageTest } from "../ai-chatbot/pages/page-test";
import { BOT_API, LEVEL_LABELS, type BotData } from "./types";
import { Toast } from "./toast";

export default function ChatbotTestTab() {
    const { data, error } = useApi<BotData>(BOT_API);
    const [param, setParam] = useUrlParam("page_id");
    const flash = useFlash();
    const pages = useMemo(() => data?.pages || [], [data]);
    const page = pages.find((p) => p.page_id === param) || pages[0] || null;
    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;
    if (!page) return <Empty>Thêm page ở mục Page trước, rồi quay lại chạy thử.</Empty>;
    const product = data.products.find((x) => x.key === page.product_key);
    return (
        <div className="mx-auto max-w-4xl space-y-3">
            <div className="flex flex-wrap items-center gap-3">
                <SearchableSelect className="w-full sm:w-80" ariaLabel="Page để chạy thử" placeholder="Chọn page" value={page.page_id} onChange={setParam}
                    options={pages.map((p) => ({ value: p.page_id, label: p.name, hint: `${p.market || "chưa gán nước"} · ${LEVEL_LABELS[p.level]}` }))} />
                <p className="text-sm text-muted-foreground">
                    {product ? `Sản phẩm chính: ${product.name}${page.product_ready ? "" : " (bot chưa dùng được)"}` : "Page chưa chọn sản phẩm chính"}
                    {page.opening ? "" : ". Chào khách mới đang tắt"}
                </p>
            </div>
            <Toast>{flash.node}</Toast>
            <PageTest key={page.page_id} page={page} flash={flash} followupHours={data.followup_hours} />
        </div>
    );
}
