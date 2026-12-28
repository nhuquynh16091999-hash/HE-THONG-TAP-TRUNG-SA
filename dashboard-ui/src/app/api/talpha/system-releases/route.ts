import { NextResponse } from "next/server";
import { buildNotes, pendingState } from "@/lib/talpha/releases/notes";
import { buildProposals } from "@/lib/talpha/releases/proposals";
import { readPendingStart, readProposalsRaw, readReleases } from "@/lib/talpha/releases/store";

export const dynamic = "force-dynamic";

// ═══════════════════════════════════════════════════════════════════
// BẢN CẬP NHẬT HỆ THỐNG — 🔔 Thông báo → Cập nhật hệ thống (Sỹ Anh yêu cầu 28/12/2026). Chỉ giám đốc (API_RULES: full).
//   GET — 30 bản gần nhất (mới nhất trước) đã xếp loại, bản đang chạy, lượt cài đang dở / chết dở,
//         + đề xuất của agent đang chờ Sỹ Anh duyệt (ops/agent/proposals.py; lib/talpha/releases/proposals.ts).
// Sổ: data/releases/ do ops/releases/record.py ghi lúc deploy; xếp loại: lib/talpha/releases/notes.ts (thuần, có test).
// ═══════════════════════════════════════════════════════════════════

export async function GET() {
    try {
        const { releases, exists } = readReleases();
        const notes = buildNotes(releases, 30);
        const pendingStart = readPendingStart();
        return NextResponse.json({
            exists,
            current: notes.find((n) => n.status === "ok") || null,
            releases: notes,
            proposals: buildProposals(readProposalsRaw()),
            pending: { state: pendingState(pendingStart, Math.floor(Date.now() / 1000)), started_at: pendingStart },
        });
    } catch (e) {
        console.error("system-releases GET lỗi:", e);
        return NextResponse.json({ error: "Không đọc được sổ bản cập nhật" }, { status: 500 });
    }
}
