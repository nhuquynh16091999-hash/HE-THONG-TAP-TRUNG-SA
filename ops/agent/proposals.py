#!/usr/bin/env python3
"""ANTALO — SỔ ĐỀ XUẤT CHỜ DUYỆT của agent (28/12/2026).

Sỹ Anh: "tao muốn nó là 1 agent độc lập tự động vá các lỗi hệ thống và tự động build thêm các tính năng hữu ích" ·
"cả 2 đều phải tao duyệt mới đẩy lên". Agent (Claude Code trên máy Mac, hướng dẫn: ops/agent/BUILDER_PROMPT.md) tự tìm
lỗi, tự vá, tự build tính năng ở NHÁNH RIÊNG rồi ghi một dòng vào sổ này. Dashboard đọc sổ, hiện mục "Chờ mày duyệt" ở
🔔 Thông báo → Cập nhật hệ thống. Lời duyệt CHỈ là câu Sỹ Anh nói trong Claude — sổ này không phải lời duyệt, và không
lệnh nào ở đây đẩy code hay deploy.

    proposals.py add --id agent/va-<tên> --kind ban-va --title … --why … --what … --tests … --risk … --commit <mã>
    proposals.py mark <id> da-len|tu-choi|rut --note …
    proposals.py list            in sổ (JSON) — chỉ đọc

Sổ: $TALPHA_APP_DIR/data/agent/proposals.json (ngoài git). File chứ không phải bảng: kho số chết vẫn ghi / đọc được.
"""
import argparse
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.environ.get("TALPHA_APP_DIR") or os.path.abspath(os.path.join(HERE, "..", ".."))
DIR = os.environ.get("TALPHA_AGENT_DIR") or os.path.join(APP, "data", "agent")
FILE = "proposals.json"
KINDS = ("ban-va", "tinh-nang", "giao-dien", "he-thong")
OPEN = "cho-duyet"
CLOSED = ("da-len", "tu-choi", "rut")
ID_RE = re.compile(r"^(agent|guardian)/[a-z0-9][a-z0-9-]{2,60}$")
LIMITS = {"title": 160, "why": 900, "what": 900, "tests": 500, "risk": 500, "note": 500, "source": 120, "commit": 40}
KEEP_CLOSED = 60          # sổ giữ từng này đề xuất đã đóng gần nhất
MAX_OPEN = 5              # đang chờ duyệt đủ từng này thì agent KHÔNG làm thêm — chờ Sỹ Anh duyệt bớt


def clean(text, limit):
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


def upsert(items, fields, now):
    """Thêm / ghi đè đề xuất theo id (hàm thuần). Trả (items mới, lỗi | None). Đề xuất đã đóng không mở lại bằng `add`."""
    pid = str(fields.get("id") or "")
    if not ID_RE.match(pid):
        return items, "id phải là tên nhánh dạng agent/<chữ-thường-số-gạch>"
    if fields.get("kind") not in KINDS:
        return items, "kind phải là một trong: " + ", ".join(KINDS)
    row = {"id": pid, "kind": fields["kind"], "status": OPEN, "at": now, "closed_at": None, "note": ""}
    for key in ("title", "why", "what", "tests", "risk", "source", "commit"):
        row[key] = clean(fields.get(key), LIMITS[key])
    for key in ("title", "why", "what", "tests", "commit"):
        if not row[key]:
            return items, "thiếu --" + key
    old = next((p for p in items if p.get("id") == pid), None)
    if old and old.get("status") != OPEN:
        return items, "đề xuất %s đã đóng (%s) — dùng nhánh / id mới" % (pid, old.get("status"))
    if not old and sum(1 for p in items if p.get("status") == OPEN) >= MAX_OPEN:
        return items, "đang có %d đề xuất chờ duyệt — không nhận thêm, chờ Sỹ Anh duyệt bớt" % MAX_OPEN
    if old:
        row["at"] = old.get("at") or now      # sửa lại đề xuất thì giữ giờ đề xuất đầu
    return [p for p in items if p.get("id") != pid] + [row], None


def mark(items, pid, status, note, now):
    """Đóng một đề xuất (hàm thuần). Trả (items mới, lỗi | None)."""
    if status not in CLOSED:
        return items, "trạng thái phải là: " + ", ".join(CLOSED)
    hit = next((p for p in items if p.get("id") == pid), None)
    if not hit:
        return items, "không có đề xuất " + pid
    done = dict(hit, status=status, closed_at=now, note=clean(note, LIMITS["note"]))
    rest = [p for p in items if p.get("id") != pid]
    closed = sorted([p for p in rest if p.get("status") != OPEN] + [done], key=lambda p: p.get("closed_at") or 0)
    return [p for p in rest if p.get("status") == OPEN] + closed[-KEEP_CLOSED:], None


def load():
    try:
        with open(os.path.join(DIR, FILE), encoding="utf-8") as f:
            data = json.load(f)
        return [p for p in data if isinstance(p, dict)] if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def save(items):
    os.makedirs(DIR, exist_ok=True)
    tmp = os.path.join(DIR, FILE + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=1)
    os.replace(tmp, os.path.join(DIR, FILE))


def main(argv=None):
    ap = argparse.ArgumentParser(description="Sổ đề xuất chờ duyệt của agent ANTALO")
    sub = ap.add_subparsers(dest="cmd", required=True)
    add = sub.add_parser("add")
    for key in ("id", "kind", "title", "why", "what", "tests", "risk", "source", "commit"):
        add.add_argument("--" + key, default="")
    mk = sub.add_parser("mark")
    mk.add_argument("id")
    mk.add_argument("status")
    mk.add_argument("--note", default="")
    sub.add_parser("list")
    args = ap.parse_args(argv)
    items, now = load(), int(time.time())
    if args.cmd == "list":
        print(json.dumps({"open": sum(1 for p in items if p.get("status") == OPEN), "max_open": MAX_OPEN,
                          "items": items}, ensure_ascii=False, indent=1))
        return 0
    if args.cmd == "add":
        items, err = upsert(items, vars(args), now)
    else:
        items, err = mark(items, args.id, args.status, args.note, now)
    if err:
        print("LỖI: " + err, file=sys.stderr)
        return 2
    save(items)
    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
