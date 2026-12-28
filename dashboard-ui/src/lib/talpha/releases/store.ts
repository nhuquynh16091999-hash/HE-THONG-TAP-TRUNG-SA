import fs from "fs";
import path from "path";
import { REPO_ROOT } from "../config-path";
import type { RawRelease } from "./notes";

/** Sổ bản cập nhật do ops/releases/record.py ghi lúc deploy (ngoài git). Máy chưa deploy bằng script đó thì chưa có sổ. */
const DIR = process.env.TALPHA_RELEASES_DIR || path.join(REPO_ROOT, "data", "releases");

export function readReleases(): { releases: RawRelease[]; exists: boolean } {
    let text: string;
    try {
        text = fs.readFileSync(path.join(DIR, "releases.jsonl"), "utf8");
    } catch {
        return { releases: [], exists: false };
    }
    const releases: RawRelease[] = [];
    for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        try {
            const r = JSON.parse(line);
            if (r && typeof r.to === "string" && Array.isArray(r.commits)) releases.push(r as RawRelease);
        } catch { /* một dòng hỏng không làm mất cả sổ */ }
    }
    return { releases, exists: true };
}

/** Giờ bắt đầu (giây) của lượt cài đang dở — null = không có lượt nào đang cài. */
export function readPendingStart(): number | null {
    try {
        const p = JSON.parse(fs.readFileSync(path.join(DIR, "pending.json"), "utf8"));
        return Number(p?.started_at) || null;
    } catch {
        return null;
    }
}

/** Sổ đề xuất chờ duyệt của agent (ops/agent/proposals.py). Chưa có file = agent chưa đề xuất gì. */
const AGENT_DIR = process.env.TALPHA_AGENT_DIR || path.join(REPO_ROOT, "data", "agent");

export function readProposalsRaw(): unknown {
    try {
        return JSON.parse(fs.readFileSync(path.join(AGENT_DIR, "proposals.json"), "utf8"));
    } catch {
        return [];
    }
}
