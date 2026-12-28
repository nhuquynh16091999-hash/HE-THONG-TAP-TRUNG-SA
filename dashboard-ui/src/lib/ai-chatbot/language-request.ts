// ═══════════════════════════════════════════════════════════════════
// Chatbot Sỹ Anh — khách XIN ĐỔI NGÔN NGỮ (28/12/2026, luật chat của chủ shop: khách nói "My language Hindi", "Urdu please",
// "can you speak Arabic", "Bengali me bolo" thì từ đó viết hẳn bằng ngôn ngữ đó, bằng chữ viết của nó — không "I'll continue in
// English"). THUẦN: chỉ đọc chữ khách, không gọi AI. Khách chỉ nói "no English" mà không gọi tên ngôn ngữ nào → null (luật chat dặn
// bot hỏi lại khách muốn ngôn ngữ nào).
// ═══════════════════════════════════════════════════════════════════
import { normalizeText } from "./text";

/** Tên ngôn ngữ khách hay gõ → mã ISO 639-1. Tên NƯỚC ("Indonesia", "Japan") không tính — "I live in Indonesia" không phải xin đổi tiếng. */
const NAMES: Record<string, string> = {
    hindi: "hi", urdu: "ur", arabic: "ar", arabi: "ar", bengali: "bn", bangla: "bn", nepali: "ne", tamil: "ta", malayalam: "ml",
    sinhala: "si", sinhalese: "si", tagalog: "tl", filipino: "tl", english: "en", indonesian: "id", bahasa: "id",
    malay: "ms", melayu: "ms", chinese: "zh", mandarin: "zh", japanese: "ja", korean: "ko", thai: "th", vietnamese: "vi",
    persian: "fa", farsi: "fa", pashto: "ps", french: "fr", spanish: "es", russian: "ru", swahili: "sw", amharic: "am", burmese: "my",
};
/** Từ cho thấy khách đang XIN nói ngôn ngữ đó (không phải chỉ nhắc tới): "speak", "please", "only", "bolo", "my language"… */
const STRONG_CUES = new Set(["language", "speak", "speaking", "talk", "reply", "write", "type", "translate", "please", "pls", "plz", "only", "bolo", "mein"]);
const CUES = new Set([...STRONG_CUES, "chat", "message", "use", "understand", "know", "po", "lang"]);
/** Phủ định đứng trước tên ngôn ngữ: "no english", "not english", "don't know english" ("t" = đuôi n't) → KHÔNG phải xin tiếng đó. */
const NEGATIONS = new Set(["no", "not", "dont", "cant", "cannot", "never", "without", "t"]);
const MAX_WORDS = 10;

/** Một tin của khách có xin đổi ngôn ngữ không → mã ngôn ngữ; không → null. Chỉ xét tin NGẮN (≤ 10 từ). */
export function languageRequestIn(text: string): string | null {
    const words = normalizeText(String(text || "")).split(" ").filter(Boolean);
    if (!words.length || words.length > MAX_WORDS) return null;
    for (let i = 0; i < words.length; i++) {
        const code = NAMES[words[i]];
        if (!code) continue;
        // Phủ định trong 3 từ ngay trước (dừng ở tên ngôn ngữ khác: "no english, hindi please" → phủ định thuộc về English).
        let negated = false;
        for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
            if (NAMES[words[j]]) break;
            if (NEGATIONS.has(words[j])) { negated = true; break; }
        }
        if (negated) continue;
        const others = words.filter((_, j) => j !== i);
        // "hindi" trong tiếng Tagalog nghĩa là "không" ("Hindi", "hindi po", "hindi na") → chỉ nhận khi có từ xin RÕ ("Hindi please", "my language Hindi").
        if (words[i] === "hindi" ? others.some((w) => STRONG_CUES.has(w)) : !others.length || others.some((w) => CUES.has(w))) return code;
    }
    return null;
}

/** Ngôn ngữ khách xin GẦN NHẤT trong cả hội thoại (tin khách, cũ → mới). Chưa từng xin → null. */
export function requestedLanguage(customerTexts: string[]): string | null {
    for (const t of [...customerTexts].reverse()) {
        const code = languageRequestIn(t);
        if (code) return code;
    }
    return null;
}

/** Chữ viết riêng của ngôn ngữ (soát câu AI viết có đúng chữ không — bộ đoán ngôn ngữ chung không biết các chữ này). */
const SCRIPTS: Record<string, RegExp> = {
    hi: /[\u0900-\u097f]/, ne: /[\u0900-\u097f]/, bn: /[\u0980-\u09ff]/, ta: /[\u0b80-\u0bff]/, ml: /[\u0d00-\u0d7f]/, si: /[\u0d80-\u0dff]/,
    ur: /[\u0600-\u06ff]/, fa: /[\u0600-\u06ff]/, ps: /[\u0600-\u06ff]/, am: /[\u1200-\u137f]/, my: /[\u1000-\u109f]/, ru: /[\u0400-\u04ff]/,
};
/** Ngôn ngữ này có chữ viết riêng mà bộ soát chung không đoán được không. */
export const hasOwnScript = (language: string | null | undefined) => !!SCRIPTS[String(language || "").toLowerCase().slice(0, 2)];
/** Câu có chữ của ngôn ngữ đó không (ngôn ngữ không có trong bảng → true: không soát). */
export function writtenInScript(text: string, language: string | null | undefined): boolean {
    const re = SCRIPTS[String(language || "").toLowerCase().slice(0, 2)];
    return !re || re.test(String(text || ""));
}
