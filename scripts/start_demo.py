"""Start all three Sentinel DB / Query Trap services with one command.

    python run.py              # start Sentinel :3000, Storefront :5200, Honeypot :5300
    python run.py --open       # ...and open the browser tabs
    python run.py --stop       # stop a previous run
    python run.py --unified    # single service on one port instead (default :5100)

Cross-platform (Windows, macOS, Linux). Only stdlib is needed to launch.
"""
from __future__ import annotations

import argparse
import json
import os
import signal
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

SERVICES = [
    {"name": "Sentinel SOC", "port": 3000, "role": "sentinel"},
    {"name": "Storefront", "port": 5200, "role": "storefront"},
    {"name": "Honeypot", "port": 5300, "role": "honeypot"},
]
UNIFIED = [{"name": "Unified", "port": 5100, "role": "unified"}]


# ── port helpers ──────────────────────────────────────────────────────────────
def port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def pids_on_port(port: int) -> list[int]:
    pids: set[int] = set()
    try:
        if os.name == "nt":
            out = subprocess.check_output(["netstat", "-ano", "-p", "tcp"], text=True, stderr=subprocess.DEVNULL)
            for line in out.splitlines():
                parts = line.split()
                if len(parts) >= 5 and parts[3] == "LISTENING" and parts[1].endswith(f":{port}"):
                    pids.add(int(parts[-1]))
        else:
            out = subprocess.check_output(["lsof", "-ti", f"tcp:{port}", "-sTCP:LISTEN"], text=True, stderr=subprocess.DEVNULL)
            pids.update(int(p) for p in out.split())
    except Exception:
        pass
    return sorted(pids)


def is_our_app(port: int) -> bool:
    """True only if the listener answers like this app's health endpoint."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1.5) as r:
            return json.load(r).get("status") == "ok"
    except Exception:
        return False


def kill_pid(pid: int) -> None:
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/PID", str(pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            os.kill(pid, signal.SIGTERM)
    except Exception:
        pass


def stop_previous(services: list[dict], quiet: bool = False) -> bool:
    """Stop earlier runs of this app. Refuses to touch listeners that are not this app."""
    clean = True
    for s in services:
        if not port_in_use(s["port"]):
            continue
        if not is_our_app(s["port"]):
            print(f"  ! Port {s['port']} is used by another program (not this app). Free it or pick another port.")
            clean = False
            continue
        for pid in pids_on_port(s["port"]):
            kill_pid(pid)
        if not quiet:
            print(f"  stopped previous {s['name']} on port {s['port']}")
    time.sleep(1.0)
    return clean and not any(port_in_use(s["port"]) for s in services)


def tail(path: Path, n: int = 1200) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")[-n:]
    except OSError:
        return ""


# ── main entry ────────────────────────────────────────────────────────────────
def start_services(open_browser: bool = False, unified: bool = False) -> int:
    services = UNIFIED if unified else SERVICES
    DATA_DIR.mkdir(exist_ok=True)

    print("Preparing ports...")
    if not stop_previous(services):
        return 1

    env = os.environ.copy()
    env.setdefault("PYTHONUNBUFFERED", "1")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0

    procs: list[tuple[dict, subprocess.Popen, Path]] = []
    for s in services:
        log = DATA_DIR / f"service-{s['port']}.log"
        err = DATA_DIR / f"service-{s['port']}.err"
        proc = subprocess.Popen(
            [sys.executable, "-u", str(ROOT / "app.py"), "--port", str(s["port"]), "--role", s["role"]],
            cwd=str(ROOT), env=env, stdin=subprocess.DEVNULL,
            stdout=open(log, "w", encoding="utf-8"), stderr=open(err, "w", encoding="utf-8"),
            creationflags=flags,
        )
        procs.append((s, proc, err))
        print(f"  started {s['name']:<13} role={s['role']:<10} port={s['port']}  pid={proc.pid}")

    def shutdown() -> None:
        for _, p, _ in procs:
            if p.poll() is None:
                p.terminate()
        deadline = time.time() + 5
        for _, p, _ in procs:
            try:
                p.wait(timeout=max(0.1, deadline - time.time()))
            except subprocess.TimeoutExpired:
                p.kill()

    print("\nWaiting for health checks...")
    deadline = time.time() + 40
    ready: set[int] = set()
    while time.time() < deadline and len(ready) < len(services):
        for s, p, err in procs:
            if p.poll() is not None:
                print(f"\nERROR: {s['name']} exited during startup (code {p.returncode}).\n{tail(err)}")
                shutdown()
                return 1
            if s["port"] not in ready and is_our_app(s["port"]):
                ready.add(s["port"])
        time.sleep(0.4)
    if len(ready) < len(services):
        missing = [s for s in services if s["port"] not in ready]
        print("\nERROR: services did not become healthy in time: " + ", ".join(s["name"] for s in missing))
        for s, _, err in procs:
            if s in missing:
                print(f"--- {s['name']} log ---\n{tail(err)}")
        shutdown()
        return 1

    user = env.get("SOC_USERNAME", "admin")
    pwd_note = "(from your SOC_PASSWORD env var)" if env.get("SOC_PASSWORD") else "sentinel_sec_2026   (local demo default)"
    line = "=" * 70
    print(f"\n{line}\n ALL {len(services)} SERVICE{'S' if len(services) > 1 else ''} RUNNING\n{line}")
    if unified:
        print(" Storefront        : http://127.0.0.1:5100/")
        print(" SOC sign-in       : http://127.0.0.1:5100/soc-login")
        print(" Decoy workspace   : redirected to automatically on attack")
        open_urls = ["http://127.0.0.1:5100/soc-login", "http://127.0.0.1:5100/"]
    else:
        print(" 1. Sentinel SOC   : http://127.0.0.1:3000/soc-login   (analyst sign-in)")
        print(" 2. Storefront     : http://127.0.0.1:5200/            (what the attacker sees)")
        print(" 3. Honeypot       : http://127.0.0.1:5300/            (decoy; attackers land here)")
        open_urls = ["http://127.0.0.1:3000/soc-login", "http://127.0.0.1:5200/"]
    print(f"\n Analyst login     : {user} / {pwd_note}")
    print(f" Try an attack     : open the storefront and search   ' OR '1'='1")
    print(f" Logs              : {DATA_DIR}{os.sep}service-<port>.log / .err")
    print(f"\n Press Ctrl+C to stop everything.\n{line}\n", flush=True)

    if open_browser:
        for url in open_urls:
            webbrowser.open(url)

    try:
        while True:
            for s, p, err in procs:
                if p.poll() is not None:
                    print(f"\nERROR: {s['name']} stopped unexpectedly (code {p.returncode}).\n{tail(err)}")
                    shutdown()
                    return 1
            time.sleep(1)
    except KeyboardInterrupt:
        print("\nShutting down...")
        shutdown()
        print("All services stopped.")
        return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Start every Sentinel DB / Query Trap service with one command.")
    ap.add_argument("--open", action="store_true", help="open the analyst sign-in and storefront in your browser")
    ap.add_argument("--stop", action="store_true", help="stop a previous run and exit")
    ap.add_argument("--unified", action="store_true", help="run one combined service on :5100 instead of three")
    a = ap.parse_args(argv)
    if a.stop:
        ok = stop_previous(SERVICES + UNIFIED)
        print("Stopped." if ok else "Some ports are used by other programs (left untouched).")
        return 0 if ok else 1
    return start_services(open_browser=a.open, unified=a.unified)


if __name__ == "__main__":
    sys.exit(main())
