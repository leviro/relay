#Requires -Version 5.1
$ErrorActionPreference = 'Stop'

function New-RelaySecret {
    $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $bytes = New-Object byte[] 32
        $random.GetBytes($bytes)
        return [Convert]::ToBase64String($bytes)
    } finally {
        $random.Dispose()
    }
}

$context = 'desktop-linux'
$port = 3210
$address = "http://localhost:$port"
$dataPath = Join-Path $env:LOCALAPPDATA 'Leviro\Relay'
$serverPath = Join-Path $dataPath 'compose.yaml'
$releasePath = Join-Path $dataPath 'compose.release.yaml'
$settingsPath = Join-Path $dataPath '.env'
$firstLoginPath = Join-Path $dataPath 'first-login-shown'

function Invoke-RelayDocker {
    param([string[]]$Arguments, [string]$Failure)
    & docker --context $context @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw $Failure
    }
}

try {
    if (-not (Get-Command docker -CommandType Application -ErrorAction SilentlyContinue)) {
        throw 'Install Docker Desktop for Windows (x86_64) from docker.com, open it, then launch Relay again.'
    }

    Write-Host 'Checking Docker Desktop...'
    $platform = Invoke-RelayDocker @('info', '--format', '{{.OSType}}/{{.Architecture}}') 'Open Docker Desktop in Linux containers mode, wait for it to start, then launch Relay again.'
    if ($platform -notin @('linux/x86_64', 'linux/amd64')) {
        throw 'This Relay preview requires Docker Desktop in Linux containers mode on an x86_64 Windows PC.'
    }

    $null = New-Item -ItemType Directory -Force -Path $dataPath
    # Prevent concurrent double-clicks from racing on config creation and startup.
    try {
        $lock = [IO.File]::Open((Join-Path $dataPath 'launch.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    } catch [IO.IOException] {
        throw 'Another Relay launcher is already running. Wait for that window to finish.'
    }

    try {
        # Keep this stack separate from source Compose installs and other Windows users.
        $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        $project = "leviro-relay-desktop-$($sid.ToLowerInvariant())"
        if (-not (Test-Path -LiteralPath $settingsPath)) {
            $volumes = Invoke-RelayDocker @('volume', 'ls', '--quiet', '--filter', "label=com.docker.compose.project=$project") 'Could not check for existing Relay data in Docker Desktop.'
            if ($volumes) {
                throw "Existing Relay data was found. Restore the original .env in '$dataPath' to keep your login and encryption keys."
            }

            $temporarySettings = Join-Path $dataPath 'settings.tmp'
            $settings = @(
                "APP_BASE_URL=$address"
                'ADMIN_USERNAME=admin'
                "ADMIN_PASSWORD=$(New-RelaySecret)"
                "JWT_SECRET=$(New-RelaySecret)"
                "SESSION_SECRET=$(New-RelaySecret)"
                "WA_SESSION_ENCRYPTION_KEY=$(New-RelaySecret)"
            )
            [IO.File]::WriteAllLines($temporarySettings, [string[]]$settings)
            [IO.File]::Move($temporarySettings, $settingsPath)
        }

        Copy-Item -LiteralPath (Join-Path (Split-Path -Parent $PSScriptRoot) 'compose.yaml') -Destination $serverPath
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'compose.yaml') -Destination $releasePath
        # The canonical file interpolates the host port separately from the app's .env.
        $env:APP_BIND_ADDRESS = '127.0.0.1'
        $env:APP_PORT = "$port"
        $compose = @('compose', '--project-name', $project, '--env-file', $settingsPath, '-f', $serverPath, '-f', $releasePath)

        Write-Host 'Starting Relay. The first launch downloads the container images.'
        Invoke-RelayDocker ($compose + @('up', '--no-build', '--wait', '--wait-timeout', '180')) 'Relay could not become ready. Check the Relay containers in Docker Desktop for errors, then retry.'

        Start-Process $address
        if (-not (Test-Path -LiteralPath $firstLoginPath)) {
            $passwordLine = Get-Content -LiteralPath $settingsPath | Where-Object { $_.StartsWith('ADMIN_PASSWORD=') }
            Write-Host 'First login'
            Write-Host 'Username: admin'
            Write-Host ('Password: ' + $passwordLine.Substring('ADMIN_PASSWORD='.Length))
            Write-Host 'Save this password somewhere private. It is also stored in your local Relay .env file.'
            [void](Read-Host 'Press Enter after you have saved it')
            [IO.File]::WriteAllText($firstLoginPath, '')
        }
    } finally {
        $lock.Dispose()
    }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
