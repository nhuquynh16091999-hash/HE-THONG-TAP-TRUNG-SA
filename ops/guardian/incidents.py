"""Sổ sự cố của bộ canh gác — phần THUẦN (không gọi máy, không gọi mạng) để thử được ở mọi nơi.

Một lượt soát (guardian.py) đưa vào danh sách `findings` — mỗi mục là một điều đang hỏng:
    {key, title, detail, level: "critical" | "warn", owner: "agent" | "human", fix: tên cách sửa | None}

`reconcile` so với sổ đang giữ rồi trả về VIỆC PHẢI LÀM của lượt này:
    fixes     [(key, tên cách sửa)]   — chạy cách sửa vận hành (tối đa MAX_FIXES lần một sự cố, cách nhau FIX_GAP)
    opened    [key]                   — sự cố mới đủ chắc để báo
    escalated [key]                   — hết cách tự sửa / lỗi cần đọc code → xếp hàng cho agent AI
    reminders [key]                   — còn mở lâu, nhắc lại
    resolved  [bản ghi]               — đã hết (chỉ gồm sự cố từng báo)

Ai xử lý (owner):
    agent — lỗi có thể nằm ở code / cấu hình: tự sửa vận hành không hết thì agent AI trên máy Mac vào chẩn đoán.
    human — lỗi ở bên ngoài (khoá hết hạn, Meta chặn, hết dung lượng…): chỉ Sỹ Anh gỡ được, không đưa cho agent.
"""

MAX_FIXES = 2            # số lần tự sửa vận hành cho một sự cố trước khi chuyển lên agent
FIX_GAP = 9 * 60         # giây giữa hai lần tự sửa cùng một sự cố
REMIND_AFTER = 6 * 3600  # sự cố còn mở thì nhắc lại sau từng này giây
CONFIRM = {"critical": 1, "warn": 2}   # số lượt soát liền nhau thấy lỗi thì mới báo (chống kêu oan)
HISTORY_MAX = 60

# Trạng thái agent AI ghi lại: pending (chờ agent) → claimed (đang xem) → proposed (có bản sửa chờ duyệt)
# | need_human (không sửa bằng code được) | done (đã deploy bản sửa).
AGENT_ACTIVE = ("claimed", "proposed", "need_human", "done")


def prefix_of(key):
    return key.split(":", 1)[0]


def _new_incident(f, now):
    return {"title": f["title"], "detail": f.get("detail", ""), "level": f.get("level", "warn"),
            "owner": f.get("owner", "agent"), "first_seen": now, "last_seen": now, "seen": 0,
            "fixes": [], "notified_at": None, "reminded_at": None, "agent": None}


def reconcile(state, findings, checked_prefixes, now):
    """Cập nhật state["incidents"] tại chỗ theo kết quả lượt soát; trả việc phải làm (xem đầu file)."""
    incidents = state.setdefault("incidents", {})
    history = state.setdefault("history", [])
    todo = {"fixes": [], "opened": [], "escalated": [], "reminders": [], "resolved": []}
    present = set()

    for f in findings:
        key = f["key"]
        present.add(key)
        inc = incidents.get(key)
        if inc is None:
            inc = incidents[key] = _new_incident(f, now)
        inc.update(title=f["title"], detail=f.get("detail", ""), level=f.get("level", "warn"),
                   owner=f.get("owner", "agent"), last_seen=now)
        inc["seen"] += 1

        fix = f.get("fix")
        fixes = inc["fixes"]
        can_fix = bool(fix) and len(fixes) < MAX_FIXES and (not fixes or now - fixes[-1]["at"] >= FIX_GAP)
        if can_fix:
            todo["fixes"].append((key, fix))

        if inc["notified_at"] is None and inc["seen"] >= CONFIRM.get(inc["level"], 2):
            inc["notified_at"] = now
            todo["opened"].append(key)
        elif inc["notified_at"] is not None and now - (inc["reminded_at"] or inc["notified_at"]) >= REMIND_AFTER:
            inc["reminded_at"] = now
            todo["reminders"].append(key)

        if inc["owner"] == "agent" and inc["agent"] is None and not can_fix:
            fix_exhausted = bool(fix) and len(fixes) >= MAX_FIXES and now - fixes[-1]["at"] >= FIX_GAP
            fix_waiting = bool(fix) and not fix_exhausted          # vừa sửa xong, chờ lượt sau xem có hết không
            if fix_exhausted or (not fix and inc["seen"] >= 2) or (not fix_waiting and not fix and inc["level"] == "critical"):
                inc["agent"] = {"status": "pending", "at": now, "note": "", "branch": ""}
                todo["escalated"].append(key)

    for key in list(incidents):
        if key in present or prefix_of(key) not in checked_prefixes:
            continue
        inc = incidents.pop(key)
        inc.update(key=key, resolved_at=now)
        history.append(inc)
        if inc["notified_at"] is not None:
            todo["resolved"].append(inc)
    del history[:-HISTORY_MAX]
    return todo


