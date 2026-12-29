// DATABASE_URL=postgresql://talpha:talpha@127.0.0.1:5433/talpha npm run test:ai-pg
// AI Chatbot — kho Postgres THẬT (migration 0009): hàng đợi (một job chờ / hội thoại, claim SKIP LOCKED), khoá thuê,
// idempotency lượt khách, outbox chống gửi trùng khi chạy song song, thông báo không trùng, AI Learning gom nhóm,
// Knowledge Base (tìm không dấu, lịch sử, xoá mềm, phạm vi nước), duyệt FAQ, số liệu theo nước.
// Dữ liệu thử dùng page "TESTAI_…" + nước "ZZ" — tự dọn khi xong. Không có DATABASE_URL → bỏ qua.
const assert = require("assert");
if (!process.env.DATABASE_URL) { console.log("── AI Chatbot · Postgres: BỎ QUA (chưa đặt DATABASE_URL)"); process.exit(0); }
const { Pool } = require("pg");
const { bindNamedParams } = require("../.test-build/lib/db.js");
const SP = require("../.test-build/ai-chatbot/store-pg.js");
const AD = require("../.test-build/ai-chatbot/admin-store.js");
const AP = require("../.test-build/ai-chatbot/admin-pages.js");

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 8, options: "-c TimeZone=UTC" });
const q = async (sql, params) => { const { text, values } = bindNamedParams(sql, params); return (await pool.query(text, values)).rows; };
const P = `TESTAI_${Date.now().toString(36)}`;
const P2 = `${P}_B`;
const scopeZZ = { full: false, codes: ["ZZ"], actor: "test" };
const scopeFull = { full: true, codes: [], actor: "test" };

const tests = [];
const t = (n, f) => tests.push([n, f]);
const { store, queue } = SP.createPgStore(q, { hasPageToken: () => true, hasAccountToken: () => true, kbCacheMs: 0,
    policy: () => ({ live: false, otherBotQuietMs: 24 * 3600e3, errorBackoffMs: 30 * 60e3 }) });

