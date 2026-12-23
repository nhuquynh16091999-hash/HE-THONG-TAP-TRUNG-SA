"""Bộ canh gác — các PHÉP SOÁT. Mỗi hàm nhận ctx, trả danh sách finding; chỉ đọc, không sửa gì. Xem guardian.py."""
import json
import os
import re
import shutil
import time
from datetime import datetime

from common import (ANSI, APP, LOG_ERR, LOG_NOISE, PM2_APPS, PORT, PROBES, UNITS, VN,
                    deploy_running, finding, http, owner_of, sh)

def check_system(ctx):
    out = []
    du = shutil.disk_usage("/")
    pct = du.used * 100 // du.total
    if pct >= 80:
        out.append(finding("system:disk", "Ổ đĩa máy chủ đầy %d%%" % pct, "Còn trống %.1f GB." % (du.free / 1e9),
                           level="critical" if pct >= 90 else "warn", owner="human", fix="free_disk"))
    mem = {}
    for line in open("/proc/meminfo"):
        k, v = line.split(":", 1)
        mem[k] = int(v.split()[0]) // 1024
    spare = mem.get("MemAvailable", 0) + mem.get("SwapFree", 0)
    if spare < 200:
        _, top = sh("ps -eo rss,args --sort=-rss | head -6 | cut -c1-110")
        out.append(finding("system:memory", "Máy chủ sắp cạn bộ nhớ (RAM + swap còn %d MB)" % spare, top, owner="human"))
    return out


def check_services(ctx):
    out = []
    for svc in ("postgresql", "nginx"):
        rc, state = sh(["systemctl", "is-active", svc])
        if state.strip() != "active":
            out.append(finding("service:" + svc, "Dịch vụ %s không chạy (%s)" % (svc, state.strip() or rc),
                               level="critical", fix="restart_unit:" + svc))
    return out


def check_db(ctx):
    try:
        conn = ctx["db"]()
        conn.execute("SELECT 1").fetchone()
        return []
    except Exception as e:  # noqa: BLE001
        ctx["db_down"] = True
        return [finding("db:connect", "Không nối được kho số Postgres", str(e)[:300], level="critical", owner="human")]


DEPLOY_GRACE_S = 900


def _deploy_grace(ctx, key):
    """Đang deploy thì lượt deploy tự khởi động lại dashboard / bot / nginx — hỏng thoáng qua vài giây là bình thường
    (23/12/2026: lượt soát rơi đúng giây deploy khởi động lại → báo 🔴 nhầm + xếp hàng agent). Tha ĐÚNG MỘT lượt cho mỗi
    key: lượt kế (5 phút sau) vẫn hỏng thì báo như thường, kể cả khi deploy còn chạy (deploy treo không che được lỗi)."""
    # Sự cố đã mở từ TRƯỚC thì không tha: bỏ qua một lượt là sổ tưởng đã hết và báo "đã xong" nhầm.
    if key in ctx["state"].get("incidents", {}) or not deploy_running():
        return False
    seen = ctx["state"].setdefault("deploy_grace", {})
    if ctx["now"] - seen.get(key, 0) < DEPLOY_GRACE_S:
        return False
    seen[key] = ctx["now"]
    return True


def check_dashboard(ctx):
    code = 0
    for i in range(3):
        code, _ = http("/login", timeout=10)
        if code == 200:
            break
        time.sleep(5)
    if code != 200:
        ctx["dashboard_down"] = True
        _, tail = sh("tail -n 12 /var/log/talpha/dashboard-error.log | cut -c1-200")
        return [finding("dashboard:http", "Dashboard không trả lời (HTTP %s ở cổng %s)" % (code or "không nối được", PORT),
                        ANSI.sub("", tail), level="critical", fix="restart_dashboard")]
    code, _ = http("/login", timeout=10, insecure=True, base="https://127.0.0.1")
    if code != 200:
        if _deploy_grace(ctx, "dashboard:https"):
            return []
        return [finding("dashboard:https", "Dashboard chạy nhưng cổng HTTPS (nginx) trả %s" % (code or "không nối được"),
                        level="critical", fix="restart_unit:nginx")]
    return []


def check_pm2(ctx):
    out = []
    rc, raw = sh("pm2 jlist", timeout=30)
    try:
        apps = {a["name"]: a for a in json.loads(raw[raw.index("["):])}
    except Exception:  # noqa: BLE001
        return [finding("pm2:daemon", "Không hỏi được pm2", raw[-300:], level="critical", owner="human")]
    samples = ctx["state"].setdefault("pm2_restarts", {})
    now = ctx["now"]
    for name in PM2_APPS:
        a = apps.get(name)
        status = a["pm2_env"]["status"] if a else "không có trong pm2"
        if status != "online":
            if _deploy_grace(ctx, "pm2:" + name):
                continue
            fix = None if deploy_running() else ("restart_dashboard" if name == "talpha-dashboard" else "restart_pm2:" + name)
            out.append(finding("pm2:" + name, "Tiến trình %s đang %s" % (name, status), level="critical", fix=fix))
            continue
        hist = [s for s in samples.get(name, []) if now - s[0] <= 3600] + [[now, a["pm2_env"]["restart_time"]]]
        samples[name] = hist
        jump = hist[-1][1] - hist[0][1]
        if jump >= 4:   # deploy khởi động lại 1 lần mỗi lượt — 4 lần trong một giờ là tự chết liên tục
            log = "/var/log/talpha/%s-error.log" % ("dashboard" if name == "talpha-dashboard" else "zalo-alerts")
            _, tail = sh("tail -n 15 %s | cut -c1-200" % log)
            out.append(finding("pm2crash:" + name, "%s tự khởi động lại %d lần trong 1 giờ" % (name, jump), ANSI.sub("", tail)))
    return out


