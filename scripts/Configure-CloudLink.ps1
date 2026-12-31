$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$uri = [uri](Read-Host 'Dia chi API Vercel (https://.../api/live)')
if ($uri.Scheme -ne 'https' -or $uri.UserInfo -or $uri.AbsolutePath -ne '/api/live' -or $uri.Query -or $uri.Fragment) {
    throw 'Can dia chi HTTPS ket thuc bang /api/live.'
}
$secret = Read-Host 'CLOUD_INGEST_TOKEN (giong tren Vercel)' -AsSecureString
$token = [System.Management.Automation.PSCredential]::new('token', $secret).GetNetworkCredential().Password
if ($token.Length -lt 32) { throw 'Token can it nhat 32 ky tu.' }
$directory = Join-Path $root '.local'
[System.IO.Directory]::CreateDirectory($directory) | Out-Null
$file = Join-Path $directory 'cloud-link.json'
$link = if (Test-Path -LiteralPath $file) { Get-Content -Raw -LiteralPath $file | ConvertFrom-Json -ErrorAction Stop } else { [pscustomobject]@{} }
$link | Add-Member -Force -NotePropertyName url -NotePropertyValue $uri.AbsoluteUri
$link | Add-Member -Force -NotePropertyName token -NotePropertyValue $token
$json = $link | ConvertTo-Json -Depth 10
[System.IO.File]::WriteAllText((Join-Path $directory 'cloud-link.json'), $json, [System.Text.UTF8Encoding]::new($false))
Write-Host 'Da luu cau hinh cloud trong .local. Khong chia se tep nay.'
