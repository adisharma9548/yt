import os
import shutil
import platform
from pathlib import Path
from typing import Dict, Any, Optional
from ..utils.logger import logger
from ..utils.subprocess_runner import run_command_safe


def validate_download_directory(dir_path: str) -> Dict[str, Any]:
    """
    Validates that a path is a valid, writable directory.
    Checks free space and returns directory info.
    """
    if not dir_path or not isinstance(dir_path, str):
        return {
            "valid": False,
            "error": "Directory path cannot be empty",
            "path": None,
            "free_space_mb": 0
        }

    try:
        resolved = Path(dir_path).resolve()

        # If it doesn't exist, try to check if parent is writable and can create
        if not resolved.exists():
            resolved.mkdir(parents=True, exist_ok=True)

        if not resolved.is_dir():
            return {
                "valid": False,
                "error": f"Path is not a directory: {resolved}",
                "path": str(resolved),
                "free_space_mb": 0
            }

        # Check write permissions by touching a temp file
        test_file = resolved / ".write_test_tmp"
        try:
            test_file.write_text("test")
            test_file.unlink()
        except Exception as e:
            return {
                "valid": False,
                "error": f"Directory is not writable: {str(e)}",
                "path": str(resolved),
                "free_space_mb": 0
            }

        # Get free disk space
        total, used, free = shutil.disk_usage(resolved)
        free_mb = int(free / (1024 * 1024))

        return {
            "valid": True,
            "error": None,
            "path": str(resolved),
            "free_space_mb": free_mb,
            "total_space_mb": int(total / (1024 * 1024))
        }

    except Exception as e:
        return {
            "valid": False,
            "error": f"Invalid directory path: {str(e)}",
            "path": dir_path,
            "free_space_mb": 0
        }


import os
import shutil
import platform
import string
import subprocess
from pathlib import Path
from typing import Dict, Any, Optional, List
from ..utils.logger import logger
from ..utils.subprocess_runner import run_command_safe


def validate_download_directory(dir_path: str) -> Dict[str, Any]:
    """
    Validates that a path is a valid, writable directory.
    Checks free space and returns directory info.
    """
    if not dir_path or not isinstance(dir_path, str):
        return {
            "valid": False,
            "error": "Directory path cannot be empty",
            "path": None,
            "free_space_mb": 0
        }

    try:
        resolved = Path(dir_path).resolve()

        # If it doesn't exist, try to check if parent is writable and can create
        if not resolved.exists():
            resolved.mkdir(parents=True, exist_ok=True)

        if not resolved.is_dir():
            return {
                "valid": False,
                "error": f"Path is not a directory: {resolved}",
                "path": str(resolved),
                "free_space_mb": 0
            }

        # Check write permissions by touching a temp file
        test_file = resolved / ".write_test_tmp"
        try:
            test_file.write_text("test")
            test_file.unlink()
        except Exception as e:
            return {
                "valid": False,
                "error": f"Directory is not writable: {str(e)}",
                "path": str(resolved),
                "free_space_mb": 0
            }

        # Get free disk space
        total, used, free = shutil.disk_usage(resolved)
        free_mb = int(free / (1024 * 1024))

        return {
            "valid": True,
            "error": None,
            "path": str(resolved),
            "free_space_mb": free_mb,
            "total_space_mb": int(total / (1024 * 1024))
        }

    except Exception as e:
        return {
            "valid": False,
            "error": f"Invalid directory path: {str(e)}",
            "path": dir_path,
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
                "path": str(p.resolve()).replace("/", "\\")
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
                            "path": str(Path(entry.path).resolve()).replace("/", "\\"),
                            "modified": int(stat.st_mtime),
                        })
                except (PermissionError, OSError):
                    continue
        folders.sort(key=lambda x: x["name"].lower())
    except PermissionError:
        return {
            "success": False,
            "error": "Permission denied accessing this directory.",
            "current_path": str(resolved).replace("/", "\\"),
            "parent_path": str(resolved.parent).replace("/", "\\") if resolved.parent != resolved else None,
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
        breadcrumbs.append({"name": str(parts[0]).rstrip("\\"), "path": str(accum).replace("/", "\\")})
        for part in parts[1:]:
            accum = accum / part
            breadcrumbs.append({"name": part, "path": str(accum).replace("/", "\\")})

    parent_path = str(resolved.parent).replace("/", "\\") if resolved.parent != resolved else None

    return {
        "success": True,
        "current_path": str(resolved).replace("/", "\\"),
        "parent_path": parent_path,
        "folders": folders,
        "breadcrumbs": breadcrumbs,
        "free_space_mb": free_mb,
        "total_space_mb": total_mb,
    }


def create_directory(parent_path: str, new_name: str) -> Dict[str, Any]:
    """
    Creates a new subfolder in the specified parent directory.
    """
    from ..utils.filename_sanitizer import sanitize_filename
    clean_name = sanitize_filename(new_name.strip())
    if not clean_name:
        return {"success": False, "error": "Folder name is invalid."}

    try:
        parent = Path(parent_path).resolve()
        if not parent.exists() or not parent.is_dir():
            return {"success": False, "error": "Parent directory does not exist."}

        target = parent / clean_name
        target.mkdir(parents=True, exist_ok=True)
        return {
            "success": True,
            "path": str(target.resolve()).replace("/", "\\"),
            "name": clean_name
        }
    except Exception as e:
        return {"success": False, "error": f"Failed to create directory: {str(e)}"}


def open_folder_in_explorer(folder_path: str) -> bool:
    """
    Robustly opens the target folder in Windows Explorer and brings it to foreground.
    Handles path normalization, missing directories, and explorer focus.
    """
    if not folder_path or not isinstance(folder_path, str) or not folder_path.strip():
        folder_path = str(Path.home() / "Downloads")

    try:
        path = Path(folder_path.strip()).resolve()
        if not path.exists():
            path.mkdir(parents=True, exist_ok=True)

        norm_path = str(path).replace("/", "\\")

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
                os.startfile(norm_path)
                return True
        else:
            run_command_safe(["explorer.exe", norm_path])
            return True
    except Exception as e:
        logger.error(f"Failed to open explorer for {folder_path}: {e}")
        return False