def _unit_props(unit, props):
    _, raw = sh(["systemctl", "show", unit, "--timestamp=unix"] + ["-p" + p for p in props])
    return dict(line.split("=", 1) for line in raw.splitlines() if "=" in line)


def check_units(ctx):
    out = []
    now = ctx["now"]
    for name, stale_min, rerun in UNITS:
        svc, timer = "talpha-%s.service" % name, "talpha-%s.timer" % name
        p = _unit_props(svc, ["Result", "ExecMainStatus", "LoadState"])
        if p.get("LoadState") != "loaded":
            continue     # máy chưa dựng việc này
        if p.get("Result", "success") != "success":
            _, tail = sh("journalctl -u %s -n 14 --no-pager -o cat | cut -c1-220" % svc)
            out.append(finding("unit:" + name, "Việc nền %s hỏng (%s, mã %s)" % (name, p.get("Result"), p.get("ExecMainStatus")),
                               tail[-900:], owner=owner_of(tail), fix="rerun:" + name if rerun else None))
        t = _unit_props(timer, ["ActiveState", "LastTriggerUSec"])
        last = t.get("LastTriggerUSec", "").lstrip("@")
        age = (now - int(float(last))) // 60 if re.fullmatch(r"[\d.]+", last) and float(last) > 0 else None
        if t.get("ActiveState") != "active":
            out.append(finding("timer:" + name, "Lịch chạy %s đang tắt (%s)" % (name, t.get("ActiveState")), fix="restart_timer:" + name))
        elif age is not None and age > stale_min:
            out.append(finding("timer:" + name, "Lịch chạy %s đứng %d phút (bình thường ≤ %d)" % (name, age, stale_min),
                               fix="restart_timer:" + name))
    return out


