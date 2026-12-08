<#
.SYNOPSIS
Start Brave with the Chromium build of AniSub loaded, muted, with remote debugging on port 9222, and attach the
playwright-cli session "brave" to it. A Brave already running on that profile is closed first, so this also
loads a fresh build.

.EXAMPLE
pwsh scripts/brave/launch.ps1 -Build -Url https://aniwave.by/
#>
param(
	[string]$Url = 'about:blank',
	# build the extension first
	[switch]$Build,
	# Brave profile folder (default: ANISUB_BRAVE_PROFILE); save the Jimaku API key once on the AniSub options page of this profile
	[string]$ProfileDir,
	# window position "x,y" (default: WINDOW_POSITION), for example a second monitor left of the main one: -1780,60
	[string]$Position,
	[string]$Brave = 'C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe'
)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path "$PSScriptRoot\..\.."

# a setting from the environment, or else from .env
function Get-Setting([string]$Name) {
	$value = [Environment]::GetEnvironmentVariable($Name)
	if ($value) { return $value }
	$line = Get-Content "$root\.env" -ErrorAction SilentlyContinue | Where-Object { $_ -match "^$Name=" } | Select-Object -First 1
	if ($line) { return ($line -replace "^$Name=", '').Trim() }
}
if (-not $ProfileDir) { $ProfileDir = (Get-Setting 'ANISUB_BRAVE_PROFILE') ?? "$env:LOCALAPPDATA\AniSub\brave-profile" }
if (-not $Position) { $Position = (Get-Setting 'WINDOW_POSITION') ?? '60,60' }

# a position on a monitor that is switched off would open the window out of sight
Add-Type -AssemblyName System.Windows.Forms
$x, $y = $Position.Split(',') | ForEach-Object { [int]$_ }
$onScreen = [System.Windows.Forms.Screen]::AllScreens | Where-Object { $_.Bounds.Contains($x, $y) }
if (-not $onScreen) { $Position = '60,60' }

if ($Build) {
	Push-Location $root
	pnpm build:extension
	Pop-Location
}

# closing the browser process (the one without --type=) closes all of its windows and helpers
$running = Get-CimInstance Win32_Process -Filter "Name='brave.exe'" |
	Where-Object { $_.CommandLine -like "*$ProfileDir*" -and $_.CommandLine -notmatch '--type=' }
foreach ($process in $running) { Stop-Process -Id $process.ProcessId -Force }
if ($running) { Start-Sleep -Seconds 3 }

<#
Start a program through the Windows shell. Programs that keep running (Brave, playwright-cli's daemon) would
otherwise inherit this script's output pipe, and a caller reading the output (`launch.ps1 | Select-Object -Last 2`)
would wait until they exit.
#>
function Start-Detached([string]$File, [string[]]$Arguments, [switch]$Wait, [switch]$Hidden) {
	$info = [System.Diagnostics.ProcessStartInfo]::new($File)
	$info.UseShellExecute = $true
	if ($Hidden) { $info.WindowStyle = 'Hidden' }
	foreach ($argument in $Arguments) { $info.ArgumentList.Add($argument) }
	$process = [System.Diagnostics.Process]::Start($info)
	if ($Wait) { $process.WaitForExit() }
}

Start-Detached $Brave @(
	'--remote-debugging-port=9222', "--user-data-dir=$ProfileDir", '--no-first-run', '--no-default-browser-check',
	'--mute-audio', '--autoplay-policy=no-user-gesture-required', '--hide-crash-restore-bubble',
	"--window-position=$Position", '--window-size=1600,1000',
	"--load-extension=$root\dist\extension-chromium", $Url
)
Start-Sleep -Seconds 5

$cli = (Get-Command playwright-cli -CommandType Application | Where-Object Source -like '*.cmd' | Select-Object -First 1).Source
Start-Detached $cli @('-s=brave', 'close') -Wait -Hidden
Start-Detached $cli @('-s=brave', 'attach', '--cdp=http://127.0.0.1:9222') -Wait -Hidden

# Brave reopens the tabs of the closed window too; keep only the new one, in front (videos in background tabs don't load)
$keepNewest = 'async (page) => { const pages = page.context().pages(); for (const old of pages.slice(0, -1)) await old.close(); await pages.at(-1).bringToFront(); return pages.at(-1).url(); }'
playwright-cli -s=brave run-code $keepNewest | Out-Null
playwright-cli -s=brave tab-select 0