def record_fix(state, key, name, ok, out, now):
    inc = state.get("incidents", {}).get(key)
    if inc is not None:
        inc["fixes"].append({"at": now, "name": name, "ok": bool(ok), "out": str(out)[-300:]})


def agent_queue(state):
    """Sự cố đang chờ agent AI (trạng thái pending), cũ nhất trước."""
    rows = [dict(inc, key=key) for key, inc in state.get("incidents", {}).items()
            if inc.get("agent") and inc["agent"].get("status") == "pending"]
    return sorted(rows, key=lambda r: r["first_seen"])


def agent_mark(state, key, status, note, branch, now):
    inc = state.get("incidents", {}).get(key)
    if inc is None:
        return None
    if status not in ("pending",) + AGENT_ACTIVE:
        raise ValueError("trạng thái không hợp lệ: %s" % status)
    inc["agent"] = {"status": status, "at": now, "note": note or "", "branch": branch or ""}
    return inc


# ─── Soạn tin Telegram (chữ trơn) ───────────────────────────────────────────────────────────────

def _dur(seconds):
    m = int(max(0, seconds) // 60)
    return "%d phút" % m if m < 120 else "%d giờ %d phút" % (m // 60, m % 60)


def _fix_lines(inc):
    out = []
    for fx in inc["fixes"]:
        out.append("  %s %s%s" % ("✓" if fx["ok"] else "✗", fx["name"], "" if fx["ok"] else " — " + fx["out"][-120:]))
    return out


def format_opened(inc, reminder=False, now=None):
    icon = "🔴" if inc["level"] == "critical" else "🟠"
    head = "%s %s%s" % (icon, "CÒN LỖI: " if reminder else "", inc["title"])
    lines = [head]
    if reminder and now:
        lines.append("Đã kéo dài %s." % _dur(now - inc["first_seen"]))
    if inc.get("detail"):
        lines.append(inc["detail"][:700])
    if inc["fixes"]:
        lines.append("Đã tự sửa:")
        lines += _fix_lines(inc)
    if inc["owner"] == "human":
        lines.append("→ Lỗi ở bên ngoài hệ thống (khoá / quyền / tài nguyên) — cần Sỹ Anh xử lý, agent không sửa được.")
    elif inc.get("agent"):
        st = inc["agent"]["status"]
        lines.append({"pending": "→ Đã xếp hàng cho agent AI trên máy Mac chẩn đoán.",
                      "claimed": "→ Agent AI đang chẩn đoán.",
                      "proposed": "→ Agent AI đã có bản sửa, chờ Sỹ Anh duyệt: " + inc["agent"].get("branch", ""),
                      "need_human": "→ Agent AI kết luận cần Sỹ Anh xử lý: " + inc["agent"].get("note", "")[:300],
                      "done": "→ Bản sửa đã deploy, đang chờ lượt soát xác nhận."}.get(st, ""))
    elif inc["fixes"]:
        lines.append("→ Lượt soát sau (5 phút) sẽ báo đã hết hay chưa.")
    return "\n".join(x for x in lines if x)


def format_escalated(inc):
    return "🤖 Chuyển cho agent AI: %s\nTự sửa vận hành %d lần chưa hết. Agent trên máy Mac sẽ đọc nhật ký + code ở lượt chạy kế." % (
        inc["title"], len(inc["fixes"]))


def format_resolved(inc):
    how = "sau khi tự sửa (%s)" % inc["fixes"][-1]["name"] if inc["fixes"] and inc["fixes"][-1]["ok"] else "tự hết"
    if inc.get("agent") and inc["agent"].get("status") == "done":
        how = "sau bản sửa của agent AI"
    return "✅ ĐÃ HẾT: %s\nKéo dài %s, %s." % (inc["title"], _dur(inc["resolved_at"] - inc["first_seen"]), how)


def format_heartbeat(state, now):
    c = state.get("counters", {})
    open_ = state.get("incidents", {})
    lines = ["🛡 ANTALO canh gác — báo cáo sáng",
             "24 giờ qua: soát %d lượt · phát hiện %d sự cố · tự sửa %d lần · chuyển agent AI %d." % (
                 c.get("runs", 0), c.get("opened", 0), c.get("fixes", 0), c.get("escalated", 0))]
    if open_:
        lines.append("Đang mở %d sự cố:" % len(open_))
        for inc in sorted(open_.values(), key=lambda i: i["first_seen"])[:10]:
            lines.append("  • %s (%s)" % (inc["title"], _dur(now - inc["first_seen"])))
    else:
        lines.append("Không có sự cố nào đang mở.")
    return "\n".join(lines)
