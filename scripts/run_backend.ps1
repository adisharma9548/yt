# PowerShell script to launch FastAPI backend server
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
Set-Location $ProjectRoot

$VenvPython = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
$PythonExe = if (Test-Path $VenvPython) { $VenvPython } else { "python" }

Write-Host "=============================================" -ForegroundColor Green
Write-Host " STARTING YOUTUBE DOWNLOADER BACKEND         " -ForegroundColor Black -BackgroundColor Green
Write-Host "=============================================" -ForegroundColor Green
Write-Host "Project root: $ProjectRoot"
Write-Host "Python executable: $PythonExe"
Write-Host "Checking FFmpeg..."

& $PythonExe scripts/setup_ffmpeg.py

Write-Host "`nLaunching FastAPI backend on http://127.0.0.1:8000..." -ForegroundColor Cyan
& $PythonExe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