t("một job CHỜ / hội thoại: enqueue lần 2 chỉ dời giờ", async () => {
    const a = await queue.enqueue(P, "C1", "poll", Date.now() + 60_000);
    const b = await queue.enqueue(P, "C1", "webhook", Date.now() - 1000);
    assert.strictEqual(a, b);
    const [r] = await q("SELECT count(*)::int AS n, min(run_after) AS ra FROM ai_bot_jobs WHERE page_id = @P AND status = 'pending'", { P });
    assert.strictEqual(r.n, 1);
    assert.ok(new Date(r.ra).getTime() <= Date.now());
});
t("claim: SKIP LOCKED, không nhận job của hội thoại đang chạy", async () => {
    const j = await queue.claim("W1", 60);
    assert.ok(j && j.pageId === P && j.conversationId === "C1" && j.attempts === 1);
    await queue.enqueue(P, "C1", "webhook", Date.now() - 1000);          // tin mới tới trong lúc đang chạy
    const j2 = await queue.claim("W2", 60);
    assert.ok(!j2 || j2.pageId !== P, "không được nhận job thứ hai của C1 khi C1 đang chạy");
    // trả job đang chạy về chờ: đã có job chờ khác → job này huỷ, job kia giữ
    await queue.requeue(j, Date.now() + 5000, "test", false);
    const rows = await q("SELECT status FROM ai_bot_jobs WHERE page_id = @P ORDER BY id", { P });
    assert.deepStrictEqual(rows.map((r) => r.status), ["cancelled", "pending"]);
});
t("claim song song 4 worker → mỗi job đúng một worker", async () => {
    for (let i = 0; i < 6; i++) await queue.enqueue(P2, `K${i}`, "poll", Date.now() - 1000);
    const got = (await Promise.all([1, 2, 3, 4].map(async (w) => { const out = []; for (;;) { const j = await queue.claim(`W${w}`, 60); if (!j) break; if (j.pageId === P2) out.push(j.id); } return out; }))).flat();
    assert.strictEqual(got.length, 6);
    assert.strictEqual(new Set(got).size, 6);
});
t("REVIEW: job chờ THỬ LẠI không bị tin mới kéo chạy sớm; job hỏng gần đây không tạo lại ngay", async () => {
    const id = await queue.enqueue(P2, "R1", "poll", Date.now() + 120_000);
    await q("UPDATE ai_bot_jobs SET attempts = 1 WHERE id = @id", { id });
    await queue.enqueue(P2, "R1", "webhook", Date.now() - 1000);
    const [r] = await q("SELECT run_after FROM ai_bot_jobs WHERE id = @id", { id });
    assert.ok(new Date(r.run_after).getTime() > Date.now() + 60_000);
    await q("INSERT INTO ai_bot_jobs (page_id, conversation_id, status, finished_at) VALUES (@P2, 'F1', 'failed', now())", { P2 });
    assert.strictEqual(await queue.enqueue(P2, "F1", "poll", Date.now()), null);
});
t("REVIEW: kết thúc / trả job chỉ khi còn giữ đúng mã khoá; gia hạn thuê", async () => {
    await queue.enqueue(P2, "T1", "poll", Date.now() - 1000);
    let j = null;
    for (let i = 0; i < 20 && !(j && j.conversationId === "T1"); i++) j = await queue.claim(`tok-${i}`, 60);
    assert.ok(j && j.conversationId === "T1");
    assert.strictEqual(await queue.renewLease(j, 120), true);
    await queue.finish({ ...j, lockedBy: "kẻ-khác" }, "done", "x", null, null);
    let [r] = await q("SELECT status FROM ai_bot_jobs WHERE id = @id", { id: j.id });
    assert.strictEqual(r.status, "running");
    await queue.finish(j, "done", "ok", null, null);
    [r] = await q("SELECT status FROM ai_bot_jobs WHERE id = @id", { id: j.id });
    assert.strictEqual(r.status, "done");
    assert.strictEqual(await queue.renewLease(j, 120), false);
});
t("CHỌN PAGE: page chưa chọn → AI bỏ qua + không hiện; chọn (mặc định TẮT) → bật → chạy; lỗi → tự nghỉ + báo 1 lần; bot khác → né; xoá → bỏ qua", async () => {
    const PA = `${P}_SEL`;
    await q("INSERT INTO pancake_pages (page_id, name, market) VALUES (@PA, 'Page chọn thử', 'ZZ')", { PA });
    assert.strictEqual((await store.getPage(PA)).enabled, false);                     // chưa chọn
    assert.ok((await AP.candidatePages(q, scopeFull, "chon thu")).some((c) => c.page_id === PA));  // tìm không dấu
    assert.strictEqual(await AP.selectPage(q, scopeFull, PA), true);
    assert.ok((await queue.selectedPages()).some((p) => p.pageId === PA));
    assert.ok(!(await AP.candidatePages(q, scopeFull, "chon thu")).some((c) => c.page_id === PA));
    assert.strictEqual((await store.getPage(PA)).enabled, false);                     // mới chọn = tắt
    await AD.setPageMode(q, scopeFull, PA, "on");
    assert.strictEqual((await store.getPage(PA)).enabled, true);
    assert.ok((await queue.enabledPages()).some((p) => p.pageId === PA));
    await AP.selectPage(q, scopeFull, PA);                                            // chọn lại: giữ công tắc
    assert.strictEqual((await store.getPage(PA)).enabled, true);
    assert.strictEqual(await queue.setPageHealth(PA, false, "122", "hết gói"), true);   // lần đầu lỗi → báo
    await queue.markAlerted(PA);
    assert.strictEqual(await queue.setPageHealth(PA, false, "122", "hết gói"), false);  // đã báo trong 24h → thôi
    assert.strictEqual((await store.getPage(PA)).enabled, false);
    await queue.setPageHealth(PA, true, null, null);
    assert.strictEqual((await store.getPage(PA)).enabled, true);                      // page sống lại → tự chạy
    await store.markOtherBot(PA);
    assert.strictEqual((await queue.selectedPages()).find((p) => p.pageId === PA).status, "other_bot");
    await q("UPDATE ai_bot_pages SET other_bot_at = NULL WHERE page_id = @PA", { PA });
    assert.strictEqual(await AP.unselectPage(q, scopeFull, PA), true);
    assert.strictEqual((await store.getPage(PA)).enabled, false);
    assert.ok(!(await queue.selectedPages()).some((p) => p.pageId === PA));
    assert.strictEqual(await AP.unselectPage(q, scopeFull, PA), false);
});
t("CÀI ĐẶT RIÊNG: chỉ page đã chọn lưu được; router đọc qua getPage", async () => {
    const PA = `${P}_SET`;
    await q("INSERT INTO pancake_pages (page_id, name, market) VALUES (@PA, 'Page cài đặt', 'ZZ')", { PA });
    assert.strictEqual(await AP.savePageSettings(q, scopeFull, PA, { mode: "shadow" }), false);
    await AP.selectPage(q, scopeFull, PA);
    assert.strictEqual(await AP.savePageSettings(q, scopeFull, PA, { mode: "shadow", forbidden_topics: ["giá sỉ"] }), true);
    assert.deepStrictEqual(await AP.getPageSettings(q, PA), { mode: "shadow", forbidden_topics: ["giá sỉ"] });
    assert.deepStrictEqual((await store.getPage(PA)).settings, { mode: "shadow", forbidden_topics: ["giá sỉ"] });
});
t("ẢNH: thêm, trùng nội dung bị chặn, chỉ ảnh bật vào danh sách gửi, file đúng thứ tự, xoá mềm", async () => {
    const PA = `${P}_IMG`;
    const b1 = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]), b2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9]);
    assert.strictEqual(AP.sniffImageMime(b1), "image/jpeg");
    assert.strictEqual(AP.sniffImageMime(b2), "image/png");
    assert.strictEqual(AP.sniffImageMime(Buffer.from("<svg onload=alert(1)>")), null);
    const sha = (b) => require("crypto").createHash("sha256").update(b).digest("hex");
    const i1 = await AP.createImage(q, scopeFull, { pageId: PA, kind: "product", title: "Ảnh 1", entryId: null, mime: "image/jpeg", bytes: b1, sha256: sha(b1) });
    const i2 = await AP.createImage(q, scopeFull, { pageId: PA, kind: "feedback", title: "Ảnh 2", entryId: null, mime: "image/png", bytes: b2, sha256: sha(b2) });
    assert.strictEqual(await AP.createImage(q, scopeFull, { pageId: PA, kind: "product", title: "lại", entryId: null, mime: "image/jpeg", bytes: b1, sha256: sha(b1) }), "duplicate");
    assert.deepStrictEqual((await store.pageImages(PA)).map((x) => [x.id, x.kind]), [[i1, "product"], [i2, "feedback"]]);
    const files = await store.imageFiles([i2, i1]);
    assert.deepStrictEqual(files.map((f) => f.id), [i2, i1]);
    assert.deepStrictEqual([...files[1].bytes], [...b1]);
    await AP.updateImage(q, scopeFull, i2, { enabled: false });
    assert.deepStrictEqual((await store.pageImages(PA)).map((x) => x.id), [i1]);
    await AP.deleteImage(q, scopeFull, i1);
    assert.deepStrictEqual((await store.pageImages(PA)).map((x) => x.id), []);
    assert.strictEqual((await store.imageFiles([i1])).length, 0);
});
t("SAO CHÉP PAGE: cài đặt + kiến thức riêng (đổi khoá trả lời nhanh sang page mới) + ảnh gắn lại đúng mục + câu hỏi mẫu; bấm lại không nhân đôi", async () => {
    const A = `${P}_CPA`, Bp = `${P}_CPB`;
    await q("INSERT INTO pancake_pages (page_id, name, market) VALUES (@A, 'Page cũ', 'ZZ'), (@Bp, 'Page mới', 'ZZ')", { A, Bp });
    await AP.selectPage(q, scopeFull, A); await AP.selectPage(q, scopeFull, Bp);
    await AP.savePageSettings(q, scopeFull, A, { handoff_message: "Dạ em chuyển ạ", mode: "live", live_test_conversations: ["C9"] });
    const e1 = await AD.createKb(q, scopeFull, AD.parseKbInput({ scope: "page", page_id: A, kind: "guide", title: "Cách đeo", content: "Đeo sau khi tắm." }).value);
    const [qr] = await q(`INSERT INTO ai_kb_entries (scope, page_id, kind, source, source_ref, title, content) VALUES ('page', @A, 'faq', 'admin', @ref, 'Phí ship', 'Freeship') RETURNING id`,
        { A, ref: `pancake_qr:${A}:abc` });
    const img = Buffer.from([0xff, 0xd8, 0xff, 7]);
    await AP.createImage(q, scopeFull, { pageId: A, kind: "product", title: "Ảnh", entryId: e1, mime: "image/jpeg", bytes: img, sha256: "sha-cp-1" });
    await AP.addTestCase(q, scopeFull, A, "Ship mấy ngày?", null);
    const r = await AP.copyPage(q, scopeFull, A, Bp, { settings: true, kb: true, images: true, tests: true });
    assert.deepStrictEqual(r, { settings: true, kb: 2, images: 1, tests: 1 });
    assert.deepStrictEqual(await AP.getPageSettings(q, Bp), { handoff_message: "Dạ em chuyển ạ" });
    const kbB = await q("SELECT id, kind, title, source_ref FROM ai_kb_entries WHERE page_id = @Bp ORDER BY title", { Bp });
    assert.deepStrictEqual(kbB.map((x) => x.source_ref), [null, `pancake_qr:${Bp}:abc`]);
    const [imB] = await q("SELECT entry_id FROM ai_kb_images WHERE page_id = @Bp", { Bp });
    assert.strictEqual(Number(imB.entry_id), Number(kbB.find((x) => x.title === "Cách đeo").id), "ảnh gắn mục VỪA CHÉP, không gắn mục của page cũ");
    assert.deepStrictEqual(await AP.copyPage(q, scopeFull, A, Bp, { settings: false, kb: true, images: true, tests: true }), { settings: false, kb: 0, images: 0, tests: 0 });
    assert.ok(Number(qr.id) > 0);
});
t("ĐƠN NHÁP: mỗi hội thoại một đơn đang làm; giữ chỗ tạo đơn POS đúng MỘT lần (5 lượt song song); đơn đang tạo không bị ghi đè; quá hạn thì bỏ", async () => {
    const OR = require("../.test-build/ai-chatbot/order-rules.js");
    const PO = `${P}_ORD`;
    const d0 = { ...OR.newDraft(PO, "CO", "ZZ"), items: [{ variationId: "V1", quantity: 2 }], name: "Tanaka", phone: "09012345678", address: { post_code: "637-1556" }, issueRounds: 1 };
    const id = await store.saveOrderDraft(d0);
    const got = await store.getOrderDraft(PO, "CO");
    assert.deepStrictEqual([got.id, got.status, got.items[0].quantity, got.phone, got.address.post_code, got.issueRounds], [id, "collecting", 2, "09012345678", "637-1556", 1]);
    assert.ok(got.updatedAt > Date.now() - 60_000);
    assert.strictEqual(await store.saveOrderDraft({ ...d0, name: "Khác" }), id, "lưu lần nữa không có id → vẫn một dòng (khoá hội thoại)");
    assert.strictEqual(await store.claimOrderCreate(id), false, "chưa tới bước xác nhận → không giữ chỗ được");
    const confirm = { messageId: "m_9", text: "Bạn xem đơn:\n• Set × 2", live: true, hash: "a1b2c3", at: 1795000000000 };
    await store.saveOrderDraft({ ...got, status: "confirming", confirm, postalSource: "lookup", asked: ["fuzzy:6371556"] });
    const saved = await store.getOrderDraft(PO, "CO");
    assert.deepStrictEqual(saved.confirm, confirm, "bản đọc lại đã đưa khách (mã tin, chữ, gửi thật, dấu của đơn, lúc gửi) lưu nguyên");
    assert.deepStrictEqual([saved.postalSource, saved.asked], ["lookup", ["fuzzy:6371556"]], "mã bưu chính máy tra + câu đã hỏi lại khách");
    assert.deepStrictEqual([got.postalSource, got.asked], [null, []]);
    const claims = await Promise.all([1, 2, 3, 4, 5].map(() => store.claimOrderCreate(id)));
    assert.strictEqual(claims.filter(Boolean).length, 1);
    await store.saveOrderDraft({ ...got, status: "collecting", name: "Đè" });         // lượt khác lưu trong lúc đang tạo
    assert.strictEqual((await store.getOrderDraft(PO, "CO")).status, "creating");
    // Đang tạo: lượt khác lưu KHÔNG làm mới mốc thời gian (để nhận ra đơn kẹt quá 5 phút); bản đọc lại đã đưa khách được giữ
    await q("UPDATE ai_order_drafts SET updated_at = now() - interval '10 minutes' WHERE id = @id", { id });
    await store.saveOrderDraft({ ...d0, name: "Đè lần nữa" });
    const stuck = await store.getOrderDraft(PO, "CO", 72 * 3600e3);
    assert.ok(Date.now() - stuck.updatedAt > 9 * 60e3, "đơn đang tạo giữ mốc thời gian cũ");
    assert.strictEqual(await store.lastSettledOrder(PO, "CO", Date.now() - 3600e3), null, "đơn đang làm chưa tính là đã xong");
    // Đơn kẹt "đang tạo" mà không lượt nào quay lại: worker quét → "không rõ" (đơn chưa quá hạn thì không đụng)
    assert.deepStrictEqual((await store.recoverStuckOrders(30 * 60e3)).filter((o) => o.pageId === PO), []);
    assert.deepStrictEqual((await store.recoverStuckOrders(5 * 60e3)).filter((o) => o.pageId === PO).map((o) => [o.id, o.conversationId]), [[id, "CO"]]);
    assert.deepStrictEqual(await store.lastSettledOrder(PO, "CO", Date.now() - 3600e3).then((x) => x.status), "unknown");
    await q("UPDATE ai_order_drafts SET status = 'creating' WHERE id = @id", { id });   // phép thử tiếp theo: POS trả kết quả
    await store.finishOrder(id, "created", "POS1", null);
    assert.strictEqual(await store.getOrderDraft(PO, "CO"), null);                      // xong → không còn đơn đang làm
    // Hội thoại vừa có đơn đã lên → order-step chuyển Sale khi khách đặt tiếp (không mở đơn thứ hai); quá khoảng chặn thì thôi
    assert.deepStrictEqual(await store.lastSettledOrder(PO, "CO", Date.now() - 3600e3).then((x) => [x.status, x.posOrderId]), ["created", "POS1"]);
    assert.strictEqual(await store.lastSettledOrder(PO, "CO", Date.now() + 60e3), null);
    assert.strictEqual(await store.lastSettledOrder(PO, "KHAC", Date.now() - 3600e3), null);
    const id2 = await store.saveOrderDraft(d0);
    assert.notStrictEqual(id2, id);
    await q("UPDATE ai_order_drafts SET updated_at = now() - interval '5 days' WHERE id = @id2", { id2 });
    assert.strictEqual(await store.getOrderDraft(PO, "CO", 72 * 3600e3), null, "đơn nháp bỏ dở 5 ngày → coi như không có");
    assert.strictEqual(await store.saveOrderDraft(d0), id2, "lượt mới ghi đè đơn nháp cũ");
});
t("job treo quá hạn thuê → về chờ", async () => {
    await q("UPDATE ai_bot_jobs SET locked_until = now() - interval '1 minute' WHERE page_id = @P2 AND conversation_id = 'K0'", { P2 });
    await queue.recoverStuck();
    const [r] = await q("SELECT status FROM ai_bot_jobs WHERE page_id = @P2 AND conversation_id = 'K0' ORDER BY id DESC LIMIT 1", { P2 });
    assert.strictEqual(r.status, "pending");
});
t("khoá thuê theo hội thoại: người khác không lấy được, chính mình lấy lại được, hết hạn thì nhường", async () => {
    assert.strictEqual(await queue.acquireLock(P, "C1", "W1", 60), true);
    assert.strictEqual(await queue.acquireLock(P, "C1", "W2", 60), false);
    assert.strictEqual(await queue.acquireLock(P, "C1", "W1", 60), true);
    await q("UPDATE ai_bot_locks SET locked_until = now() - interval '1 second' WHERE page_id = @P", { P });
    assert.strictEqual(await queue.acquireLock(P, "C1", "W2", 60), true);
    await queue.releaseLock(P, "C1", "W2");
    assert.strictEqual(await queue.acquireLock(P, "C1", "W3", 60), true);
    await queue.releaseLock(P, "C1", "W3");
});
const run = (over = {}) => ({ jobId: null, pageId: P, conversationId: "C1", turnMessageId: "m1", market: "ZZ", customerText: "Kem dùng sao",
    language: "vi", intent: "product_usage", classification: { a: 1 }, retrieved: [{ id: 1, title: "x", score: 0.9, stale: false }], answer: "Dạ",
    decision: "answered", reason: "answered", provider: "deepseek", model: "deepseek-chat", inputTokens: 100, outputTokens: 20, costUsd: 0.0012,
    confidence: 0.9, durationMs: 1234, sentMessageId: "OUT", tagStatus: "ok", mode: "live", trace: [{ step: "x", ok: true }], ...over });
