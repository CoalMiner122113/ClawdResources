<#
.SYNOPSIS
  This script will allow you to login to the OpenClaw Control UI from a remote machine with SSH access.
  Read below to see how to configure your environments.

.DESCRIPTION
  This script performs remote operations over SSH using key-based authentication and reads configuration
  values from a local .env file. The comment below explains how to prepare the environment, configure
  SSH keys on both client and server, and how to structure the .env file expected by the script.

USAGE
  1. Prepare your .env file (see ".env file" section below).
  2. Ensure OpenSSH (ssh, ssh-agent) is available on the client machine.
  3. Configure and install your SSH public key on the remote server (see "SSH key setup").
  4. Grab the Control UI Token from the OpenClaw server
  5. Start ssh-agent and add your private key, then run the script in PowerShell:
     PS> .\yourscript.ps1

SSH KEY SETUP (Client)
  - Generate a new key pair (recommended: ed25519) on the client:
    ssh-keygen -t ed25519 -C "your_email@example.com" -f ~/.ssh/id_ed25519
    On Windows PowerShell, you can run the same command in PowerShell or Windows Terminal.
  - Load the private key into ssh-config via PowerShell:
    notepad $env:USERPROFILE\.ssh\config
  - In the config file, add the following:
    
    Host openclaw
      HostName <yourHostIP>
      User <yourUserAccount>
      IdentityFile ~/.ssh/id_ed25519

SSH KEY INSTALLATION (OpenClaw Server)
  - Transfer the public key to the remote OpenClaw server:
    ssh-copy-id -i ~/.ssh/id_ed25519.pub user@remote-host
    If ssh-copy-id isn't available, append the public key to ~/.ssh/authorized_keys on the server:
    cat id_ed25519.pub >> ~/.ssh/authorized_keys
  - Ensure correct permissions on the server:
    chmod 700 ~/.ssh
    chmod 600 ~/.ssh/authorized_keys
  - Verify the server allows public-key authentication (sshd_config):
    - Ensure "PubkeyAuthentication yes" is set.
    - Restart sshd if you change configuration: sudo systemctl restart sshd

TEST SSH ON CLIENT
  - Run the following in PowerShell:
    ssh openclaw
  - This should read the new config we made, and if all the SSH settings were configured right,
    this will create an SSH connection. You can type 'exit' to close the connection.

GRAB CONTROL UI TOKEN
  - On OpenClaw server, navigate to ~/.openclaw/openclaw.json
  - Grab the UI Token and transfer it back to your client

.THE .env FILE
  - Place a .env file in the same directory as the script (do not commit to version control).
  - Format: KEY=VALUE pairs, one per line. Example keys commonly used by this script:
    UIToken=TokenFromOpenClaw
    ...add others as needed
  - Notes:
    - If your script reads additional variables, add them to .env using the same KEY=VALUE format.
    - Never upload the .env file anywhere, keep it local.

EXAMPLES
  - 

SECURITY & TROUBLESHOOTING
  - If SSH asks for a password, key-based auth is not correctly installed or agent isn't loaded.
  - Use ssh -v user@remote-host to diagnose connection or authentication issues.
  - Never store plaintext passwords in .env. Prefer SSH keys or secret managers.
  - Ensure firewall and server-side SSH daemon allow the configured REMOTE_PORT.

PARAMETERS
  - If this script accepts parameters, prefer to document them in the script's own PARAMETER block.
  - Typical parameters to document:
    -RemoteHost (string)     : Remote host to connect to (overrides REMOTE_HOST).
    -RemoteUser (string)     : SSH username.
    -SshKeyPath (string)     : Path to private key file.
    -LocalPath (string)      : Local directory or file to transfer.
    -RemotePath (string)     : Destination path on remote host.
    -Verbose (switch)        : Enable verbose logging.

#>

param(
  [string]$HostAlias = "openclaw",   # from ~/.ssh/config
  [int]$LocalPort = 18789,            # port on your Windows machine
  [int]$RemotePort = 18789,           # port OpenClaw listens on the Server
  [string]$RemoteHost = "127.0.0.1", # usually localhost on the Server
  [string]$UrlPath = "/",            
  [int]$WaitSeconds = 10
)

#load env variables
$envVars = @{}
Get-Content .env | ForEach-Object {
  if (-not ($_ -match '^\s*#') -and ($_ -match '\S')) {
    $parts = $_ -split '=', 2
    $key = $parts[0].Trim()
    $value = $parts[1].Trim().Trim('"')
    $envVars[$key] = $value
  }
}

#add token to url path for control UI
$UIToken = $envVars["UIToken"]
$url = "http://localhost:${LocalPort}${UrlPath}#token=${UIToken}"
Write-Host "Url: $url"
function Test-LocalPort {
  param([int]$Port)
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $async  = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
    $ok = $async.AsyncWaitHandle.WaitOne(250)
    if ($ok -and $client.Connected) { $client.Close(); return $true }
    $client.Close()
    return $false
  } catch { return $false }
}

# If tunnel already up, just open browser
if (Test-LocalPort -Port $LocalPort) {
  Start-Process $url
  Write-Host "Tunnel already active on localhost:$LocalPort. Opened browser."
  exit 0
}

# Start SSH tunnel (no remote command)
$sshArgs = @(
  "-N",
  "-L", "$LocalPort`:$RemoteHost`:$RemotePort",
  "-o", "ExitOnForwardFailure=yes",
  "-o", "ServerAliveInterval=30",
  "-o", "ServerAliveCountMax=3",
  $HostAlias
)

Write-Host "Starting tunnel: localhost:$LocalPort -> ${HostAlias}:${RemoteHost}:$RemotePort" -ForegroundColor Cyan

# Start ssh in its own minimized window so it stays alive
$proc = Start-Process -FilePath "ssh" -ArgumentList $sshArgs -PassThru -WindowStyle Minimized

# Wait for the local port to start listening
$deadline = (Get-Date).AddSeconds($WaitSeconds)
while ((Get-Date) -lt $deadline) {
  if (Test-LocalPort -Port $LocalPort) { break }
  Start-Sleep -Milliseconds 250
}

if (-not (Test-LocalPort -Port $LocalPort)) {
  Write-Host "Tunnel did not come up within $WaitSeconds seconds." -ForegroundColor Red
  try { Stop-Process -Id $proc.Id -Force } catch {}
  exit 1
}

Write-Host "Tunnel is up. Opening $url" -ForegroundColor Green
Start-Process $url

Write-Host ""
Write-Host "SSH tunnel PID: $($proc.Id)"
Write-Host "To close the tunnel: Stop-Process -Id $($proc.Id) -Force" -ForegroundColor DarkGray