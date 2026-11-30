[CmdletBinding(SupportsShouldProcess)]
param([switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$manifest = Join-Path $repo 'src-tauri\Cargo.toml'
$target = Join-Path $repo 'src-tauri\target'
$sourceSkill = Join-Path $repo 'skills\foldnote\SKILL.md'
$binDir = Join-Path $env:LOCALAPPDATA 'FoldNote\bin'
$installedCli = Join-Path $binDir 'foldnote-cli.exe'
$skillDirs = @(
    Join-Path $env:USERPROFILE '.agents\skills\foldnote'
    Join-Path $env:USERPROFILE '.codex\skills\foldnote'
)

if (!(Test-Path -LiteralPath $sourceSkill -PathType Leaf)) {
    throw "Missing skill file: $sourceSkill"
}

$binary = Join-Path $target 'release\foldnote-cli.exe'
if ($SkipBuild) {
    if (!(Test-Path -LiteralPath $binary -PathType Leaf)) {
        $binary = Join-Path $target 'debug\foldnote-cli.exe'
    }
} elseif ($PSCmdlet.ShouldProcess($manifest, 'Build release foldnote-cli')) {
    & cargo build --release --bin foldnote-cli --manifest-path $manifest --target-dir $target
    if ($LASTEXITCODE -ne 0) { throw "Cargo build failed ($LASTEXITCODE)" }
}
if (($SkipBuild -or !$WhatIfPreference) -and !(Test-Path -LiteralPath $binary -PathType Leaf)) {
    throw "No foldnote-cli binary found at $binary. Run the installer without -SkipBuild."
}

if ($PSCmdlet.ShouldProcess($installedCli, 'Install CLI')) {
    [IO.Directory]::CreateDirectory($binDir) | Out-Null
    Copy-Item -LiteralPath $binary -Destination $installedCli -Force
}
foreach ($dir in $skillDirs) {
    if ($PSCmdlet.ShouldProcess($dir, 'Install FoldNote agent skill')) {
        [IO.Directory]::CreateDirectory($dir) | Out-Null
        Copy-Item -LiteralPath $sourceSkill -Destination (Join-Path $dir 'SKILL.md') -Force
    }
}

function Test-PathEntry([string]$Value, [string]$Entry) {
    foreach ($part in $Value.Split(';')) {
        $expanded = [Environment]::ExpandEnvironmentVariables($part.Trim().Trim('"')).TrimEnd('\')
        if ($expanded -ieq $Entry.TrimEnd('\')) { return $true }
    }
    return $false
}

# Read unexpanded PATH entries so existing %VARIABLE% references stay intact.
$environmentKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $false)
try {
    $userPath = if ($environmentKey) {
        $environmentKey.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    }
} finally {
    if ($environmentKey) { $environmentKey.Dispose() }
}
if (!(Test-PathEntry ([string]$userPath) $binDir)) {
    if ($PSCmdlet.ShouldProcess('User PATH', "Add $binDir")) {
        $nextPath = if ($userPath) { $userPath.TrimEnd(';') + ';' + $binDir } else { $binDir }
        $environmentKey = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
        try {
            $environmentKey.SetValue('Path', $nextPath, [Microsoft.Win32.RegistryValueKind]::ExpandString)
        } finally {
            $environmentKey.Dispose()
        }
    }
}
if ($WhatIfPreference) { return }
if (!(Test-PathEntry $env:Path $binDir)) { $env:Path += ';' + $binDir }

$version = & $installedCli --version
if ($LASTEXITCODE -ne 0) { throw "Installed CLI verification failed ($LASTEXITCODE)" }
Write-Output "$version  $installedCli"
foreach ($dir in $skillDirs) {
    $file = Join-Path $dir 'SKILL.md'
    if ((Get-FileHash -LiteralPath $file).Hash -ne (Get-FileHash -LiteralPath $sourceSkill).Hash) {
        throw "Skill verification failed: $file"
    }
    Write-Output "Skill verified  $file"
}
$verifiedPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if (!(Test-PathEntry ([string]$verifiedPath) $binDir)) { throw 'User PATH verification failed.' }
Write-Output "User PATH verified  $binDir"
