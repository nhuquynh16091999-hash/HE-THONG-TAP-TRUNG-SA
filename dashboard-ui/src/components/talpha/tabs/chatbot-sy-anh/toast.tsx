"use client";
import type { ReactNode } from "react";

/** Dòng báo "đã lưu" nổi ở cuối màn hình: không đẩy nội dung xuống, bấm tiếp công tắc bên cạnh không bị trượt. */
export function Toast({ children }: { children: ReactNode }) {
    if (!children) return null;
    return (
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-4 md:bottom-8">
            <div className="max-w-md rounded-lg border border-border bg-card shadow-lg">{children}</div>
        </div>
    );
}