t("idempotency: mỗi lượt khách MỘT quyết định", async () => {
    const id = await store.insertRun(run());
    assert.ok(id > 0);
    assert.strictEqual(await store.insertRun(run({ decision: "escalated" })), null);
    assert.deepStrictEqual(await store.getRunForTurn(P, "C1", "m1"), { id, decision: "answered" });
    assert.strictEqual(await store.countAiRepliesSince(P, "C1", Date.now() - 60_000), 1);
});
t("outbox: 5 lượt giữ chỗ song song → đúng 1 được gửi; tin đã gửi nhận ra là của AI", async () => {
    const res = await Promise.all([1, 2, 3, 4, 5].map(() => store.reserveOutbox(P, "C1", "m1", "Dạ")));
    assert.strictEqual(res.filter(Boolean).length, 1);
    await store.finishOutbox(P, "C1", "m1", "sent", "PMSG1", null);
    assert.deepStrictEqual([...await store.ownSentMessageIds(P, "C1")], ["PMSG1"]);
    assert.ok((await store.lastPageSendAt(P)) > Date.now() - 60_000);
});
t("thông báo Telegram không trùng", async () => {
    assert.strictEqual(await store.reserveNotification(`esc:${P}:C1:m1`, { a: 1 }), true);
    assert.strictEqual(await store.reserveNotification(`esc:${P}:C1:m1`, { a: 1 }), false);
    await store.finishNotification(`esc:${P}:C1:m1`, false, "Telegram 502");
    const [r] = await q("SELECT status, attempts, error FROM ai_bot_notifications WHERE dedup_key = @k", { k: `esc:${P}:C1:m1` });
    assert.deepStrictEqual([r.status, r.attempts, r.error], ["failed", 1, "Telegram 502"]);
});
t("trạng thái hội thoại: lưu không đè tạm dừng; tạm dừng chỉ kéo dài", async () => {
    await store.pauseConversation(P, "C1", Date.now() + 3600_000, "manual");
    await store.pauseConversation(P, "C1", Date.now() + 60_000, "escalated");            // ngắn hơn → không rút ngắn
    await store.saveConversationState({ pageId: P, conversationId: "C1", pausedUntil: null, pausedReason: null,
        language: "vi", lastProducts: [3, 4], lastIntent: "product_usage", lastAiReplyAt: Date.now() });
    const s = await store.getConversationState(P, "C1");
    assert.deepStrictEqual([s.pausedReason, s.lastProducts, s.language], ["manual", [3, 4], "vi"]);
    assert.ok(s.pausedUntil > Date.now() + 3000_000);
    await AD.pauseConversation(q, scopeFull, P, "C1", 0);
    assert.strictEqual((await store.getConversationState(P, "C1")).pausedUntil, null);
});
t("AI Learning: câu tương tự gom một nhóm, cùng tin không đếm hai lần", async () => {
    const u = (text, messageId) => store.recordUnanswered({ pageId: P, market: "ZZ", conversationId: "C1", messageId, text, intent: "product_info", language: "vi", reason: "no_knowledge", runId: null });
    await u("Kem này bà bầu dùng được không?", "a1");
    await u("kem nay ba bau dung duoc khong shop", "a2");
    await u("kem nay ba bau dung duoc khong shop", "a2");
    await u("Shop có giao sang Nhật không?", "a3");
    const rows = await q("SELECT sample_text, occurrences FROM ai_learning_questions WHERE market = 'ZZ' ORDER BY id");
    assert.deepStrictEqual(rows.map((r) => r.occurrences), [2, 1]);
});
t("Knowledge Base: tạo, tìm không dấu, sửa có lịch sử, tắt, xoá mềm, phạm vi nước", async () => {
    const v = AD.parseKbInput({ scope: "market", market: "ZZ", kind: "policy", title: "Chính sách đổi trả ZZ", content: "Đổi trả trong 7 ngày nếu lỗi.", keywords: "doi tra, hoan tien" });
    assert.ok(v.ok);
    const id = await AD.createKb(q, scopeZZ, v.value);
    const found = await AD.listKb(q, scopeZZ, { q: "doi tra" });
    assert.ok(found.rows.some((r) => Number(r.id) === id));
    assert.strictEqual((await AD.listKb(q, { full: false, codes: ["YY"], actor: "x" }, { q: "doi tra zz" })).rows.length, 0);
    const v2 = AD.parseKbInput({ scope: "market", market: "ZZ", kind: "policy", title: "Chính sách đổi trả ZZ", content: "Đổi trả trong 10 ngày nếu lỗi." });
    assert.strictEqual(await AD.updateKb(q, scopeZZ, id, v2.value), "ok");
    const detail = await AD.getKb(q, scopeZZ, id);
    assert.deepStrictEqual(detail.revisions.map((r) => r.action), ["update", "create"]);
    const cand = await store.knowledgeCandidates({ pageId: P, market: "ZZ" });
    assert.ok(cand.some((e) => e.id === id && e.content.includes("10 ngày")));
    assert.ok(!(await store.knowledgeCandidates({ pageId: P, market: "YY" })).some((e) => e.id === id));
    await AD.setKbEnabled(q, scopeZZ, id, false);
    assert.ok(!(await store.knowledgeCandidates({ pageId: P, market: "ZZ" })).some((e) => e.id === id));
    assert.strictEqual(await AD.deleteKb(q, scopeZZ, id), "ok");
    assert.strictEqual(await AD.getKb(q, scopeZZ, id), null);
    // 29/11/2026: sản phẩm / hướng dẫn sử dụng nhập tay được (giá chính thức vẫn từ POS); loại lạ bị chặn.
    assert.strictEqual(AD.parseKbInput({ scope: "global", kind: "product", title: "abc", content: "abc" }).ok, true);
    assert.strictEqual(AD.parseKbInput({ scope: "global", kind: "guide", title: "abc", content: "abc" }).ok, true);
    assert.strictEqual(AD.parseKbInput({ scope: "global", kind: "pos_rule_x", title: "abc", content: "abc" }).ok, false);
});
t("duyệt câu hỏi → FAQ trong KB, nhóm chuyển 'approved'", async () => {
    const [qq] = await q("SELECT id FROM ai_learning_questions WHERE market = 'ZZ' ORDER BY id LIMIT 1");
    assert.strictEqual(await AD.setLearningStatus(q, scopeZZ, qq.id, "processing"), "ok");
    const r = await AD.approveLearning(q, scopeZZ, qq.id, "Dạ phụ nữ mang thai nên hỏi ý kiến bác sĩ trước khi dùng ạ.");
    assert.ok(r.ok);
    const kb = await AD.getKb(q, scopeZZ, r.kbId);
    assert.strictEqual(kb.entry.source, "learning");
    assert.ok(kb.entry.content.includes("bác sĩ"));
    const l = await AD.getLearning(q, scopeZZ, qq.id);
    assert.strictEqual(l.question.status, "approved");
    assert.ok(l.history.some((h) => h.action === "approve"));
    assert.strictEqual((await AD.approveLearning(q, scopeZZ, qq.id, "lần hai")).ok, false);
});
t("số liệu Dashboard + nhật ký lọc theo nước", async () => {
    await store.insertRun(run({ turnMessageId: "m2", decision: "escalated", reason: "no_knowledge", answer: null }));
    const today = new Date().toISOString().slice(0, 10);
    const s = await AD.stats(q, scopeZZ, today, today);
    assert.strictEqual(s.totals.received, 2);
    assert.strictEqual(s.totals.answered, 1);
    assert.strictEqual(s.totals.auto_rate, 0.5);
    assert.strictEqual(s.provider_cost, null);                    // chi phí chung chỉ người xem hết
    const logs = await AD.listRuns(q, scopeZZ, { decision: "escalated" });
    assert.strictEqual(logs.total, 1);
    assert.strictEqual((await AD.listRuns(q, { full: false, codes: ["YY"], actor: "x" }, {})).total, 0);
    const one = await AD.getRun(q, scopeZZ, logs.rows[0].id);
    assert.strictEqual(one.reason, "no_knowledge");
});
t("chi phí: ghi lượt gọi model → trần chi phí đọc được", async () => {
    const before = await store.costSince(Date.now() - 60_000);
    await queue.recordProviderCall({ purpose: "test", provider: "deepseek", model: "x", inputTokens: 10, outputTokens: 5, costUsd: 0.5, latencyMs: 10, ok: true, pageId: P });
    assert.ok(Math.abs((await store.costSince(Date.now() - 60_000)) - before - 0.5) < 1e-6);
});

