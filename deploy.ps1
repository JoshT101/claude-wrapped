# Deploy Claude wrapped to a Cloudflare Pages PREVIEW (never production).
# Runs every test first and stops on the first failure.
# Usage: powershell -File deploy.ps1   (needs `npx wrangler login` once)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

Write-Host 'Unit tests...'
npm test
if ($LASTEXITCODE -ne 0) { throw 'Unit tests failed. Not deploying.' }

Write-Host 'Browser smoke checks...'
python tests/smoke.py
if ($LASTEXITCODE -ne 0) { throw 'Smoke checks failed. Not deploying.' }

Write-Host 'Deploying site/ to the preview branch...'
npx wrangler pages deploy site --project-name claude-wrapped --branch preview
if ($LASTEXITCODE -ne 0) { throw 'Deploy failed.' }

Write-Host 'Done. Check the CSP header on the preview URL, then run:'
Write-Host '  $env:RECAP_BASE = "<preview url>"; python tests/smoke.py'
