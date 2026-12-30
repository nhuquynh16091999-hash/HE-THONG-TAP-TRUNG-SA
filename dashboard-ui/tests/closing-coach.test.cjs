/** Agent chốt đơn (30/12/2026): chấm hội thoại, phễu, làm sạch câu trả lời AI, bản dự phòng — toàn hàm thuần. */
const assert = require("assert");
const { viewConversation, buildMetrics, renderTranscript, convCode } = require("../.test-build/closing-coach/analyze.js");
const { acceptNotes, acceptReport, batchConvs, metricsText, needsAi, noteUserPrompt, reportUserPrompt, ruleNote, ruleReport, NOTE_SYSTEM_PROMPT, REPORT_SYSTEM_PROMPT } = require("../.test-build/closing-coach/report.js");
const { resolveCoachConfig, COACH_DEFAULTS } = require("../.test-build/closing-coach/config.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const CFG = resolveCoachConfig({ slow_reply_minutes: 10, open_hours: 24, days: -5, la: 3 });
const NOW = Date.parse("2026-12-30T10:00:00Z");
const at = (min) => new Date(Date.parse("2026-12-27T03:00:00Z") + min * 60_000).toISOString();
const PRICE = "Hi dear! 💛 This is our birthstone set: necklace, ring and earrings. 1 set AED 149, 2 sets AED 249";
const conv = (id, messages, extra = {}) => ({ page_id: "P1", conversation_id: id, page_name: "Birthstone", market: "AE", messages, runs: [], has_phone: false, order: null, draft_status: null, sale_queue: false, ...extra });
const k = (min, text, images = 0) => ({ from: "khach", at: at(min), text, images });
const b = (min, text, images = 0) => ({ from: "bot", at: at(min), text, images });

const C = {
    silent: conv("c1", [k(0, "how much"), b(1, PRICE)]),
    asking: conv("c2", [k(0, "hm po"), b(1, PRICE), k(2, "What are your available colors?"), b(3, PRICE)]),
    unanswered: conv("c3", [k(0, "hello"), b(1, "Hi dear, which month is your birthday?"), k(40, "is it real gold?")]),
    phone: conv("c4", [k(0, "price"), b(1, PRICE), k(5, "2 sets, my number [sđt]"), b(30, "Thank you dear!")], { has_phone: true, draft_status: "handed_off" }),
    order: conv("c5", [k(0, "price"), b(1, PRICE), k(5, "1 set [sđt]")], { has_phone: true, order: "sdt" }),
    sale: conv("c6", [k(0, "my order did not arrive"), b(1, "Let me check with our team")], { runs: [{ at: at(1), decision: "escalated", reason: "intent:complaint", intent: "complaint" }] }),
    open: conv("c7", [{ from: "khach", at: "2026-12-30T09:30:00Z", text: "how much", images: 0 }]),
    ack: conv("c8", [k(0, "price"), b(1, PRICE), k(2, "ok thanks po")]),
    emoji: conv("c9", [k(0, "", 1)]),
};
const V = Object.fromEntries(Object.entries(C).map(([name, c]) => [name, viewConversation(c, CFG, NOW)]));
const ALL = Object.values(V);

t("ngưỡng: số âm / khoá lạ bị bỏ, lấy mặc định", () => {
    assert.strictEqual(CFG.days, COACH_DEFAULTS.days);
    assert.strictEqual(CFG.la, undefined);
});

t("kết cục và chỗ rớt của từng hội thoại", () => {
    assert.deepStrictEqual([V.silent.outcome, V.silent.drop], ["khach_im", "sau_bao_gia"]);
    assert.deepStrictEqual([V.asking.outcome, V.asking.drop, V.asking.repeated], ["khach_im", "dang_tu_van", true]);
    assert.deepStrictEqual([V.unanswered.outcome, V.unanswered.drop], ["cho_tra_loi", "chua_bao_gia"]);
    assert.deepStrictEqual([V.phone.outcome, V.phone.drop, V.phone.slow_waits], ["de_sdt", "co_sdt_chua_don", 1]);
    assert.deepStrictEqual([V.order.outcome, V.order.drop], ["co_don", null]);
    assert.deepStrictEqual([V.sale.outcome, V.sale.escalations], ["chuyen_sale", ["intent:complaint"]]);
    assert.deepStrictEqual([V.open.outcome, V.open.drop], ["dang_chat", null]);
    // "ok thanks po" là câu kết, không phải câu hỏi bị bỏ rơi — nhưng khách vẫn có nhắn tiếp sau giá.
    assert.deepStrictEqual([V.ack.outcome, V.ack.drop], ["khach_im", "dang_tu_van"]);
});

t("phễu chỉ tính hội thoại đã kết thúc, cộng dồn đúng", () => {
    const m = buildMetrics(ALL);
    assert.deepStrictEqual([m.convs, m.closed, m.open], [9, 8, 1]);
    assert.deepStrictEqual(m.funnel, { khach_nhan: 8, duoc_bao_gia: 5, nhan_tiep_sau_gia: 4, de_sdt: 2, co_don: 1 });
    assert.strictEqual(Object.values(m.outcomes).reduce((a, x) => a + x, 0), 9);
    assert.deepStrictEqual(m.order_by, { sdt: 1, pos_fill: 0, ten: 0 });
    assert.deepStrictEqual(m.escalation_reasons, [{ reason: "intent:complaint", convs: 1 }]);
    assert.deepStrictEqual([m.pages[0].convs, m.pages[0].closed, m.pages[0].orders, m.pages[0].phone, m.pages[0].unanswered], [9, 8, 1, 2, 1]);
    const text = metricsText(m).join("\n");
    assert.ok(text.includes("8 khách có nhắn → 5 được báo giá → 4 nhắn tiếp sau khi biết giá → 2 để lại SĐT → 1 có đơn POS"));
    assert.ok(text.includes("12,5%"));
    // Hai mã lý do cùng một nhãn thì gộp, mỗi hội thoại đếm một lần.
    const two = viewConversation({ ...C.sale, runs: [...C.sale.runs, { at: at(2), decision: "escalated", reason: "answer_rejected:no_source", intent: null }, { at: at(3), decision: "escalated", reason: "answer_rejected:vietnamese_text", intent: null }] }, CFG, NOW);
    assert.deepStrictEqual(buildMetrics([two], (r) => r.split(":")[0]).escalation_reasons, [{ reason: "intent", convs: 1 }, { reason: "answer_rejected", convs: 1 }]);
});

t("bản chép: nhãn người nói, ảnh, khoảng lặng, cắt giữa khi quá dài; mã hội thoại đứng yên", () => {
    const s = renderTranscript([k(0, "hi"), b(1, "hello", 2), k(200, "price?")]);
    assert.strictEqual(s, "KHÁCH: hi\nBOT: hello [2 ảnh]\n(+3 giờ)\nKHÁCH: price?");
    const long = renderTranscript(Array.from({ length: 60 }, (_, i) => k(i, `tin số ${i} ` + "x".repeat(200))));
    assert.ok(long.includes("(… lược đoạn giữa …)") && long.length < 2700);
    // Cắt trúng giữa biểu tượng cảm xúc không được để lại nửa mã lẻ (AI từ chối cả lô).
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    for (let pad = 0; pad < 4; pad++) assert.ok(!lone.test(renderTranscript(Array.from({ length: 40 }, (_, i) => k(i, "y".repeat(pad) + "💛".repeat(200))))));
    assert.strictEqual(convCode("P1", "c1"), convCode("P1", "c1"));
    assert.ok(/^H[0-9A-Z]{5}$/.test(V.silent.code));
    assert.notStrictEqual(V.silent.hash, viewConversation({ ...C.silent, messages: [...C.silent.messages, k(9, "too expensive")] }, CFG, NOW).hash);
});

t("hội thoại không có chữ của khách thì máy ghi chú, không gửi AI; chia lô theo ký tự", () => {
    assert.strictEqual(needsAi(V.emoji), false);
    assert.strictEqual(needsAi(V.silent), true);
    assert.strictEqual(ruleNote(V.emoji).source, "rule");
    const batches = batchConvs(ALL.filter(needsAi), 600);
    assert.ok(batches.length > 1 && batches.flat().length === ALL.filter(needsAi).length);
    assert.ok(noteUserPrompt([V.silent]).startsWith(`### ${V.silent.code} · Birthstone · AE · kết cục: Khách im sau câu của page (Im ngay sau khi báo giá)`));
});

t("ghi chú AI: bỏ mã lạ; câu trích và câu nên nói giữ nguyên như AI viết", () => {
    const raw = { hoi_thoai: [
        { ma: V.asking.code.toLowerCase(), rot_o: "Tư vấn sản phẩm", ly_do: "Khách hỏi màu, bot gửi lại bảng giá.", loi_bot: "Lặp bảng giá.", nen_noi: "We have 12 stones, dear.", trich: "KHÁCH: What are your available colors?" },
        { ma: V.silent.code, rot_o: "linh tinh", ly_do: "Không rõ", trich: "câu này không có trong hội thoại" },
        { ma: "HZZZZZ", rot_o: "báo giá", ly_do: "mã bịa" },
        { ma: V.order.code, ly_do: "" },
    ] };
    const notes = acceptNotes(raw, ALL);
    assert.deepStrictEqual(Object.keys(notes).sort(), [V.asking.code, V.silent.code].sort());
    assert.deepStrictEqual([notes[V.asking.code].rot_o, notes[V.asking.code].trich, notes[V.asking.code].hash], ["tư vấn sản phẩm", "What are your available colors?", V.asking.hash]);
    // Máy không soát câu trích / câu nên nói nữa (31/12/2026): giữ nguyên, chỉ bỏ nhãn người nói ở đầu câu trích.
    assert.deepStrictEqual([notes[V.silent.code].rot_o, notes[V.silent.code].trich], ["không rõ", "câu này không có trong hội thoại"]);
    assert.strictEqual(notes[V.asking.code].nen_noi, "We have 12 stones, dear.");
    assert.deepStrictEqual(acceptNotes(null, ALL), {});
});

t("bản đề xuất AI: mã dẫn chứng phải có thật, câu có tỷ lệ % lạ bị bỏ, xếp theo ưu tiên", () => {
    const m = buildMetrics(ALL), lines = metricsText(m), known = new Map(ALL.map((v) => [v.code, v.transcript]));
    const raw = { nhan_dinh: "Bot mất khách nhiều nhất sau báo giá. Tỷ lệ chốt 12,5%. Có tới 80% khách chê đắt.", diem_manh: ["Trả lời nhanh", "", 3],
        de_xuat: [
            { tieu_de: "Việc thấp", cach_sua: "Sửa A", bang_chung: [V.silent.code], uu_tien: "thấp", sua_o: "quy trình sale" },
            { tieu_de: "Trả lời đúng câu hỏi", van_de: "Bot gửi lại bảng giá.", cach_sua: "Thêm luật: khách hỏi màu thì trả lời màu.", bang_chung: [V.asking.code, "HBIA00", V.silent.code.toLowerCase()], cau_mau: ["We have many stones (Shop có nhiều loại đá)", "1 set is AED 149, dear (1 bộ AED 149)", "Only AED 99 today! (Hôm nay chỉ AED 99)", "一組 NT$1,299 (Một bộ NT$1,299)"], uu_tien: "cao", sua_o: "Luật chat của bot", ky_vong: "Tăng 30% đơn. Số nhắn tiếp sau giá tăng." },
            { tieu_de: "Không dẫn chứng", cach_sua: "x", bang_chung: ["HBIA01"] },
            { tieu_de: "Trả lời đúng câu hỏi", cach_sua: "trùng", bang_chung: [V.asking.code] },
        ] };
    const r = acceptReport(raw, known, lines, 8);
    assert.strictEqual(r.source, "ai");
    assert.strictEqual(r.nhan_dinh, "Bot mất khách nhiều nhất sau báo giá. Tỷ lệ chốt 12,5%.");
    assert.deepStrictEqual(r.diem_manh, ["Trả lời nhanh"]);
    assert.deepStrictEqual(r.de_xuat.map((s) => s.tieu_de), ["Trả lời đúng câu hỏi", "Việc thấp"]);
    assert.deepStrictEqual(r.de_xuat[0].bang_chung, [V.asking.code, V.silent.code]);
    // Câu mẫu giữ nguyên như AI viết (tối đa 3 câu), máy không soát con số trong câu (31/12/2026).
    assert.deepStrictEqual(r.de_xuat[0].cau_mau, ["We have many stones (Shop có nhiều loại đá)", "1 set is AED 149, dear (1 bộ AED 149)", "Only AED 99 today! (Hôm nay chỉ AED 99)"]);
    assert.deepStrictEqual([r.de_xuat[0].sua_o, r.de_xuat[0].ky_vong, r.de_xuat[1].uu_tien], ["luật chat của bot", "Số nhắn tiếp sau giá tăng.", "thấp"]);
    assert.strictEqual(acceptReport({ de_xuat: [{ tieu_de: "x", cach_sua: "y", bang_chung: ["HBIA02"] }] }, known, lines, 8), null);
    assert.strictEqual(acceptReport("không phải JSON", known, lines, 8), null);
});

t("bản dự phòng dựng từ số đếm, mỗi đề xuất có hội thoại dẫn chứng; lời nhắc gửi AI không có tên trường lạ", () => {
    const m = buildMetrics(ALL), r = ruleReport(ALL, m);
    assert.strictEqual(r.source, "rule");
    assert.ok(r.de_xuat.length >= 4 && r.de_xuat.every((s) => s.bang_chung.length > 0));
    assert.deepStrictEqual(r.de_xuat[0].bang_chung, [V.phone.code]);
    const notes = { [V.asking.code]: { hash: V.asking.hash, source: "ai", rot_o: "tư vấn sản phẩm", ly_do: "Lặp giá", loi_bot: "", nen_noi: "", trich: "" } };
    const p = JSON.parse(reportUserPrompt(ALL, notes, metricsText(m), [{ title: "Đã sửa câu chào", at: "2026-12-29T01:00:00Z" }], 8));
    assert.deepStrictEqual(p.ghi_chu.map((g) => g.ma), [V.asking.code]);
    assert.deepStrictEqual(p.da_ap_dung, ["Đã sửa câu chào (làm ngày 2026-12-29)"]);
    assert.ok(NOTE_SYSTEM_PROMPT.includes("hoi_thoai") && REPORT_SYSTEM_PROMPT.includes("bang_chung"));
});

console.log(`closing-coach: ${pass} phép thử qua`);