t("Router + Postgres trọn luồng (Pancake / AI giả): trả lời → gửi 1 lần → lượt lặp lại không làm gì; chuyển Sale → Learning + thông báo", async () => {
    const R = require("../.test-build/ai-chatbot/router.js");
    const S = require("../.test-build/ai-chatbot/settings.js");
    const PE = `${P}_E2E`;
    await q("INSERT INTO pancake_pages (page_id, name, market) VALUES (@PE, 'Page thử E2E', 'ZZ')", { PE });
    await AP.selectPage(q, scopeFull, PE);
    await AD.setPageMode(q, scopeFull, PE, "on");
    const kb = AD.parseKbInput({ scope: "page", page_id: PE, kind: "document", title: "Kem Hydra E2E", content: "Kem Hydra E2E: thoa 2 lần mỗi ngày sau khi rửa mặt." });
    const kbId = await AD.createKb(q, scopeFull, kb.value);
    const settings = S.normalizeSettings({ enabled: true, mode: "live", debounce_seconds: 0, pos_grace_seconds: 0, telegram: { enabled: true, chat_id: "-1001" },
        pricing: { "*": { input_per_m: 1, output_per_m: 1 } } }).settings;
    const now = Date.now();
    const msgs = [{ id: "e0", kind: "customer", at: now - 600_000, text: "Shop ơi" }, { id: "e0b", kind: "pos_auto", at: now - 590_000, text: "Chào bạn!" },
        { id: "e1", kind: "customer", at: now - 120_000, text: "Kem Hydra E2E dùng thế nào?" }];
    const sent = [];
    const chat = {
        async fetchConversation() { return { conversation: { id: "CE", pageId: PE, tags: [], assigneeIds: [] }, messages: msgs.map((m) => ({ ...m })), complete: true }; },
        async sendText(p, c, text) { sent.push(text); msgs.push({ id: `OUT${sent.length}`, kind: "human", at: Date.now(), text }); return { ok: true, messageId: `OUT${sent.length}` }; },
        async addTag() { return { ok: true }; },
    };
    let gen = { answer: "Dạ bạn thoa 2 lần mỗi ngày sau khi rửa mặt ạ.", language: "vi", used_source_ids: [kbId], confidence: 0.95, unanswered: [] };
    const ai = { async chat(req) {
        const body = req.purpose === "classify"
            ? (msgs[msgs.length - 1].text.includes("Nhật")
                ? { language: "vi", primary_intent: "shipping", questions: [{ text: "Có ship sang Nhật không?", intent: "shipping" }], search_queries: ["ship sang nhat"], confidence: 0.95 }
                : { language: "vi", primary_intent: "product_usage", questions: [{ text: msgs[msgs.length - 1].text, intent: "product_usage" }], search_queries: ["kem hydra e2e"], confidence: 0.95 })
            : gen;
        return { text: JSON.stringify(body), provider: "fake", model: "fake", inputTokens: 10, outputTokens: 5, costUsd: 0, latencyMs: 1 };
    } };
    const notes = [];
    const deps = { store, chat, ai, notifier: { async notify(p) { notes.push(p); return { ok: true }; } }, now: () => Date.now(), settings: () => settings,
        links: () => ({ dashboardUrl: null, pancakeUrl: null }) };
    const job = { jobId: null, pageId: PE, conversationId: "CE", attempt: 1, source: "test" };
    const r1 = await R.processTurn(job, deps);
    assert.strictEqual(r1.decision, "answered");
    assert.strictEqual(sent.length, 1);
    const r2 = await R.processTurn(job, deps);
    assert.strictEqual(r2.kind, "noop");
    assert.strictEqual(sent.length, 1);
    const [row] = await q("SELECT decision, trace, retrieved, sent_message_id FROM ai_bot_runs WHERE page_id = @PE", { PE });
    assert.strictEqual(row.sent_message_id, "OUT1");
    assert.ok(Array.isArray(row.trace) && row.trace.some((s) => s.step === "send" && s.ok));
    assert.ok(row.retrieved.some((x) => Number(x.id) === kbId));
    // Lượt mới không có dữ liệu → chuyển Sale.
    msgs.push({ id: "e2", kind: "customer", at: Date.now() - 1000, text: "Có ship sang Nhật không?" });
    const r3 = await R.processTurn(job, deps);
    assert.strictEqual(r3.reason, "no_knowledge");
    assert.strictEqual(notes.length, 1);
    // Câu hỏi gom vào nhóm câu tương tự CÙNG NƯỚC (có thể là nhóm sẵn có) — đếm lần hỏi của page này.
    const occ = await q("SELECT count(*)::int AS n FROM ai_learning_occurrences WHERE page_id = @PE", { PE });
    assert.strictEqual(occ[0].n, 1);
    await q("DELETE FROM ai_bot_pages WHERE page_id = @PE", { PE });
    await q("DELETE FROM pancake_pages WHERE page_id = @PE", { PE });
    await q("DELETE FROM ai_learning_questions WHERE page_id = @PE", { PE });
    await q("DELETE FROM ai_kb_revisions WHERE entry_id = @kbId", { kbId });
    await q("DELETE FROM ai_kb_entries WHERE id = @kbId", { kbId });
});

