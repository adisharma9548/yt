param(
    [string]$Title = "Select Download Folder",
    [string]$InitialDirectory = ""
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# Ensure initial directory is valid
if (-not $InitialDirectory -or -not (Test-Path $InitialDirectory)) {
    $InitialDirectory = [System.IO.Path]::Combine($env:USERPROFILE, "Downloads")
}

try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop

    $fbd = New-Object System.Windows.Forms.FolderBrowserDialog
    $fbd.Description = $Title
    $fbd.SelectedPath = $InitialDirectory
    $fbd.ShowNewFolderButton = $true
    $fbd.AutoUpgradeEnabled = $true

    # Create a topmost anchor form to force dialog in front of browser
    $form = New-Object System.Windows.Forms.Form
    $form.TopMost = $true
    $form.Width = 1
    $form.Height = 1
    $form.StartPosition = "CenterScreen"
    $form.Opacity = 0.01
    $form.ShowInTaskbar = $false
    $form.Show()
    $form.BringToFront()
    $form.Activate()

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
    }
}
