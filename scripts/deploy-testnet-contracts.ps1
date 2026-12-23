<#
.SYNOPSIS
  Reproducible Pi Testnet Soroban contract build & optional deploy script for Bazaar Republic.
  Builds contracts/bazaar_beacon, contracts/heir_succession, and contracts/passkey_account
  targeting wasm32v1-none (Protocol 28 / soroban-sdk 22.0.11).

.PARAMETER Deploy
  When specified, deploys built WASM binaries to Pi Testnet RPC (https://rpc.testnet.minepi.com)
  using the Stellar CLI and $env:STELLAR_DEPLOYER_SECRET (never printed or persisted).
#>
param(
  [switch]$Deploy,
  [switch]$Offline
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$RpcUrl = if ($env:PI_RPC_URL) { $env:PI_RPC_URL } else { "https://rpc.testnet.minepi.com" }
$NetworkPassphrase = if ($env:PI_NETWORK_PASSPHRASE) { $env:PI_NETWORK_PASSPHRASE } else { "Pi Testnet" }

if ($NetworkPassphrase -match "Mainnet" -or $RpcUrl -match "mainnet") {
  throw "SAFETY_BLOCK: deploy-testnet-contracts.ps1 is strictly restricted to Pi Testnet."
}

$Contracts = @(
  @{ Name = "bazaar_beacon";   Dir = "contracts/bazaar_beacon";   Wasm = "bazaar_beacon.wasm" },
  @{ Name = "heir_succession"; Dir = "contracts/heir_succession"; Wasm = "heir_succession.wasm" },
  @{ Name = "passkey_account"; Dir = "contracts/passkey_account"; Wasm = "passkey_account.wasm" }
)

Write-Host "=== Bazaar Republic Soroban Testnet Build Pipeline ===" -ForegroundColor Cyan
Write-Host "Target RPC: $RpcUrl | Passphrase: $NetworkPassphrase"

foreach ($c in $Contracts) {
  $cratePath = Join-Path $RepoRoot $c.Dir
  Write-Host "`n--- [$($c.Name)] Running unit tests ---" -ForegroundColor Yellow
  Push-Location $cratePath
  try {
    $testArgs = @("test")
    if ($Offline) { $testArgs += "--offline" }
    & cargo @testArgs
    if ($LASTEXITCODE -ne 0) { throw "cargo test failed for $($c.Name)" }

    Write-Host "--- [$($c.Name)] Building wasm32v1-none release ---" -ForegroundColor Yellow
    $buildArgs = @("build", "--target", "wasm32v1-none", "--release")
    if ($Offline) { $buildArgs += "--offline" }
    & cargo @buildArgs
    if ($LASTEXITCODE -ne 0) { throw "cargo build failed for $($c.Name)" }

    $wasmPath = Join-Path $cratePath "target\wasm32v1-none\release\$($c.Wasm)"
    if (-not (Test-Path $wasmPath)) {
      throw "Expected WASM artifact missing: $wasmPath"
    }
    $item = Get-Item $wasmPath
    $hash = (Get-FileHash -Path $wasmPath -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Host "BUILT: $($c.Wasm) | Size: $($item.Length) bytes | SHA256: $hash" -ForegroundColor Green

    if ($Deploy) {
      if (-not $env:STELLAR_DEPLOYER_SECRET) {
        throw "MISSING_DEPLOYER_SECRET: Set STELLAR_DEPLOYER_SECRET in environment before passing -Deploy."
      }
      if (-not (Get-Command stellar -ErrorAction SilentlyContinue)) {
        throw "STELLAR_CLI_MISSING: Install stellar-cli before passing -Deploy."
      }
      Write-Host "Deploying $($c.Name) to Pi Testnet..." -ForegroundColor Cyan
      $deployedId = & stellar contract deploy `
        --wasm $wasmPath `
        --source-account $env:STELLAR_DEPLOYER_SECRET `
        --rpc-url $RpcUrl `
        --network-passphrase $NetworkPassphrase
      if ($LASTEXITCODE -ne 0) { throw "stellar contract deploy failed for $($c.Name)" }
      Write-Host "DEPLOYED $($c.Name) => $($deployedId.Trim())" -ForegroundColor Green
    }
  }
  finally {
    Pop-Location
  }
}

Write-Host "`n=== All Soroban contracts verified successfully ===" -ForegroundColor Green