// ─── Chatbot Sỹ Anh (22/12/2026, migration 0018) ───────────────────
const SQ = require("../.test-build/ai-chatbot/store-sale-queue.js");
const SF = require("../.test-build/ai-chatbot/store-followups.js");
const AT = require("../.test-build/ai-chatbot/admin-takeover.js");
const addRun = (pageId, conversationId, turn, decision, reason, extra = {}) => store.insertRun({ jobId: null, pageId, conversationId, turnMessageId: turn, market: "ZZ", customerText: "x", language: "vi",
    intent: null, classification: null, retrieved: [], answer: "x", decision, reason, provider: null, model: null, inputTokens: 0, outputTokens: 0, costUsd: 0.01, confidence: null, durationMs: 1,
    sentMessageId: null, tagStatus: null, mode: "live", trace: [], ...extra });
t("HÀNG CHỜ SALE: gộp theo hội thoại, nhận → AI im, hai người cùng nhận chỉ một người được, xong → trả AI + bỏ tạm dừng", async () => {
    const PQ = `${P}_SQ`;
    await q("INSERT INTO pancake_pages (page_id, name, market) VALUES (@PQ, 'Page hàng chờ', 'ZZ')", { PQ });
    const item = { pageId: PQ, conversationId: "S1", market: "ZZ", customerName: "Lan", reason: "no_knowledge", customerText: "có ship Cebu không", draft: null, note: "SĐT 09", mode: "live" };
    const id = await store.openSaleQueue(item);
    assert.strictEqual(await store.openSaleQueue({ ...item, customerText: "alo?", note: null, draft: "dạ có" }), id);
    let [it] = await SQ.listSaleQueue(q, { full: false, codes: ["ZZ"] }, { status: "active", pageId: PQ });
    assert.strictEqual(it.hits, 2);
    assert.strictEqual(it.customer_text, "alo?");
    assert.strictEqual(it.note, "SĐT 09");                       // lượt sau không có ghi chú → giữ ghi chú cũ
    assert.strictEqual(it.page_name, "Page hàng chờ");
    assert.deepStrictEqual(await SQ.listSaleQueue(q, { full: false, codes: ["VN"] }, { status: "active", pageId: PQ }), []);
    assert.strictEqual(await SQ.saleItemInScope(q, { full: false, codes: ["ZZ"] }, id), true);
    assert.strictEqual(await SQ.saleItemInScope(q, { full: false, codes: ["VN"] }, id), false);   // đoán id của nước khác không được
    assert.strictEqual(await store.isAssignedOnDashboard(PQ, "S1"), false);
    const got = await Promise.all([SQ.claimSaleItem(q, id, "a"), SQ.claimSaleItem(q, id, "b")]);
    assert.strictEqual(got.filter(Boolean).length, 1);
    assert.strictEqual(await store.isAssignedOnDashboard(PQ, "S1"), true);
    await store.pauseConversation(PQ, "S1", Date.now() + 3600e3, "escalated");
    assert.ok(await SQ.closeSaleItem(q, id, "a"));
    assert.strictEqual(await store.isAssignedOnDashboard(PQ, "S1"), false);
    assert.strictEqual((await store.getConversationState(PQ, "S1")).pausedUntil, null);
    const id2 = await store.openSaleQueue(item);
    assert.notStrictEqual(id2, id, "việc đã xong → khách nhắn lại thì mở việc mới");
    assert.strictEqual(await SQ.autoCloseSaleItem(q, id2), true);
    const id3 = await store.openSaleQueue(item);
    await SQ.claimSaleItem(q, id3, "a");
    await q("UPDATE sale_queue SET updated_at = now() - interval '30 hours' WHERE id = @id3", { id3 });
    assert.ok(await SQ.closeStaleClaims(q, Date.now(), 24) >= 1);
    assert.deepStrictEqual((await SQ.listSaleQueue(q, scopeFull, { status: "done", pageId: PQ })).length, 3);
});
t("Đếm lượt thuyết phục khách do dự: chỉ lượt ĐÃ TRẢ LỜI với ý định objection", async () => {
    const run = (turn, decision, intent) => store.insertRun({ jobId: null, pageId: P, conversationId: "OBJ", turnMessageId: turn, market: "ZZ", customerText: "mắc quá", language: "vi", intent,
        classification: null, retrieved: [], answer: "x", decision, reason: "r", provider: null, model: null, inputTokens: 0, outputTokens: 0, costUsd: 0, confidence: null, durationMs: 1, sentMessageId: null, tagStatus: null, mode: "live", trace: [] });
    await run("o1", "answered", "objection"); await run("o2", "escalated", "objection"); await run("o3", "answered", "price");
    assert.strictEqual(await store.countObjectionReplies(P, "OBJ", Date.now() - 3600e3), 1);
});
t("LỊCH NHẮC KHÁCH: đặt, tới hạn mới ra, dời mốc theo đúng tin khách, dừng, khách nhắn lại thì tính từ đầu, đếm tin đã nhắc", async () => {
    const PF = `${P}_FU`, now = Date.now();
    const plan = (turnMessageId, nextAt) => store.scheduleFollowup({ pageId: PF, conversationId: "F1", turnMessageId, anchorAt: now - 3600e3, nextAt });
    await plan("m1", now + 3600e3);
    assert.deepStrictEqual(await SF.dueFollowups(q, [PF]), []);
    await plan("m1", now - 1000);
    assert.deepStrictEqual(await SF.dueFollowups(q, [PF]), [{ page_id: PF, conversation_id: "F1" }]);
    assert.deepStrictEqual(await SF.dueFollowups(q, []), []);
    await store.moveFollowup(PF, "F1", "tin-cũ", { step: 2, nextAt: null });                 // lịch đã đổi sang tin khác → không đụng
    assert.strictEqual((await store.getFollowup(PF, "F1")).step, 0);
    await store.moveFollowup(PF, "F1", "m1", { step: 1, nextAt: now + 7200e3 });
    let f = await store.getFollowup(PF, "F1");
    assert.deepStrictEqual([f.step, f.status, f.nextAt], [1, "waiting", now + 7200e3]);
    await store.rebaseFollowup(PF, "F1", "m2", now);
    f = await store.getFollowup(PF, "F1");
    assert.deepStrictEqual([f.turnMessageId, f.anchorAt, f.step], ["m2", now, 1]);
    await store.stopFollowup(PF, "F1", "đã mua");
    assert.strictEqual((await store.getFollowup(PF, "F1")).status, "stopped");
    await store.moveFollowup(PF, "F1", "m2", { step: 2, nextAt: now - 1 });                  // đã dừng thì không sống lại
    assert.deepStrictEqual(await SF.dueFollowups(q, [PF]), []);
    await plan("m3", now - 1);
    f = await store.getFollowup(PF, "F1");
    assert.deepStrictEqual([f.step, f.status], [0, "waiting"]);
    await store.moveFollowup(PF, "F1", "m3", { step: 3, nextAt: null });
    assert.strictEqual((await store.getFollowup(PF, "F1")).status, "done");
    await addRun(PF, "F1", "m3#fu1", "answered", "followup"); await addRun(PF, "F1", "m3#fu2", "shadow", "followup"); await addRun(PF, "F1", "m3", "answered", "opening");
    assert.strictEqual(await store.countFollowupsSince(PF, "F1", now - 3600e3), 1);           // chỉ tin nhắc ĐÃ gửi
});
t("BÌNH LUẬN: mỗi khách một lần / bài — hai lượt giữ chỗ song song chỉ một được; ghi kết quả", async () => {
    const PC = `${P}_CM`, cs = SF.createCommentStore(q);
    const c = { pageId: PC, postId: "B1", fromId: "K1", commentId: "c1", conversationId: "cv1", customerName: "Mai", text: "giá sao shop", privateText: "Dạ chào chị", publicText: "Shop nhắn riêng rồi ạ" };
    assert.strictEqual((await Promise.all([cs.reserveComment(c), cs.reserveComment({ ...c, commentId: "c2" })])).filter(Boolean).length, 1);
    assert.strictEqual(await cs.reserveComment({ ...c, postId: "B2" }), true);                // bài khác thì được
    assert.deepStrictEqual([...await cs.commentsSeen(PC, ["B1|K1", "B1|K9", "B2|K1"])].sort(), ["B1|K1", "B2|K1"]);
    await cs.finishComment(c, { privateStatus: "sent", publicStatus: "failed", error: "hết quyền" });
    const [r] = await q("SELECT private_status, public_status, error FROM ai_bot_comments WHERE page_id = @PC AND post_id = 'B1'", { PC });
    assert.deepStrictEqual(r, { private_status: "sent", public_status: "failed", error: "hết quyền" });
});
t("LƯU PAGE Ở CHATBOT SỸ ANH: chỉ đụng khoá gửi lên; form cũ lưu không xoá mất; bỏ sản phẩm, bỏ luật riêng; lưu hàng loạt; bật / tắt giữ nấc", async () => {
    const A = `${P}_TKA`, B = `${P}_TKB`, C = `${P}_TKC`;
    await q("INSERT INTO pancake_pages (page_id, name, market) VALUES (@A, 'TK A', 'ZZ'), (@B, 'TK B', 'ZZ'), (@C, 'TK C', 'ZZ')", { A, B, C });
    await AP.selectPage(q, scopeFull, A); await AP.selectPage(q, scopeFull, B);
    await AP.savePageSettings(q, scopeFull, A, { persona: "Shop trang sức" });
    const save = (ids, raw) => { const p = AT.parseTakeoverPatch(raw); assert.deepStrictEqual(p.errors, []); return AT.savePageTakeover(q, scopeFull, ids, p.value); };
    assert.deepStrictEqual(await save([A], { level: "shadow", takeover: { opening: true, product_key: "PH:JEWELRY - 01" }, house_rules: "Xưng em" }), [A]);
    assert.deepStrictEqual(await AP.getPageSettings(q, A), { persona: "Shop trang sức", mode: "shadow", takeover: { opening: true, product_key: "PH:JEWELRY - 01" }, house_rules: "Xưng em" });
    await save([A], { takeover: { followup: true } });                                        // sửa một công tắc, phần khác còn nguyên
    assert.deepStrictEqual((await AP.getPageSettings(q, A)).takeover, { opening: true, product_key: "PH:JEWELRY - 01", followup: true });
    await AP.savePageSettings(q, scopeFull, A, { persona: "Shop mới", mode: "shadow" });       // form "Cài đặt theo page" cũ
    let s = await AP.getPageSettings(q, A);
    assert.deepStrictEqual([s.persona, s.house_rules, s.takeover.opening], ["Shop mới", "Xưng em", true]);
    await save([A], { takeover: { product_key: "" }, house_rules: "" });
    s = await AP.getPageSettings(q, A);
    assert.strictEqual("house_rules" in s, false);
    assert.strictEqual(s.takeover.product_key, "");
    assert.deepStrictEqual((await save([A, B, C], { level: "live" })).sort(), [A, B]);          // C chưa chọn → không lưu
    assert.deepStrictEqual([(await store.getPage(B)).enabled, (await AP.getPageSettings(q, B)).mode], [true, "live"]);
    await save([B], { level: "off" });
    assert.strictEqual((await store.getPage(B)).enabled, false);
    assert.ok(AT.parseTakeoverPatch({ level: "max" }).errors.length);
    assert.ok(AT.parseTakeoverPatch({}).errors.length);
    assert.ok(AT.parseTakeoverPatch({ house_rules: "x".repeat(4001) }).errors.length);
});
t("SỐ HÔM NAY + SẢN PHẨM SẴN SÀNG + TIN TỰ ĐỘNG CŨ: đếm đúng, cắt theo nước; lượt nhắc không tính vào số tin tiếp nhận", async () => {
    const PT = `${P}_TD`;
    await q("INSERT INTO pancake_pages (page_id, name, market) VALUES (@PT, 'TD', 'ZT')", { PT });
    const zt = { full: false, codes: ["ZT"], actor: "test" };
    const r = (turn, decision, reason) => addRun(PT, "D1", turn, decision, reason, { market: "ZT" });
    await r("1", "answered", "opening"); await r("2", "answered", "answered"); await r("3", "shadow", "answered"); await r("1#fu1", "answered", "followup");
    await addRun(PT, "D2", "9", "shadow", "shadow_mode", { market: "ZT", trace: [{ step: "opening", ok: true, detail: "x" }] });   // chào khách mới lúc nghe thử
    await r("4", "escalated", "no_knowledge"); await r("5", "skipped", "already_handled:botcake"); await r("6", "skipped", "greeting_only");
    const t0 = await AT.todayStats(q, zt);
    assert.deepStrictEqual([t0.openings, t0.replies, t0.followups, t0.to_sale, t0.sent, t0.errors, Math.round(t0.cost_usd * 100)], [2, 2, 1, 1, 3, 0, 8]);
    assert.strictEqual((await AT.todayStats(q, { full: false, codes: ["ZX"] })).replies, 0);
    assert.deepStrictEqual([...await AT.oldBotTurns(q, [PT, P])], [[PT, 1]]);
    // Số của TỪNG page (box ở Tổng quan): đã xử lý tính cả nghe thử, chờ sale = hàng chờ đang mở, page không có gì thì toàn 0.
    await q("INSERT INTO sale_queue (page_id, conversation_id, market, reason, customer_text) VALUES (@PT, 'D1', 'ZT', 'no_knowledge', 'hỏi')", { PT });
    const per = await AT.pageToday(q, [PT, `${PT}_X`]);
    const mine = per.get(PT);
    assert.deepStrictEqual([mine.handled, mine.sent, mine.waiting_sale, mine.orders, mine.comments, mine.errors, Math.round(mine.cost_usd * 100)], [5, 3, 1, 0, 0, 0, 8]);
    assert.deepStrictEqual(per.get(`${PT}_X`), { handled: 0, sent: 0, waiting_sale: 0, orders: 0, comments: 0, cost_usd: 0, errors: 0 });
    const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const st = await AD.stats(q, zt, day, day);
    assert.deepStrictEqual([st.totals.received, st.totals.answered, st.totals.shadow], [7, 2, 2]);
    await q(`INSERT INTO ai_kb_entries (scope, market, kind, source, source_ref, title, content, metadata) VALUES
        ('market', 'ZZ', 'product', 'pos_sync', 'pos:zz:1', 'Vòng', 'x', '{"product_key":"ZZ:V1","has_profile":true}'), ('market', 'ZZ', 'product', 'pos_sync', 'pos:zz:2', 'Nhẫn', 'x', '{"product_key":"ZZ:N1"}')`);
    assert.deepStrictEqual([...await AT.readyProducts(q)].filter(([k]) => k.startsWith("ZZ:")), [["ZZ:V1", ["ZZ"]]]);   // chưa duyệt hồ sơ → không có
    await store.scheduleFollowup({ pageId: PT, conversationId: "D1", turnMessageId: "2", anchorAt: Date.now(), nextAt: Date.now() + 1e6 });
    assert.strictEqual((await AT.waitingFollowups(q, [PT])).get(PT), 1);
});
t("KỊCH BẢN PANCAKE CỦA PAGE: đếm câu đang dùng + lần tải cuối; câu đã tắt / đã xoá không tính; page chưa tải thì không có", async () => {
    const PS = `${P}_KB`;
    await q("INSERT INTO pancake_pages (page_id, name, market) VALUES (@PS, 'KB', 'ZZ')", { PS });
    const add = (n, enabled, deleted, file, at) => q(`INSERT INTO ai_kb_entries (scope, market, page_id, kind, source, source_ref, title, content, metadata, enabled, synced_at, deleted_at)
        VALUES ('page', 'ZZ', @PS, 'faq', 'admin', @ref, @title, 'nội dung câu trả lời sẵn', @meta::jsonb, @enabled, @at, @del)`,
    { PS, ref: `pancake_qr:${PS}:${n}`, title: `câu ${n}`, meta: JSON.stringify({ origin: "pancake_quick_reply", file }), enabled, at, del: deleted ? at : null });
    await add(1, true, false, "cu.xlsx", "2026-12-20T03:00:00Z");
    await add(2, true, false, "moi.xlsx", "2026-12-28T09:00:00Z");
    await add(3, false, false, "cu.xlsx", "2026-12-20T03:00:00Z");      // không còn trong file mới → đã tắt
    await add(4, true, true, "cu.xlsx", "2026-12-20T03:00:00Z");        // người dùng đã xoá
    // mục kiến thức thường của page (không phải kịch bản) không được đếm
    await q(`INSERT INTO ai_kb_entries (scope, market, page_id, kind, source, title, content) VALUES ('page', 'ZZ', @PS, 'faq', 'admin', 'tay nhập', 'x')`, { PS });
    const m = await AT.pageScripts(q, [PS, P]);
    assert.deepStrictEqual([...m.keys()], [PS]);
    assert.deepStrictEqual(m.get(PS), { count: 2, uploaded_at: "2026-12-28T09:00:00.000Z", file: "moi.xlsx" });
    assert.strictEqual((await AT.pageScripts(q, [])).size, 0);
});

