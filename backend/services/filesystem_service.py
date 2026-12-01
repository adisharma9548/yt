import os
import re
import shutil
import platform
import string
import subprocess
from pathlib import Path
from typing import Dict, Any, Optional, List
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


def get_system_drives() -> List[Dict[str, Any]]:
    """
    Discovers available system drive letters with disk usage metrics.
    """
    drives = []
    if platform.system() == "Windows":
        for letter in string.ascii_uppercase:
            drive_str = f"{letter}:\\"
            if os.path.exists(drive_str):
                try:
                    total, used, free = shutil.disk_usage(drive_str)
                    drives.append({
                        "path": drive_str,
                        "name": f"Local Disk ({letter}:)",
                        "free_mb": int(free / (1024 * 1024)),
                        "total_mb": int(total / (1024 * 1024)),
                    })
                except Exception:
                    drives.append({
                        "path": drive_str,
                        "name": f"Drive ({letter}:)",
                        "free_mb": 0,
                        "total_mb": 0,
                    })
    else:
        try:
            total, used, free = shutil.disk_usage("/")
            drives.append({
                "path": "/",
                "name": "Root (/)",
                "free_mb": int(free / (1024 * 1024)),
                "total_mb": int(total / (1024 * 1024)),
            })
        except Exception:
            pass
    return drives


def get_quick_access_paths() -> List[Dict[str, str]]:
    """
    Returns common user directories (Downloads, Videos, Desktop, Documents, Music, Home).
    """
    home = Path.home()
    common = [
        ("Downloads", home / "Downloads"),
        ("Videos", home / "Videos"),
        ("Desktop", home / "Desktop"),
        ("Documents", home / "Documents"),
        ("Music", home / "Music"),
    ]
    quick = []
    for name, p in common:
        if p.exists():
            quick.append({
                "name": name,
                "path": _native(p.resolve())
            })
    return quick


def list_directory_contents(dir_path: Optional[str] = None) -> Dict[str, Any]:
    """
    Lists subdirectories of a given path for the in-app File Explorer.
    """
    if not dir_path or not dir_path.strip():
        dir_path = str(Path.home() / "Downloads")

    try:
        resolved = Path(dir_path).resolve()
    except Exception:
        resolved = Path.home() / "Downloads"

    if not resolved.exists() or not resolved.is_dir():
        resolved = Path.home() / "Downloads"
        if not resolved.exists():
            resolved = Path.home()

    folders = []
    try:
        with os.scandir(resolved) as it:
            for entry in it:
                try:
                    if entry.is_dir(follow_symlinks=False) and not entry.name.startswith("."):
                        stat = entry.stat()
                        folders.append({
                            "name": entry.name,
                            "path": _native(Path(entry.path).resolve()),
                            "modified": int(stat.st_mtime),
                        })
                except (PermissionError, OSError):
                    continue
        folders.sort(key=lambda x: x["name"].lower())
    except PermissionError:
        return {
            "success": False,
            "error": "Permission denied accessing this directory.",
            "current_path": _native(resolved),
            "parent_path": _native(resolved.parent) if resolved.parent != resolved else None,
            "folders": [],
            "breadcrumbs": [],
            "free_space_mb": 0,
            "total_space_mb": 0,
        }

    # Free space
    free_mb = 0
    total_mb = 0
    try:
        total, used, free = shutil.disk_usage(resolved)
        free_mb = int(free / (1024 * 1024))
        total_mb = int(total / (1024 * 1024))
    except Exception:
        pass

    # Build breadcrumbs
    parts = resolved.parts
    breadcrumbs = []
    if parts:
        accum = Path(parts[0])
        breadcrumbs.append({"name": str(parts[0]).rstrip("\\/") or str(parts[0]), "path": _native(accum)})
        for part in parts[1:]:
            accum = accum / part
            breadcrumbs.append({"name": part, "path": _native(accum)})

    parent_path = _native(resolved.parent) if resolved.parent != resolved else None

    return {
        "success": True,
        "current_path": _native(resolved),
        "parent_path": parent_path,
        "folders": folders,
        "breadcrumbs": breadcrumbs,
        "free_space_mb": free_mb,
        "total_space_mb": total_mb,
    }


def create_directory(parent_path: str, new_name: str) -> Dict[str, Any]:
    """
    Creates a new subfolder in the specified parent directory.
    Includes traversal check to guarantee directory stays within parent.
    """
    from ..utils.filename_sanitizer import sanitize_filename
    clean_name = sanitize_filename(new_name.strip())
    if not clean_name:
        return {"success": False, "error": "Folder name is invalid."}

    try:
        parent = Path(parent_path).resolve()
        if not parent.exists() or not parent.is_dir():
            return {"success": False, "error": "Parent directory does not exist."}

        target = (parent / clean_name).resolve()
        try:
            target.relative_to(parent)
        except ValueError:
            return {"success": False, "error": "Directory traversal detected."}

        target.mkdir(parents=True, exist_ok=True)
        return {
            "success": True,
            "path": _native(target),
            "name": clean_name
        }
    except Exception as e:
        return {"success": False, "error": f"Failed to create directory: {str(e)}"}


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

