"""Install a prepared frontend archive, reusing immutable dependencies/assets.

Run as root on the frontend server: python3 install-release.py ARCHIVE GIT_SHA.
The archive includes the production .next build, sources and public assets,
but omits node_modules, public/packages, development caches and environment files.
"""
import json
import os
from pathlib import Path
import pwd
import re
import subprocess
import sys
import tarfile
import time
import urllib.request


def main():
    archive, revision = sys.argv[1:]
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise SystemExit("Expected a complete Git commit SHA")
    root = Path("/opt/ocean-frontend")
    current = root / "current"
    previous = current.resolve(strict=True)
    release = root / "releases" / (time.strftime("%Y%m%d") + "-" + revision[:8])
    release.mkdir()
    with tarfile.open(archive) as package:
        package.extractall(release, filter="data")
    if not (release / ".next/BUILD_ID").is_file():
        raise SystemExit("Production build is missing")
    for name in ("node_modules", "public/packages"):
        target = release / name
        if target.exists() or target.is_symlink():
            raise SystemExit("Archive must omit " + name)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.symlink_to((previous / name).resolve(strict=True), target_is_directory=True)
    cache = release / ".next/cache"
    cache.mkdir(parents=True, exist_ok=True)
    account = pwd.getpwnam("ocean-frontend")
    os.chown(cache, account.pw_uid, account.pw_gid)
    cache.chmod(0o750)
    (release / "REVISION").write_text(revision + "\n")
    (release / "RELEASE.json").write_text(json.dumps({
        "revision": revision, "previous": str(previous),
        "dependencies": str((release / "node_modules").resolve()),
        "office_assets": str((release / "public/packages").resolve())
    }, indent=2) + "\n")

    def switch(target):
        temporary = root / "current.next"
        temporary.symlink_to(target, target_is_directory=True)
        os.replace(temporary, current)
        subprocess.run(["systemctl", "restart", "ocean-frontend"], check=True)

    try:
        switch(release)
        for _ in range(30):
            try:
                with urllib.request.urlopen("http://127.0.0.1:3000/documents", timeout=2) as response:
                    assert response.status == 200
                with urllib.request.urlopen("http://127.0.0.1:3000/ocean-api/auth/register", timeout=3) as response:
                    assert response.status == 200
                print("Frontend deployed", revision, "previous", previous)
                return
            except (OSError, AssertionError):
                time.sleep(1)
        raise RuntimeError("Frontend readiness failed")
    except Exception:
        switch(previous)
        print("Rolled back to", previous)
        raise


if __name__ == "__main__":
    main()
