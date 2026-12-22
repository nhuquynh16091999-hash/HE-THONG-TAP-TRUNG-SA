"""Bộ canh gác — các CÁCH SỬA VẬN HÀNH: an toàn, lặp lại vô hại, không đụng code / dữ liệu. Trả (ok, ghi chú)."""
import os
import shutil
import time

from common import APP, PM2_APPS, UNITS, deploy_running, http, sh

def fix_restart_dashboard(_):
    if deploy_running():
        return False, "đang có lượt deploy / build — không khởi động lại, chờ lượt sau"
    rc, out = sh("pm2 restart talpha-dashboard --update-env", timeout=60)
    for _i in range(12):
        time.sleep(5)
        if http("/login", timeout=8)[0] == 200:
            return True, "dashboard trả lời lại"
    return False, "đã khởi động lại nhưng chưa trả lời sau 60 giây: " + out[-150:]


def fix_restart_pm2(name):
    if name not in PM2_APPS:
        return False, "không phải tiến trình của ANTALO"
    rc, out = sh(["pm2", "restart", name, "--update-env"], timeout=60)
    return rc == 0, out[-150:]


def fix_restart_unit(svc):
    if svc not in ("postgresql", "nginx"):
        return False, "không nằm trong danh sách được khởi động lại"
    rc, out = sh(["systemctl", "restart", svc], timeout=90)
    time.sleep(3)
    return sh(["systemctl", "is-active", svc])[1].strip() == "active", out[-150:]


def fix_rerun(name):
    if name not in [u[0] for u in UNITS if u[2]]:
        return False, "việc này không được chạy lại tay"
    if name == "report":   # vòng báo cáo tự bỏ lượt khi lượt trước chưa quá 50 phút — xoá mốc như nút "Cập nhật ngay"
        try:
            os.remove(os.path.join(APP, "ops", "talpha_reports", "last_run_epoch"))
        except OSError:
            pass
    sh(["systemctl", "reset-failed", "talpha-%s.service" % name])
    rc, out = sh(["systemctl", "start", "--no-block", "talpha-%s.service" % name])
    return rc == 0, "đã cho chạy lại" if rc == 0 else out[-150:]


def fix_restart_timer(name):
    if name not in [u[0] for u in UNITS]:
        return False, "không phải lịch của ANTALO"
    rc, out = sh(["systemctl", "restart", "talpha-%s.timer" % name])
    return rc == 0, "đã bật lại lịch" if rc == 0 else out[-150:]


def fix_free_disk(_):
    before = shutil.disk_usage("/").free
    sh("journalctl --vacuum-size=150M", timeout=120)
    for fn in os.listdir("/var/log/talpha"):       # nhật ký quá 40 MB: giữ 5 MB cuối
        p = os.path.join("/var/log/talpha", fn)
        if os.path.isfile(p) and os.path.getsize(p) > 40e6:
            sh("tail -c 5000000 '%s' > '%s.tmp' && cat '%s.tmp' > '%s' && rm -f '%s.tmp'" % (p, p, p, p, p))
    freed = (shutil.disk_usage("/").free - before) / 1e6
    return freed > 50, "dọn nhật ký được %.0f MB" % freed


FIXES = {"restart_dashboard": fix_restart_dashboard, "restart_pm2": fix_restart_pm2, "restart_unit": fix_restart_unit,
         "rerun": fix_rerun, "restart_timer": fix_restart_timer, "free_disk": fix_free_disk}


def run_fix(spec):
    name, _, arg = spec.partition(":")
    try:
        return FIXES[name](arg)
    except Exception as e:  # noqa: BLE001
        return False, str(e)[:200]
