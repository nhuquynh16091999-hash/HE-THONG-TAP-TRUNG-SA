"""Bộ canh gác — đẩy sự cố lên mục 🔔 Thông báo của dashboard (bảng risk_alerts, migration 0019).

Sỹ Anh 22/12/2026: "đẩy thông báo về phần thông báo bên antalo (với nội dung là cập nhật hệ thống ...)". Mỗi sự cố ĐÃ BÁO
của canh gác là một dòng agent 'guardian' (nhãn "Cập nhật hệ thống" — risk/types.ts → EXTERNAL_AGENTS), khoá
"guardian:<khoá sự cố>". Lượt quét rủi ro mỗi giờ của dashboard chỉ tự đóng dòng của agent nó chạy (reconcile.ts →
keysToResolve) nên không đụng các dòng này: canh gác tự mở, tự cập nhật, tự đóng.

Kho số chết / chưa có bảng thì bỏ qua, không làm hỏng lượt soát (khi đó chỉ còn Telegram nếu đã đặt nhóm).
"""
import incidents as inc_mod

AGENT = "guardian"
PREFIX = "Cập nhật hệ thống: "
SEVERITY = {"critical": "critical", "warn": "warning"}

UPSERT = """
INSERT INTO risk_alerts (key, agent, severity, market, title, detail, action)
VALUES (%(key)s, %(agent)s, %(severity)s, NULL, %(title)s, %(detail)s, %(action)s)
ON CONFLICT (key) DO UPDATE SET
    severity = EXCLUDED.severity, title = EXCLUDED.title, detail = EXCLUDED.detail, action = EXCLUDED.action,
    last_seen_at = now(), resolved_at = NULL, status = 'open',
    first_seen_at = CASE WHEN risk_alerts.status <> 'open' THEN now() ELSE risk_alerts.first_seen_at END,
    seen_count = CASE WHEN risk_alerts.status <> 'open' THEN 1 ELSE risk_alerts.seen_count + 1 END,
    ack_at = CASE WHEN risk_alerts.status <> 'open' THEN NULL ELSE risk_alerts.ack_at END,
    ack_by = CASE WHEN risk_alerts.status <> 'open' THEN NULL ELSE risk_alerts.ack_by END,
    ack_by_name = CASE WHEN risk_alerts.status <> 'open' THEN NULL ELSE risk_alerts.ack_by_name END,
    ack_note = CASE WHEN risk_alerts.status <> 'open' THEN '' ELSE risk_alerts.ack_note END
"""


def row_of(key, inc):
    """Dòng risk_alerts của một sự cố đang mở (hàm thuần)."""
    lines = inc_mod.format_opened(inc).split("\n")
    action = lines[-1][2:] if lines[-1].startswith("→ ") else "Bộ canh gác đang theo dõi, 5 phút soát lại một lần."
    detail = [inc.get("detail", "")[:900]]
    if inc["fixes"]:
        detail.append("Đã tự sửa: " + "; ".join("%s %s" % ("✓" if f["ok"] else "✗", f["name"]) for f in inc["fixes"]))
    note = (inc.get("agent") or {}).get("note")
    if note:
        detail.append("Agent AI: " + note[:900])
    return {"key": "%s:%s" % (AGENT, key), "agent": AGENT, "severity": SEVERITY.get(inc["level"], "warning"),
            "title": PREFIX + inc["title"], "detail": "\n".join(x for x in detail if x), "action": action}


def publish(db, incidents, resolved):
    """Ghi các sự cố đã báo đang mở, đóng các sự cố vừa hết. Trả số dòng đã ghi; lỗi thì in ra và trả -1."""
    try:
        conn = db()
        n = 0
        for key, inc in incidents.items():
            if inc.get("notified_at") is not None:
                conn.execute(UPSERT, row_of(key, inc))
                n += 1
        for inc in resolved:
            conn.execute(
                "UPDATE risk_alerts SET status = 'resolved', resolved_at = now(), action = %s WHERE key = %s AND status = 'open'",
                (inc_mod.format_resolved(inc).split("\n")[-1], "%s:%s" % (AGENT, inc["key"])))
        # Dòng mồ côi (sổ canh gác bị xoá / đặt lại): đang mở trên trang mà canh gác không còn giữ → đóng.
        conn.execute("UPDATE risk_alerts SET status = 'resolved', resolved_at = now() "
                     "WHERE agent = %s AND status = 'open' AND NOT (key = ANY(%s))",
                     (AGENT, ["%s:%s" % (AGENT, k) for k in incidents]))
        return n
    except Exception as e:  # noqa: BLE001
        print("không ghi được mục Thông báo của dashboard:", str(e)[:200])
        return -1
