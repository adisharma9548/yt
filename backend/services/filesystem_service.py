import os
import re
import shutil
import platform
import subprocess
from pathlib import Path
from typing import Dict, Any
from ..utils.logger import logger
from ..utils.subprocess_runner import run_command_safe


_IS_WINDOWS = os.name == "nt"
_WIN_DRIVE_RE = re.compile(r"^[A-Za-z]:[\\/]")


def _native(path: Any) -> str:
    """Returns a path string using the separator of the running OS.

    Windows paths use backslashes; POSIX paths are returned unchanged so the
    in-app folder explorer also works on Linux and macOS.
    """
    text = str(path)
    return text.replace("/", "\\") if _IS_WINDOWS else text


def validate_download_directory(dir_path: str, create_if_missing: bool = False) -> Dict[str, Any]:
    """
    Validates that a path is a valid, writable directory.
    When create_if_missing is False, validates against the nearest existing ancestor
    without creating partial directories on disk.
    """
    if not dir_path or not isinstance(dir_path, str) or not dir_path.strip():
        return {
            "valid": False,
            "error": "Directory path cannot be empty",
            "path": None,
            "exists": False,
            "free_space_mb": 0
        }

    # A Windows drive path (e.g. Z:\\folder) can never be valid on Linux/macOS.
    if not _IS_WINDOWS and _WIN_DRIVE_RE.match(dir_path.strip()):
        return {
            "valid": False,
            "error": f"Windows drive path is not valid on this system: {dir_path}",
            "path": dir_path,
            "exists": False,
            "free_space_mb": 0
        }

    try:
        resolved = Path(dir_path.strip()).resolve()
        already_exists = resolved.exists()

        if already_exists:
            if not resolved.is_dir():
                return {
                    "valid": False,
                    "error": f"Path is not a directory: {resolved}",
                    "path": _native(resolved),
                    "exists": True,
                    "free_space_mb": 0
                }
            probe_dir = resolved
        elif create_if_missing:
            resolved.mkdir(parents=True, exist_ok=True)
            already_exists = True
            probe_dir = resolved
        else:
            # Walk up to nearest existing parent so typing in UI never creates folders
            probe_dir = resolved.parent
            while not probe_dir.exists() and probe_dir != probe_dir.parent:
                probe_dir = probe_dir.parent
            if not probe_dir.exists() or not probe_dir.is_dir():
                return {
                    "valid": False,
                    "error": f"Drive or parent directory does not exist: {resolved}",
                    "path": _native(resolved),
                    "exists": False,
                    "free_space_mb": 0
                }

        # Check write permissions by touching a temp file in the target/ancestor directory
        test_file = probe_dir / ".write_test_tmp"
        try:
            test_file.write_text("test")
            test_file.unlink()
        except Exception as e:
            return {
                "valid": False,
                "error": f"Directory is not writable: {str(e)}",
                "path": _native(resolved),
                "exists": already_exists,
                "free_space_mb": 0
            }

        # Get free disk space
        total, used, free = shutil.disk_usage(probe_dir)
        free_mb = int(free / (1024 * 1024))

        return {
            "valid": True,
            "error": None,
            "path": _native(resolved),
            "exists": already_exists,
            "free_space_mb": free_mb,
            "total_space_mb": int(total / (1024 * 1024))
        }

    except Exception as e:
        return {
            "valid": False,
            "error": f"Invalid directory path: {str(e)}",
            "path": dir_path,
            "exists": False,
            "free_space_mb": 0
        }


def open_folder_in_explorer(folder_path: str) -> bool:
    """
    Robustly opens the target folder in the system file manager.
    Supports Windows Explorer, macOS Finder, and Linux xdg-open.
    """
    if not folder_path or not isinstance(folder_path, str) or not folder_path.strip():
        folder_path = str(Path.home() / "Downloads")

    try:
        path = Path(folder_path.strip()).resolve()
        if not path.exists():
            path.mkdir(parents=True, exist_ok=True)

        norm_path = _native(path)

        if platform.system() == "Windows":
            # Launch explorer.exe directly via subprocess to guarantee foreground window
            try:
                if path.is_file():
                    subprocess.Popen(["explorer.exe", f"/select,{norm_path}"])
                else:
                    subprocess.Popen(["explorer.exe", norm_path])
                return True
            except Exception as e:
                logger.warning(f"subprocess explorer.exe error: {e}, attempting os.startfile")
                if hasattr(os, "startfile"):
                    os.startfile(norm_path)
                    return True
                return False
        elif platform.system() == "Darwin":
            run_command_safe(["open", str(path)])
            return True
        else:
            xdg = shutil.which("xdg-open")
            if xdg:
                run_command_safe([xdg, str(path)])
                return True
            return False
    except Exception as e:
        logger.error(f"Failed to open explorer for {folder_path}: {e}")
        return False

