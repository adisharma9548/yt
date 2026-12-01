import sys
import os
import subprocess
from pathlib import Path


def _bring_window_to_foreground_win32(hwnd: int) -> None:
    """Uses Win32 AttachThreadInput so a dialog launched from a background server pops to front."""
    if os.name != "nt" or not hwnd:
        return
    try:
        import ctypes
        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32

        fg_hwnd = user32.GetForegroundWindow()
        fg_tid = user32.GetWindowThreadProcessId(fg_hwnd, None) if fg_hwnd else 0
        cur_tid = kernel32.GetCurrentThreadId()

        attached = False
        if fg_tid and fg_tid != cur_tid:
            attached = bool(user32.AttachThreadInput(cur_tid, fg_tid, True))

        HWND_TOPMOST = -1
        SWP_NOMOVE = 0x0002
        SWP_NOSIZE = 0x0001
        SWP_SHOWWINDOW = 0x0040
        user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
        user32.BringWindowToTop(hwnd)
        user32.SetForegroundWindow(hwnd)

        if attached:
            user32.AttachThreadInput(cur_tid, fg_tid, False)
    except Exception:
        pass


def pick_folder_tkinter(title: str, initialdir: str) -> tuple[bool, str]:
    """Primary fast native OS folder dialog via Tkinter with Win32 foreground focus."""
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.title(title)
        root.geometry("1x1+320+240")
        root.attributes("-alpha", 0.0)
        root.attributes("-topmost", True)
        root.update_idletasks()
        root.update()

        if os.name == "nt":
            try:
                import ctypes
                hwnd = ctypes.windll.user32.GetParent(root.winfo_id()) or root.winfo_id()
                _bring_window_to_foreground_win32(hwnd)
            except Exception:
                pass
        else:
            root.lift()
            root.focus_force()

        init_dir = initialdir if initialdir and Path(initialdir).exists() else str(Path.home() / "Downloads")
        folder = filedialog.askdirectory(parent=root, title=title, initialdir=init_dir, mustexist=False)
        root.destroy()
        return True, (folder or "")
    except Exception as e:
        sys.stderr.write(f"Tkinter picker error: {e}\n")
        return False, ""


def pick_folder_powershell(title: str, initialdir: str) -> tuple[bool, str]:
    """Fallback Windows folder browser dialog via open_folder_dialog.ps1."""
    if os.name != "nt":
        return False, ""

    ps1_path = Path(__file__).resolve().parent / "open_folder_dialog.ps1"
    if not ps1_path.exists():
        return False, ""

    init_dir = initialdir if initialdir and Path(initialdir).exists() else str(Path.home() / "Downloads")
    init_dir = str(Path(init_dir).resolve()).rstrip("\\")

    try:
        cmd = [
            "powershell",
            "-NoProfile",
            "-Sta",
            "-ExecutionPolicy", "Bypass",
            "-File", str(ps1_path),
            "-Title", title,
            "-InitialDirectory", init_dir,
        ]
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=90
        )
        if proc.returncode != 0:
            sys.stderr.write(f"PowerShell picker returned code {proc.returncode}: {proc.stderr}\n")
            return False, ""

        out = proc.stdout.strip()
        if out and Path(out).exists():
            return True, out
        return True, ""
    except Exception as e:
        sys.stderr.write(f"PowerShell picker error: {e}\n")
        return False, ""


if __name__ == "__main__":
    dialog_title = sys.argv[1] if len(sys.argv) > 1 else "Select Download Folder"
    init_path = sys.argv[2] if len(sys.argv) > 2 else str(Path.home() / "Downloads")

    # 1. Fast native OS dialog via Tkinter + Win32 foreground attachment
    ok, result = pick_folder_tkinter(dialog_title, init_path)

    # 2. Fallback to PowerShell WinForms / Shell dialog only if Tkinter failed to launch
    if not ok:
        ok, result = pick_folder_powershell(dialog_title, init_path)

    if not ok:
        sys.exit(1)

    if result:
        print(str(Path(result).resolve()))
