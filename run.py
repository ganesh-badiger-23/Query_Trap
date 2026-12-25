"""One command to run the whole project (Sentinel SOC + Storefront + Honeypot).

    python run.py            start all three services
    python run.py --open     ...and open them in the browser
    python run.py --stop     stop them
    python run.py --unified  one combined service on :5100

First run sets itself up: if the dependencies are missing it creates ./.venv,
installs requirements.txt, then continues inside it. Nothing else to install.
"""
import importlib.util
import os
import subprocess
import sys
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REQUIRED = ("flask", "flask_socketio", "flask_limiter", "simple_websocket")


def _venv_python() -> Path:
    return ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def _missing() -> list[str]:
    return [m for m in REQUIRED if importlib.util.find_spec(m) is None]


def _ensure_environment() -> None:
    if not _missing():
        return
    py = _venv_python()
    if Path(sys.executable).resolve() == py.resolve():
        sys.exit("Dependencies are still missing inside .venv. Run: .venv/bin/python -m pip install -r requirements.txt")
    if not py.exists():
        print("First run: creating .venv ...", flush=True)
        venv.create(ROOT / ".venv", with_pip=True)
    print("Installing dependencies (one time) ...", flush=True)
    subprocess.check_call([str(py), "-m", "pip", "install", "-q", "-r", str(ROOT / "requirements.txt")])
    # Continue inside the project's virtual environment.
    sys.exit(subprocess.call([str(py), str(ROOT / "run.py"), *sys.argv[1:]]))


if __name__ == "__main__":
    _ensure_environment()
    sys.path.insert(0, str(ROOT))
    from scripts.start_demo import main

    sys.exit(main())