def check_report(ctx):
    """Vòng báo cáo mỗi giờ (daily_guarded.sh ghi sync_health) — vòng hỏng mà dịch vụ vẫn thoát mã 0."""
    if ctx.get("db_down"):
        return []
    row = ctx["db"]().execute(
        "SELECT ok, sync_rc, format_rc, detail, EXTRACT(EPOCH FROM (now() - ts))::bigint FROM sync_health ORDER BY ts DESC LIMIT 1").fetchone()
    if not row:
        return []
    ok, sync_rc, fmt_rc, detail, age = row
    ctx["report_detail"] = detail or ""
    if age > 135 * 60:
        return [finding("report:stale", "Vòng báo cáo đứng %d phút — số trên Tổng quan / bot không mới" % (age // 60),
                        "Lượt gần nhất: sync=%s format=%s" % (sync_rc, fmt_rc), fix="rerun:report")]
    if not ok:
        owner = owner_of(detail)
        return [finding("report:failed", "Vòng báo cáo lỗi (sync=%s, format=%s)" % (sync_rc, fmt_rc), (detail or "")[:700],
                        owner=owner, fix=None if owner == "human" else "rerun:report")]
    return []


def check_freshness(ctx):
    if ctx.get("db_down"):
        return []
    out = []
    conn = ctx["db"]()
    owner = owner_of(ctx.get("report_detail", ""))
    ads = conn.execute("SELECT EXTRACT(EPOCH FROM (now() - max(sync_time)::timestamptz))::bigint FROM fb_ads_all").fetchone()[0]
    if ads is not None and ads > 3 * 3600:
        out.append(finding("fresh:ads", "Chi tiêu quảng cáo không được kéo %d giờ" % (ads // 3600),
                           "fb_ads_all đứng. " + ctx.get("report_detail", "")[:300], owner=owner))
    orders = conn.execute("SELECT EXTRACT(EPOCH FROM (now() - max(inserted_at)::timestamptz))::bigint FROM sale_order").fetchone()[0]
    hour = datetime.now(VN).hour
    if orders is not None and orders > 8 * 3600 and 10 <= hour <= 23:
        out.append(finding("fresh:orders", "Không có đơn POS mới nào vào kho %d giờ" % (orders // 3600),
                           "Đơn mới nhất trong sale_order cũ %d giờ — sync đơn hỏng hoặc shop đứng." % (orders // 3600), owner=owner))
    return out


PANCAKE_DEAD = "chưa có token Pancake đọc được page nào"      # đầu câu tóm tắt của sync/talpha/pancake_inbox_sync.py


def check_pancake(ctx):
    """Hộp thư Pancake: token chết thì lượt kéo tin vẫn ghi "ok" + thoát mã 0 (23/12/2026: 4 token chết từ 02/12, 22 ngày không
    ai biết). Phải thấy ở HAI lượt kéo liền nhau — một lượt có thể chỉ do Pancake chập chờn."""
    if ctx.get("db_down"):
        return []
    conn = ctx["db"]()
    runs = conn.execute("""SELECT coalesce(summary, ''), EXTRACT(EPOCH FROM started_at)::bigint FROM pancake_sync_runs
                           WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 2""").fetchall()
    if len(runs) < 2:
        return []
    how = "Lấy token mới ở Pancake rồi dán vào Quản trị → Khoá kết nối → Pancake."
    if all(r[0].startswith(PANCAKE_DEAD) for r in runs):
        last = conn.execute("""SELECT to_char(max(finished_at) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM') FROM pancake_sync_runs
                               WHERE status = 'ok' AND summary NOT LIKE %s""", (PANCAKE_DEAD + "%",)).fetchone()[0]
        return [finding("pancake:token", "Hộp thư Pancake ngừng kéo tin — mọi token đều không đọc được page nào",
                        "Lần cuối kéo được: %s. Tab Tin nhắn không có tin mới từ đó. %s" % (last or "chưa rõ", how),
                        level="critical", owner="human")]
    _, log = sh(["journalctl", "-u", "talpha-pancake", "--since", "@%d" % runs[1][1], "--no-pager", "-o", "cat"])
    bad = re.findall(r"TALPHA_PANCAKE_API_TOKEN(?:_(\d+))?: không đọc được danh sách page", log)
    dead = sorted({int(n or 1) for n in bad if bad.count(n) >= 2})
    if not dead:
        return []
    return [finding("pancake:token", "Token Pancake số %s đã chết — page của tài khoản đó không kéo được tin" % ", ".join(map(str, dead)),
                    how, owner="human")]


def check_log(ctx):
    """Lỗi MỚI trong nhật ký lỗi của dashboard từ lượt trước. Gom theo chữ ký (bỏ số); lỗi lặp lại thì đưa cho agent."""
    path = "/var/log/talpha/dashboard-error.log"
    st = ctx["state"].setdefault("log", {"offset": None, "sigs": {}})
    now = ctx["now"]
    try:
        size = os.path.getsize(path)
    except OSError:
        return []
    off = st.get("offset")
    if off is None or off > size:
        off = size if off is None else 0     # lượt đầu: bắt đầu từ cuối file; file bị cắt: đọc lại từ đầu
    with open(path, "rb") as f:
        f.seek(off)
        chunk = f.read(2_000_000)
    st["offset"] = off + len(chunk)
    lines = ANSI.sub("", chunk.decode("utf-8", "replace")).splitlines()
    for i, line in enumerate(lines):
        m = LOG_ERR.match(line)
        if not m or LOG_NOISE.search(line):
            continue
        sig = re.sub(r"[0-9a-f]{8,}|\d+", "N", m.group(1))[:140]
        s = st["sigs"].setdefault(sig, {"first": now, "n": 0, "cycles": 0, "last_cycle": 0, "sample": ""})
        s["n"] += 1
        if s["last_cycle"] != now:
            s["cycles"] += 1
            s["last_cycle"] = now
        s["last"] = now
        s["sample"] = "\n".join(x[:200] for x in lines[i:i + 7])
    out = []
    for sig, s in list(st["sigs"].items()):
        if now - s.get("last", 0) > 24 * 3600:
            del st["sigs"][sig]
        elif now - s["last"] <= 3 * 3600 and (s["cycles"] >= 2 or s["n"] >= 5):
            out.append((s["n"], finding("log:" + sig[:80], "Dashboard ném lỗi lặp lại: " + sig[:90],
                                        "%d lần từ %s.\n%s" % (s["n"], datetime.fromtimestamp(s["first"], VN).strftime("%d/%m %H:%M"), s["sample"]))))
    return [f for _, f in sorted(out, key=lambda x: -x[0])[:5]]


def check_api(ctx):
    if ctx.get("dashboard_down"):
        return []
    try:
        token = open(os.path.join(APP, "data", ".internal_token")).read().strip()
    except OSError:
        token = ""
    today = datetime.now(VN)
    out = []
    for tpl in PROBES:
        path = tpl.format(m1=today.strftime("%Y-%m-01"), today=today.strftime("%Y-%m-%d"))
        code, body = http(path, timeout=90, headers={"x-talpha-token": token})
        if code >= 500 or code == 0:
            route = path.split("?")[0]
            out.append(finding("api:" + route, "API %s trả lỗi %s" % (route, code or "không trả lời trong 90 giây"), body[:400]))
    return out


CHECKS = (("system", check_system), ("service", check_services), ("db", check_db), ("dashboard", check_dashboard),
          ("pm2", check_pm2), ("unit", check_units), ("report", check_report), ("fresh", check_freshness),
          ("pancake", check_pancake),
          ("log", check_log), ("api", check_api))
# Một hàm soát có thể sinh sự cố mang nhiều tiền tố
PREFIXES = {"pm2": ("pm2", "pm2crash"), "unit": ("unit", "timer")}
