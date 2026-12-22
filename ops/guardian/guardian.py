#!/usr/bin/env python3
"""ANTALO — BỘ CANH GÁC máy chủ (22/12/2026, Sỹ Anh: "xây dựng 1 hệ thống agent độc lập tự động kiểm soát lỗi và
fix lỗi toàn bộ hệ thống").

Chạy TRÊN MÁY CHỦ mỗi 5 phút (talpha-guardian.timer — ops/deploy/vps-guardian-setup.sh). Mỗi lượt:
  1. SOÁT: dịch vụ nền (Postgres, nginx), dashboard, bot, từng việc nền systemd + lịch của nó, vòng báo cáo,
     độ tươi số liệu, lỗi mới trong nhật ký dashboard, vài route API chính (15 phút/lần), ổ đĩa + bộ nhớ.
  2. TỰ SỬA lỗi VẬN HÀNH bằng thao tác an toàn, lặp lại vô hại: khởi động lại tiến trình chết, chạy lại việc nền
     hỏng, bật lại lịch đứng, dọn nhật ký khi đĩa đầy. KHÔNG đụng code, KHÔNG đụng dữ liệu, KHÔNG deploy.
  3. Sửa 2 lần chưa hết, hoặc lỗi cần đọc code → xếp hàng cho AGENT AI trên máy Mac (ops/guardian/AGENT_PROMPT.md):
     agent chẩn đoán, sửa ở nhánh riêng, chạy phép thử, rồi CHỜ Sỹ Anh duyệt mới deploy.
  4. BÁO ở mục 🔔 Thông báo của dashboard ("Cập nhật hệ thống: …" — board.py) lúc phát hiện, cập nhật tiến độ, tự đóng
     khi hết. Đã đặt nhóm Telegram (--set-chat, tuỳ chọn) thì gửi thêm vào đó + mỗi sáng một tin tổng kết.

Lệnh:
  guardian.py                 một lượt soát + sửa + báo (timer gọi)
  guardian.py --dry-run       chỉ soát, in kết quả — không sửa, không gửi, không ghi sổ
  guardian.py --full          soát cả các route API (bình thường 15 phút một lần)
  guardian.py --status        in sổ sự cố đang mở (JSON)
  guardian.py --queue         in sự cố đang chờ agent AI (JSON)
  guardian.py --agent-mark KEY STATUS [--note ...] [--branch ...]   agent ghi tiến độ (claimed/proposed/need_human/done)
  guardian.py --say "..."     gửi một tin vào nhóm hệ thống
  guardian.py --set-chat ID   đặt nhóm Telegram nhận tin + gửi thử

Sổ + cấu hình: $TALPHA_APP_DIR/data/guardian/ (state.json, config.json {"chat_id": ...}) — ngoài git.
"""
import argparse
import fcntl
import json
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import board  # noqa: E402
import incidents as inc_mod  # noqa: E402
from checks import CHECKS, PREFIXES  # noqa: E402
from common import DIR, VN, finding, load_json, make_db, now_ts, save_json, send  # noqa: E402
from fixes import run_fix  # noqa: E402


def run_checks(state, full):
    ctx = {"state": state, "now": now_ts(), "db": make_db()}
    findings, checked = [], set()
    for name, fn in CHECKS:
        if name == "api" and not full:
            continue
        try:
            findings += fn(ctx)
            checked.update(PREFIXES.get(name, (name,)))
        except Exception as e:  # noqa: BLE001 — một phép soát hỏng không được làm mù các phép khác
            findings.append(finding("guardian:" + name, "Bộ canh gác: phép soát '%s' tự lỗi" % name, repr(e)[:300]))
    checked.add("guardian")
    return ctx, findings, checked


