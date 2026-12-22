"""Bộ canh gác — phần dùng chung: hằng số, chạy lệnh, gọi HTTP, sổ JSON, gửi Telegram. Xem guardian.py."""
import json
import os
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.environ.get("TALPHA_APP_DIR") or os.path.abspath(os.path.join(HERE, "..", ".."))
DIR = os.environ.get("TALPHA_GUARDIAN_DIR") or os.path.join(APP, "data", "guardian")
PORT = os.environ.get("PORT_DASHBOARD", "3000")
BASE = "http://127.0.0.1:%s" % PORT
VN = timezone(timedelta(hours=7))
TG_TOKEN_NAME = "AI_TELEGRAM_BOT_TOKEN"     # bot báo cáo dùng chung token này (CLAUDE.md → Bot báo cáo)

PM2_APPS = ("talpha-dashboard", "talpha-zalo-alerts")
# việc nền: (tên, lịch chạy cách nhau tối đa bao nhiêu phút thì coi là đứng, có chạy lại tay được không)
UNITS = (
    ("sync", 135, True), ("report", 135, True), ("tracking", 135, True), ("snapshot", 135, True),
    ("pancake", 15, True), ("catalog", 50 * 60, True),
    # auto-confirm SỬA đơn thật trên POS và refresh chạy theo yêu cầu — không tự kích tay, lịch 20 giây sẽ tự chạy lại.
    ("auto-confirm", 10, False), ("refresh", 10, False),
)
# Lỗi do BÊN NGOÀI (khoá chết, mất quyền, hết quota) — code không sửa được, chỉ Sỹ Anh gỡ.
EXTERNAL = re.compile(
    r"API access blocked|Invalid access_token|access token|OAuth|has NOT grant|lỗi phân quyền|mã 103|code 190|"
    r"TKQC_LOI=|MAT_QUYEN=|SHOP_LOI=|request limit|rate limit|quota|hết hạn|401 Unauthorized|chưa đặt .*KEY", re.I)
# Dòng lỗi trong nhật ký dashboard đáng để ý…
LOG_ERR = re.compile(r"^\s*(?:⨯\s*)?(?:\[?[\w.]*\]?\s*)?((?:\w*Error|unhandledRejection|uncaughtException)\b.*|Postgres: .*)")
# …trừ tiếng ồn đã biết: trình duyệt giữ trang cũ sau deploy, khoá ngoài chết (đã có mục riêng), khách ngắt kết nối.
LOG_NOISE = re.compile(
    r"UnknownAction|Failed to find Server Action|failed-to-find-server-action|AbortError|ECONNRESET|aborted|"
    r"KHÔNG lấy được số|Postgres: permission denied|Invalid access_token|API access blocked|CredentialsSignin|NEXT_REDIRECT|NEXT_NOT_FOUND", re.I)
ANSI = re.compile(r"\x1b\[[0-9;]*m")
PROBES = ("/api/talpha/markets", "/api/talpha/sync-health", "/api/talpha/refresh", "/api/talpha/sheet-report?from={m1}&to={today}")


def now_ts():
    return int(time.time())


def sh(cmd, timeout=60):
    """Chạy một lệnh, trả (mã thoát, chữ in ra). Không bao giờ ném."""
    try:
        p = subprocess.run(["bash", "-c", cmd] if isinstance(cmd, str) else cmd, capture_output=True, text=True, timeout=timeout,
                           env=dict(os.environ, HOME=os.environ.get("HOME") or "/root",
                                    PATH=os.environ.get("PATH", "") + ":/usr/local/bin:/usr/bin:/bin"))
        return p.returncode, (p.stdout + p.stderr).strip()
    except subprocess.TimeoutExpired:
        return 124, "quá %d giây" % timeout
    except Exception as e:  # noqa: BLE001
        return 1, str(e)


def http(path, timeout=15, headers=None, insecure=False, base=BASE):
    """GET → (mã HTTP | 0 khi không nối được, phần đầu nội dung)."""
    req = urllib.request.Request(base + path, headers=headers or {})
    ctx = ssl._create_unverified_context() if insecure else None  # nosec B323 — gọi chính máy này qua 127.0.0.1
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:  # nosec B310 — địa chỉ cố định
            return r.status, r.read(600).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read(600).decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return 0, str(e)


def deploy_running():
    """Đang có lượt deploy / build (khởi động lại dashboard lúc này là phá lượt build — máy 1 GB RAM)."""
    _, out = sh("ps -eo args")
    return any(re.search(r"next build|vps-setup\.sh|npm (ci|install)", line) and "guardian" not in line
               for line in out.splitlines())


def finding(key, title, detail="", level="warn", owner="agent", fix=None):
    return {"key": key, "title": title, "detail": detail, "level": level, "owner": owner, "fix": fix}


def owner_of(text):
    return "human" if EXTERNAL.search(text or "") else "agent"


# ─── Sổ, Telegram ───

def load_json(name, default):
    try:
        with open(os.path.join(DIR, name)) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save_json(name, data):
    tmp = os.path.join(DIR, name + ".tmp")
    with open(tmp, "w") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, os.path.join(DIR, name))


def make_db():
    """Hàm lấy kết nối kho số (mở một lần, dùng chung cả lượt)."""
    box = {}

    def get():
        if "c" not in box:
            sys.path.insert(0, APP)
            from sync.core.pg import get_connection
            c = get_connection()
            c.execute("SET statement_timeout = '20s'")
            box["c"] = c
        return box["c"]
    return get


def telegram_token(db):
    """Bot Token từ kho khoá; giữ một bản ở file chỉ root đọc để vẫn báo được khi Postgres chết."""
    cache = os.path.join(DIR, ".tg")
    try:
        sys.path.insert(0, APP)
        from sync.core.credentials import read_credentials
        token = read_credentials(db()).get(TG_TOKEN_NAME, "")
        if token:
            fd = os.open(cache, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                f.write(token)
            return token
    except Exception:  # noqa: BLE001
        pass
    try:
        return open(cache).read().strip()
    except OSError:
        return ""


def send(text, db, quiet=False):
    """Gửi vào nhóm hệ thống. Chưa đặt nhóm / chưa có token thì chỉ in ra nhật ký. Không bao giờ in token."""
    chat = load_json("config.json", {}).get("chat_id")
    token = telegram_token(db) if chat else ""
    if not quiet:
        print("TIN:", text.replace("\n", " | ")[:400])
    if not chat or not token:
        print("(chưa gửi Telegram: %s)" % ("chưa đặt nhóm — guardian.py --set-chat" if not chat else "không đọc được Bot Token"))
        return False
    body = json.dumps({"chat_id": chat, "text": text[:3900], "link_preview_options": {"is_disabled": True}}).encode()
    req = urllib.request.Request("https://api.telegram.org/bot%s/sendMessage" % token, data=body,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:  # nosec B310 — api.telegram.org
            return r.status == 200
    except Exception as e:  # noqa: BLE001
        print("gửi Telegram lỗi:", str(e).replace(token, "***")[:200])
        return False
