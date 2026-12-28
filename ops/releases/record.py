#!/usr/bin/env python3
"""ANTALO — SỔ BẢN CẬP NHẬT (28/12/2026, Sỹ Anh: "thay đổi kiểu như các bản vá cập nhật hệ thống giống với android, ios").

Mỗi lượt deploy THÀNH CÔNG là một "bản cập nhật" có số bản (năm.tháng.ngày[.lần trong ngày]) và danh sách thay đổi = các
commit từ bản chạy được gần nhất tới bản này. Lượt deploy chết dở (27/12/2026: `next build` hết RAM, dashboard chạy code cũ
mà không ai biết) cũng được ghi, là một bản "cài hỏng".

Script deploy gọi (ops/deploy/vps-setup.sh, vps-deploy.sh):
    record.py start     TRƯỚC khi kéo code: đánh dấu "đang cài"; dấu cũ còn nằm đó = lượt trước chết dở → ghi bản hỏng
    record.py finish    SAU khi dashboard đã chuyển sang bản mới: ghi bản cập nhật
    record.py status    in sổ (JSON) — chỉ đọc
Lần đầu chưa có sổ: dựng lại các bản cũ từ `git reflog` (mỗi lần `reset: moving to origin/main` là một lượt deploy).

Sổ: $TALPHA_APP_DIR/data/releases/ (ngoài git) — releases.jsonl (mỗi dòng một bản), pending.json (dấu đang cài).
File chứ không phải bảng Postgres: kho số chết thì deploy vẫn ghi được, và màn hình vẫn đọc được.
Script này CHỈ lưu commit thô; xếp loại (tính năng / giao diện / bản vá…) làm lúc đọc ở
dashboard-ui/src/lib/talpha/releases/notes.ts — sửa luật xếp loại là cả lịch sử xếp lại, khỏi ghi lại sổ.
Hỏng ở đây không bao giờ được làm hỏng deploy: mọi lệnh thoát mã 0.
"""
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.environ.get("TALPHA_APP_DIR") or os.path.abspath(os.path.join(HERE, "..", ".."))
DIR = os.environ.get("TALPHA_RELEASES_DIR") or os.path.join(APP, "data", "releases")
VN = timezone(timedelta(hours=7))
SEP, END = "\x1f", "\x1e"
LOG_FORMAT = SEP.join(["%h", "%ct", "%s", "%(trailers:key=Loai,valueonly,separator=%x20)",
                       "%(trailers:key=Sua-cho,valueonly,separator=%x20)", "%b"]) + END
MAX_COMMITS = 80          # một bản gom quá nhiều commit thì chỉ giữ từng này dòng mới nhất
BACKFILL_MAX = 40
KEEP = 200                # sổ giữ từng này bản gần nhất


def git(*args):
    p = subprocess.run(["git", "-C", APP] + list(args), capture_output=True, text=True, timeout=60)
    return p.returncode, p.stdout


def head():
    rc, out = git("rev-parse", "--short", "HEAD")
    return out.strip() if rc == 0 else ""


def parse_log(raw):
    """Chữ `git log --format=LOG_FORMAT` → [{h, t, s, loai, fixes}] (hàm thuần). Bỏ commit gộp nhánh."""
    out = []
    for rec in raw.split(END):
        parts = rec.strip("\n").split(SEP)
        if len(parts) < 6 or not parts[0]:
            continue
        h, t, s, loai, fixes, body = parts[:6]
        if re.match(r"(?i)^(merge|gộp) ", s):
            continue
        if not fixes.strip():
            m = re.search(r"This reverts commit ([0-9a-f]{7,40})", body)
            fixes = m.group(1) if m else ""
        out.append({"h": h, "t": int(t or 0), "s": s.strip()[:300], "loai": loai.strip().lower() or None,
                    "fixes": fixes.strip().split(" ")[0][:12] or None})
    return out


def commits_between(frm, to):
    """Commit có ở `to` mà chưa có ở `frm`, mới nhất trước. Không tính được khoảng (repo nông, mã lạ) → chỉ commit `to`."""
    rc, raw = (1, "")
    if frm and frm != to:
        rc, raw = git("log", "--no-merges", "-n", str(MAX_COMMITS), "--format=" + LOG_FORMAT, "%s..%s" % (frm, to))
    if rc != 0 or not frm:
        rc, raw = git("log", "--no-merges", "-n", "1", "--format=" + LOG_FORMAT, to)
    return parse_log(raw)


def version_for(releases, ts):
    """Số bản: năm.tháng.ngày giờ VN, bản thứ hai trong ngày thêm ".2" (hàm thuần)."""
    day = datetime.fromtimestamp(ts, VN).strftime("%y.%m.%d")
    n = sum(1 for r in releases if r.get("version") and (r["version"] == day or r["version"].startswith(day + ".")))
    return day if n == 0 else "%s.%d" % (day, n + 1)


def last_ok(releases):
    for r in reversed(releases):
        if r.get("status") == "ok":
            return r
    return None