def cycle(args):
    state = load_json("state.json", {})
    state["cycle"] = state.get("cycle", 0) + 1
    full = args.full or state["cycle"] % 3 == 0
    ctx, findings, checked = run_checks(state, full)
    now = ctx["now"]
    if args.dry_run:
        print(json.dumps({"full": full, "findings": findings}, ensure_ascii=False, indent=1))
        return 0
    todo = inc_mod.reconcile(state, findings, checked, now)
    incs = state["incidents"]
    for key, spec in todo["fixes"]:
        ok, out = run_fix(spec)
        inc_mod.record_fix(state, key, spec, ok, out, now_ts())
        print("SỬA %s [%s] → %s %s" % (key, spec, "ok" if ok else "hỏng", out))
    db = ctx["db"]
    for key in todo["opened"]:
        send(inc_mod.format_opened(incs[key]), db)
    for key in todo["escalated"]:
        if key not in todo["opened"]:
            send(inc_mod.format_escalated(incs[key]), db)
    for key in todo["reminders"]:
        send(inc_mod.format_opened(incs[key], reminder=True, now=now), db)
    for inc in todo["resolved"]:
        send(inc_mod.format_resolved(inc), db)
    board.publish(db, incs, todo["resolved"])     # mục 🔔 Thông báo của dashboard

    c = state.setdefault("counters", {})
    for k, n in (("runs", 1), ("opened", len(todo["opened"])), ("fixes", len(todo["fixes"])), ("escalated", len(todo["escalated"]))):
        c[k] = c.get(k, 0) + n
    today = datetime.now(VN)
    if today.hour >= 8 and state.get("heartbeat_day") != today.strftime("%Y-%m-%d"):
        if state.get("heartbeat_day"):          # lượt đầu tiên sau khi cài không gửi tin tổng kết rỗng
            send(inc_mod.format_heartbeat(state, now), db)
        state["heartbeat_day"] = today.strftime("%Y-%m-%d")
        state["counters"] = {}
    state["last_run"] = now
    save_json("state.json", state)
    print("lượt %d%s: %d điều đang hỏng, %d sự cố mở" % (state["cycle"], " (đủ)" if full else "", len(findings), len(incs)))
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--full", action="store_true")
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--queue", action="store_true")
    ap.add_argument("--agent-mark", nargs=2, metavar=("KEY", "STATUS"))
    ap.add_argument("--note", default="")
    ap.add_argument("--branch", default="")
    ap.add_argument("--say")
    ap.add_argument("--set-chat")
    args = ap.parse_args()
    os.makedirs(DIR, mode=0o700, exist_ok=True)

    if args.dry_run:
        return cycle(args)
    with open(os.path.join(DIR, "lock"), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.status or args.queue:
            state = load_json("state.json", {})
            data = inc_mod.agent_queue(state) if args.queue else {
                "last_run": state.get("last_run"), "age_seconds": now_ts() - state.get("last_run", 0),
                "chat_set": bool(load_json("config.json", {}).get("chat_id")),
                "incidents": state.get("incidents", {}), "recent": state.get("history", [])[-8:]}
            print(json.dumps(data, ensure_ascii=False, indent=1))
            return 0
        if args.say:
            return 0 if send(args.say, make_db()) else 1
        if args.set_chat:
            save_json("config.json", dict(load_json("config.json", {}), chat_id=args.set_chat))
            ok = send("🛡 Bộ canh gác ANTALO đã nối với nhóm này. Lỗi hệ thống, việc tự sửa và báo cáo của agent AI sẽ gửi ở đây.", make_db())
            return 0 if ok else 1
        if args.agent_mark:
            state = load_json("state.json", {})
            inc = inc_mod.agent_mark(state, args.agent_mark[0], args.agent_mark[1], args.note, args.branch, now_ts())
            if inc is None:
                print("không có sự cố đang mở với khoá này")
                return 1
            save_json("state.json", state)
            board.publish(make_db(), state.get("incidents", {}), [])
            send("🤖 Agent AI — %s\n%s" % (inc["title"], inc_mod.format_opened(inc).split("\n")[-1] +
                                           ("\n" + args.note[:1500] if args.note and args.agent_mark[1] != "need_human" else "")), make_db())
            return 0
        return cycle(args)


if __name__ == "__main__":
    sys.exit(main())
