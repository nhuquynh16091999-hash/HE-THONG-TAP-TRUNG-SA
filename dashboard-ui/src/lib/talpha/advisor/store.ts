// Sổ bản tham mưu trong Postgres (bảng advisor_briefs, migration 0020).
import { query } from "@/lib/db";
import type { Brief } from "./brief";

export type BriefRow = {
    id: number; brief_date: string; created_at: string; triggered_by: string; source: string; model: string | null; note: string;
    content: Brief; task_state: Record<string, { done_at: string; by: string }>;
};
const COLUMNS = `id, to_char(brief_date, 'YYYY-MM-DD') AS brief_date, created_at, triggered_by, source, model, note, content, task_state`;

export async function insertBrief(b: { date: string; by: string; source: string; model: string | null; note: string; content: Brief; digest: unknown }): Promise<BriefRow> {
    const rows = await query<BriefRow>(`
        INSERT INTO advisor_briefs (brief_date, triggered_by, source, model, note, content, digest)
        VALUES (@date::date, @by, @source, @model, @note, @content::jsonb, @digest::jsonb) RETURNING ${COLUMNS}`,
        { date: b.date, by: b.by, source: b.source, model: b.model, note: b.note, content: JSON.stringify(b.content), digest: JSON.stringify(b.digest) });
    return rows[0];
}

/** Bản mới nhất của một ngày; không truyền ngày thì bản mới nhất nói chung. */
export async function latestBrief(date?: string | null): Promise<BriefRow | null> {
    const rows = date
        ? await query<BriefRow>(`SELECT ${COLUMNS} FROM advisor_briefs WHERE brief_date = @date::date ORDER BY id DESC LIMIT 1`, { date })
        : await query<BriefRow>(`SELECT ${COLUMNS} FROM advisor_briefs ORDER BY brief_date DESC, id DESC LIMIT 1`);
    return rows[0] || null;
}

/** Bản tóm số đã đưa cho AI khi lập bản này — căn cứ để soát số AI viết (`verify.ts`). Không gửi ra trình duyệt. */
export async function briefDigest(id: number): Promise<unknown | null> {
    const rows = await query<{ digest: unknown }>(`SELECT digest FROM advisor_briefs WHERE id = @id`, { id });
    return rows[0]?.digest ?? null;
}

/** Các ngày đã có bản tham mưu (30 ngày gần nhất), mới trước. */
export async function briefDates(): Promise<string[]> {
    const rows = await query<{ d: string }>(`
        SELECT DISTINCT to_char(brief_date, 'YYYY-MM-DD') AS d FROM advisor_briefs
        WHERE brief_date > current_date - 30 ORDER BY d DESC`);
    return rows.map((r) => r.d);
}

/** Tích / bỏ tích một việc của một bản. Trả bản sau khi ghi; null khi không có bản đó. */
export async function setTaskDone(id: number, taskId: string, done: boolean, by: string): Promise<BriefRow | null> {
    const rows = done
        ? await query<BriefRow>(`
            UPDATE advisor_briefs SET task_state = task_state || jsonb_build_object(@task::text, jsonb_build_object('done_at', now(), 'by', @by::text))
            WHERE id = @id RETURNING ${COLUMNS}`, { id, task: taskId, by })
        : await query<BriefRow>(`UPDATE advisor_briefs SET task_state = task_state - @task::text WHERE id = @id RETURNING ${COLUMNS}`, { id, task: taskId });
    return rows[0] || null;
}
