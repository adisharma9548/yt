param(
    [string]$Title = "Select Download Folder",
    [string]$InitialDirectory = ""
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

if (-not $InitialDirectory -or -not (Test-Path $InitialDirectory)) {
    $InitialDirectory = [System.IO.Path]::Combine($env:USERPROFILE, "Downloads")
}

try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
    Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class WinFocusHelper {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr ProcessId);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    public static void ForceFront(IntPtr hWnd) {
        IntPtr fg = GetForegroundWindow();
        uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, IntPtr.Zero) : 0;
        uint curTid = GetCurrentThreadId();
        bool attached = (fgTid != 0 && fgTid != curTid) && AttachThreadInput(curTid, fgTid, true);
        BringWindowToTop(hWnd);
        SetForegroundWindow(hWnd);
        if (attached) AttachThreadInput(curTid, fgTid, false);
    }
}
"@ -ErrorAction SilentlyContinue

    $fbd = New-Object System.Windows.Forms.FolderBrowserDialog
    $fbd.Description = $Title
    $fbd.SelectedPath = $InitialDirectory
    $fbd.ShowNewFolderButton = $true
    $fbd.AutoUpgradeEnabled = $true

    $form = New-Object System.Windows.Forms.Form
    $form.Text = $Title
    $form.TopMost = $true
    $form.Width = 1
    $form.Height = 1
    $form.StartPosition = "CenterScreen"
    $form.Opacity = 0.01
    $form.ShowInTaskbar = $true
    $form.Show()
    [WinFocusHelper]::ForceFront($form.Handle)

    $result = $fbd.ShowDialog($form)
    $form.Close()
    $form.Dispose()

    if ($result -eq [System.Windows.Forms.DialogResult]::OK -and $fbd.SelectedPath) {
        [Console]::WriteLine($fbd.SelectedPath)
    }
} catch {
    try {
        $app = New-Object -ComObject Shell.Application
        $folder = $app.BrowseForFolder(0, $Title, 0, $InitialDirectory)
        if ($folder -ne $null) {
            [Console]::WriteLine($folder.Self.Path)
        }
    } catch {
        Write-Error $_.Exception.Message
        exit 1
    }
}