def moves_from_reflog(raw):
    """Chữ `git reflog --date=unix --format=%h<SEP>%gd<SEP>%gs` → [(mã, giờ)] các lượt deploy, cũ nhất trước (hàm thuần).
    Hai lượt liền nhau cùng một mã (deploy lại, không có code mới) gộp làm một."""
    moves = []
    for line in raw.splitlines():
        parts = line.split(SEP)
        m = re.search(r"@\{(\d+)\}", parts[1]) if len(parts) == 3 else None
        if m and parts[2].startswith("reset: moving to origin/"):
            moves.append((parts[0], int(m.group(1))))
    moves.reverse()
    out = []
    for h, t in moves:
        if not out or out[-1][0] != h:
            out.append((h, t))
    return out


def backfill():
    """Dựng lại các bản cũ từ reflog. Không biết lượt nào build hỏng nên coi mọi lượt là đã cài."""
    rc, raw = git("reflog", "show", "--date=unix", "--format=%h" + SEP + "%gd" + SEP + "%gs", "HEAD")
    moves = moves_from_reflog(raw if rc == 0 else "")[-(BACKFILL_MAX + 1):]
    releases = []
    for (prev, _), (h, t) in zip(moves, moves[1:]):
        commits = commits_between(prev, h)
        if commits:
            releases.append({"version": version_for(releases, t), "status": "ok", "source": "backfill", "from": prev,
                             "to": h, "started_at": t, "finished_at": t, "commits": commits})
    return releases


# ─── Sổ ───

def load():
    """(các bản, đã có sổ chưa)."""
    try:
        with open(os.path.join(DIR, "releases.jsonl"), encoding="utf-8") as f:
            return [json.loads(line) for line in f if line.strip()], True
    except OSError:
        return [], False


def save(releases):
    os.makedirs(DIR, exist_ok=True)
    tmp = os.path.join(DIR, "releases.jsonl.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        for r in releases[-KEEP:]:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    os.replace(tmp, os.path.join(DIR, "releases.jsonl"))


def read_pending():
    try:
        with open(os.path.join(DIR, "pending.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def clear_pending():
    try:
        os.remove(os.path.join(DIR, "pending.json"))
    except OSError:
        pass


def close_stale(releases, pending, now_head):
    """Dấu "đang cài" của lượt TRƯỚC còn nằm đó = lượt ấy chết dở. Code đã kéo về (HEAD khác bản chạy được gần nhất)
    thì ghi một bản "cài hỏng"; chết trước cả khi kéo code thì không có gì để ghi. Trả bản vừa ghi | None (hàm thuần
    trừ commits_between)."""
    ok = last_ok(releases)
    base = ok["to"] if ok else pending.get("head_before")
    if not now_head or not base or now_head == base:
        return None
    commits = commits_between(base, now_head)
    if not commits:
        return None
    rec = {"version": None, "status": "failed", "source": "deploy", "from": base, "to": now_head,
           "started_at": pending.get("started_at"), "finished_at": None, "commits": commits}
    releases.append(rec)
    return rec


def cmd_start():
    releases, existed = load()
    if not existed:
        releases = backfill()
        print("   sổ bản cập nhật: dựng lại %d bản cũ từ nhật ký git" % len(releases))
    pending = read_pending()
    if pending:
        rec = close_stale(releases, pending, head())
        if rec:
            print("   sổ bản cập nhật: lượt cài trước chết dở ở %s — đã ghi là bản cài hỏng" % rec["to"])
    save(releases)
    with open(os.path.join(DIR, "pending.json"), "w", encoding="utf-8") as f:
        json.dump({"started_at": int(time.time()), "head_before": head()}, f)


def cmd_finish():
    now = int(time.time())
    releases, existed = load()
    pending = read_pending() or {}
    to = head()
    if not existed:
        # Lượt deploy đầu tiên có script này: `start` chưa kịp chạy. Reflog đã có lượt vừa xong → nó là bản mới nhất.
        releases = backfill()
        if releases and releases[-1]["to"] == to:
            releases[-1].update(source="deploy", finished_at=now)
        save(releases)
        clear_pending()
        print("   sổ bản cập nhật: dựng lại %d bản từ nhật ký git" % len(releases))
        return
    ok = last_ok(releases)
    base = ok["to"] if ok else pending.get("head_before")
    commits = commits_between(base, to) if base != to else []
    if commits:
        rec = {"version": version_for(releases, now), "status": "ok", "source": "deploy", "from": base, "to": to,
               "started_at": pending.get("started_at") or now, "finished_at": now, "commits": commits}
        releases.append(rec)
        save(releases)
        print("   bản cập nhật %s: %d thay đổi (%s → %s)" % (rec["version"], len(commits), base, to))
    else:
        print("   sổ bản cập nhật: không có thay đổi mới so với bản đang chạy (%s)" % to)
    clear_pending()


def cmd_status():
    releases, existed = load()
    print(json.dumps({"existed": existed, "pending": read_pending(), "count": len(releases), "last": releases[-3:]},
                     ensure_ascii=False, indent=1))


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    fn = {"start": cmd_start, "finish": cmd_finish, "status": cmd_status}.get(cmd)
    if fn is None:
        print("dùng: record.py start | finish | status")
        return 0
    try:
        os.makedirs(DIR, exist_ok=True)
        fn()
    except Exception as e:  # noqa: BLE001 — sổ hỏng không được làm hỏng deploy
        print("   !! sổ bản cập nhật lỗi (deploy vẫn tiếp tục): %s" % str(e)[:200])
    return 0


if __name__ == "__main__":
    sys.exit(main())