(async () => {
    console.log("── AI Chatbot · Postgres thật ──");
    let ok = 0, failed = false;
    for (const [n, f] of tests) {
        try { await f(); ok++; console.log("  ✓", n); } catch (e) { console.error("  ✗", n); console.error(e); failed = true; break; }
    }
    // Dọn dữ liệu thử (chỉ các dòng mang mã thử "TESTAI_" — cả của lần chạy trước hỏng giữa chừng).
    const like = "TESTAI\\_%";
    await q("DELETE FROM ai_bot_jobs WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_bot_locks WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_bot_runs WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_bot_outbox WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_bot_notifications WHERE dedup_key LIKE @k", { k: "esc:TESTAI\\_%" });
    await q("DELETE FROM ai_bot_pages WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_kb_images WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_order_drafts WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_test_cases WHERE page_id LIKE @like", { like });
    for (const tb of ["sale_queue", "ai_bot_followups", "ai_bot_comments"]) await q(`DELETE FROM ${tb} WHERE page_id LIKE @like`, { like });
    await q("DELETE FROM pancake_pages WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_learning_questions WHERE page_id LIKE @like", { like });
    const pageKb = (await q("SELECT id FROM ai_kb_entries WHERE page_id LIKE @like", { like })).map((r) => r.id);
    if (pageKb.length) { await q("DELETE FROM ai_kb_revisions WHERE entry_id = ANY(@ids)", { ids: pageKb }); await q("DELETE FROM ai_kb_entries WHERE id = ANY(@ids)", { ids: pageKb }); }
    await q("DELETE FROM ai_bot_conversation_state WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_bot_provider_calls WHERE page_id LIKE @like", { like });
    await q("DELETE FROM ai_learning_questions WHERE market = 'ZZ'");
    const ids = (await q("SELECT id FROM ai_kb_entries WHERE market = 'ZZ'")).map((r) => r.id);
    if (ids.length) { await q("DELETE FROM ai_kb_revisions WHERE entry_id = ANY(@ids)", { ids }); await q("DELETE FROM ai_kb_entries WHERE id = ANY(@ids)", { ids }); }
    await pool.end();
    if (failed) process.exit(1);
    console.log(`\n${ok} phép thử Postgres đạt (dữ liệu thử đã dọn).`);
})();
