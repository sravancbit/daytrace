# =========================================================================
# run-tests.ps1 — runs the DayTrace test page in a hidden Microsoft Edge
# window and prints the results (Windows, no installs needed).
#
# Usage (from the project folder):
#   1. start the local server:  powershell -ExecutionPolicy Bypass -File tools\serve.ps1
#   2. in another terminal:     powershell -ExecutionPolicy Bypass -File tools\run-tests.ps1
#   or test the live site:      ... tools\run-tests.ps1 -Url https://sravancbit.github.io/daytrace/tests/
#
# It talks to Edge through its debugging connection and waits in real time
# until the test page reports it is finished.
# =========================================================================
param(
  [string]$Url = "http://localhost:8080/tests/",
  [int]$TimeoutSec = 300,
  [int]$Port = 9333
)

$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
          "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "Microsoft Edge not found" }

$profileDir = Join-Path $env:TEMP "daytrace-test-edge-$(Get-Random)"
$proc = Start-Process $edge -PassThru -ArgumentList @(
  "--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=$Port",
  "--user-data-dir=`"$profileDir`"", "--window-size=1200,1800", "about:blank")

try {
  # Find the page's debugging connection
  $target = $null
  for ($i = 0; $i -lt 50 -and -not $target; $i++) {
    Start-Sleep -Milliseconds 200
    try { $target = (Invoke-RestMethod "http://localhost:$Port/json/list") | Where-Object { $_.type -eq 'page' } | Select-Object -First 1 } catch {}
  }
  if (-not $target) { throw "Could not connect to Edge" }

  $ws = New-Object System.Net.WebSockets.ClientWebSocket
  $ws.ConnectAsync([Uri]$target.webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait()
  $script:msgId = 0

  function Send-Cdp($method, $params) {
    $script:msgId++
    $json = @{ id = $script:msgId; method = $method; params = $params } | ConvertTo-Json -Depth 5 -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $ws.SendAsync([ArraySegment[byte]]$bytes, 'Text', $true, [Threading.CancellationToken]::None).Wait()
    # Read messages until the reply to this id arrives
    $buffer = New-Object byte[] 1048576
    while ($true) {
      $ms = New-Object IO.MemoryStream
      do {
        $r = $ws.ReceiveAsync([ArraySegment[byte]]$buffer, [Threading.CancellationToken]::None).Result
        $ms.Write($buffer, 0, $r.Count)
      } while (-not $r.EndOfMessage)
      $msg = [Text.Encoding]::UTF8.GetString($ms.ToArray()) | ConvertFrom-Json
      if ($msg.id -eq $script:msgId) { return $msg }
    }
  }

  Send-Cdp 'Page.navigate' @{ url = $Url } | Out-Null

  $expr = "document.body && document.body.dataset.done === 'true' ? " +
          "[...document.querySelectorAll('#results tr')].map(r => [...r.children].map(c => c.innerText).join('|')).join('\n') + '\n@@' + document.getElementById('summary').innerText : " +
          "'@@WAIT ' + (document.querySelectorAll('#results tr').length)"
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  $result = $null
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    $res = Send-Cdp 'Runtime.evaluate' @{ expression = $expr; returnByValue = $true }
    $val = $res.result.result.value
    if ($val -and -not $val.StartsWith('@@WAIT')) { $result = $val; break }
    $last = $val
  }
  if (-not $result) { Write-Host "TIMED OUT ($last tests finished)"; exit 2 }

  $parts = $result -split "`n@@"
  foreach ($line in ($parts[0] -split "`n")) {
    $c = $line -split '\|'
    if ($c[2] -eq 'FAIL') { Write-Host "FAIL #$($c[0]) $($c[1])`n      -> $($c[3])" }
  }
  Write-Host "SUMMARY: $($parts[1])"
  if ($parts[1] -notlike 'PASS*') { exit 1 }
}
finally {
  if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like "*$profileDir*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500
  Remove-Item -Recurse -Force $profileDir -ErrorAction SilentlyContinue
}
