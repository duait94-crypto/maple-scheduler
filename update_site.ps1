# MapleScheduler GitHub Pages 자동 업데이트 스크립트
$ErrorActionPreference = "Stop"

$repoDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$sourceFile = Join-Path ([Environment]::GetFolderPath("Desktop")) "MapleScheduler.html"
$targetFile = Join-Path $repoDir "index.html"

if (-not (Test-Path $sourceFile)) {
    Write-Host "[오류] 바탕화면에서 MapleScheduler.html 파일을 찾을 수 없습니다:" -ForegroundColor Red
    Write-Host "  $sourceFile" -ForegroundColor Yellow
    exit 1
}

Write-Host "[1/3] 바탕화면 MapleScheduler.html -> index.html 복사 중..." -ForegroundColor Cyan
Copy-Item -Path $sourceFile -Destination $targetFile -Force

Set-Location $repoDir

$status = git status --porcelain index.html
if (-not $status) {
    Write-Host "[완료] 변경된 내용이 없어 업로드할 필요가 없습니다." -ForegroundColor Green
    exit 0
}

$timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Write-Host "[2/3] Git 커밋 생성 중... ($timestamp)" -ForegroundColor Cyan
git add index.html
git commit -m "Update MapleScheduler ($timestamp)"

Write-Host "[3/3] GitHub에 푸시 중..." -ForegroundColor Cyan
git push origin main

Write-Host ""
Write-Host "[성공] GitHub 업로드가 완료되었습니다! 30초~1분 뒤 웹사이트에 자동 반영됩니다." -ForegroundColor Green
Write-Host "  사이트 주소: https://duait94-crypto.github.io/maple-scheduler/" -ForegroundColor Cyan
