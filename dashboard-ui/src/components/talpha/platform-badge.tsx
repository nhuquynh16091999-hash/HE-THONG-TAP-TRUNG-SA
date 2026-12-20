import { cn } from "@/lib/utils";
import { isTikTokAccount } from "@/lib/talpha/ad-platform";

/** Nhãn Facebook / TikTok cạnh tên tài khoản quảng cáo. */
export function PlatformBadge({ account, className }: { account: string | null | undefined; className?: string }) {
    const tiktok = isTikTokAccount(account);
    return (
        <span className={cn(
            "inline-block shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none",
            tiktok ? "bg-pink-500/15 text-pink-600 dark:text-pink-300" : "bg-blue-500/15 text-blue-600 dark:text-blue-300",
            className,
        )}>
            {tiktok ? "TikTok" : "Facebook"}
        </span>
    );
}
