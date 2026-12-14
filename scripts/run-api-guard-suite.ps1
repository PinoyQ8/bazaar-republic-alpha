param(
  [string]$BaseUrl = "http://127.0.0.1:3000",
  [string]$DbName = "bazaar_republic",
  [string]$QuotaTestUid = "5f747bc9-1302-4135-a40d-af7880174f16",
  [switch]$SkipCleanup
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Set-Location "J:\Project-Bazaar\bazaar-republic\bazaar-republic-alpha"

$memoTag = "Bazaar Republic testing"
$runTag  = "bzr_auto_guard_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
$obsUid  = "${runTag}_obs"
$lowUid  = "${runTag}_low"
$dispEscrowId = "${runTag}_DISP"

$dbContainer = (docker ps --filter "publish=27017" --format "{{.Names}}") | Select-Object -First 1
if (-not $dbContainer) {
  $dbContainer = @("bzr-db", "pi-app-pinoyq8-bazaar-republic-alpha-db-1") |
    Where-Object { docker ps --format "{{.Names}}" | Select-String -SimpleMatch $_ } |
    Select-Object -First 1
}
if (-not $dbContainer) {
  Write-Host "No running MongoDB container found (port 27017 / bzr-db)." -ForegroundColor Red
  exit 1
}

$mongoUri = "mongodb://127.0.0.1:27017/${DbName}?replicaSet=rs0&directConnection=true"

function Invoke-MongoJs {
  param([string]$JsCode)
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($JsCode))
  return (& docker exec -i $dbContainer mongosh --quiet $mongoUri --eval "eval(Buffer.from('$b64', 'base64').toString())")
}

$passed = 0
$failed = 0

function Assert-Check {
  param(
    [string]$Name,
    [int[]]$ExpectedCodes,
    [string]$Method,
    [string]$Path,
    $Body = $null,
    [hashtable]$Headers = @{}
  )
  $uri = "${BaseUrl}${Path}"
  $reqParams = @{
    Uri        = $uri
    Method     = $Method
    Headers    = $Headers
    TimeoutSec = 15
  }
  if ($null -ne $Body) {
    $reqParams.ContentType = "application/json"
    $reqParams.Body = ($Body | ConvertTo-Json -Depth 8)
  }

  $actualCode = -1
  $rawBody = ""

  try {
    $res = Invoke-RestMethod @reqParams
    $actualCode = 200
    $rawBody = ($res | ConvertTo-Json -Depth 4 -Compress)
  } catch {
    $resp = $_.Exception.Response
    if ($resp) {
      $actualCode = [int]$resp.StatusCode
      $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
      $rawBody = $reader.ReadToEnd()
      $reader.Close()
    } else {
      $actualCode = -1
      $rawBody = $_.Exception.Message
    }
  }

  if ($actualCode -in $ExpectedCodes) {
    $script:passed++
    Write-Host "[PASS] $Name -> HTTP $actualCode" -ForegroundColor Green
  } else {
    $script:failed++
    Write-Host "[FAIL] $Name -> Got HTTP $actualCode (expected: $($ExpectedCodes -join '/')) | $rawBody" -ForegroundColor Red
  }
}

Write-Host "=== BAZAAR REPUBLIC API + DB + GUARDRAIL RUNNER ($runTag) ===" -ForegroundColor Cyan
Write-Host "Target API : $BaseUrl"
Write-Host "DB Target  : $dbContainer ($DbName)"

try {
  Write-Host "`n[1/4] Seeding temporary test PioneerNode & dispute fixtures..." -ForegroundColor Yellow
  $seedJs = @"
(async () => {
  const d = db.getSiblingDB("$DbName");
  const now = new Date();
  const exp = new Date(Date.now() + 48 * 60 * 60 * 1000);

  await d.PioneerNode.updateOne(
    { uid: "$obsUid" },
    {
      `$set: {
        uid: "$obsUid",
        username: "$obsUid",
        nodeId: "${obsUid}_node",
        tier: "OBSERVER",
        status: "ACTIVE",
        trustScore: 100,
        uptimeShield: 95,
        mintedPiTotal: 0,
        mbzrBalance: 0,
        lastActivityTimestamp: now,
        lastHeartbeat: now,
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );

  await d.PioneerNode.updateOne(
    { uid: "$lowUid" },
    {
      `$set: {
        uid: "$lowUid",
        username: "$lowUid",
        nodeId: "${lowUid}_node",
        tier: "CITIZEN",
        status: "ACTIVE",
        trustScore: 100,
        uptimeShield: 70,
        mintedPiTotal: 0,
        mbzrBalance: 0,
        lastActivityTimestamp: now,
        lastHeartbeat: now,
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );

  await d.EscrowLock.updateOne(
    { escrowId: "$dispEscrowId" },
    {
      `$set: {
        escrowId: "$dispEscrowId",
        consumerUid: "$obsUid",
        providerId: "65f1a2b3c4d5e6f7a8b9c0d1",
        amount: 10,
        token: "PI",
        status: "DISPUTED",
        timelockExpiresAt: exp,
        serviceDescription: "$memoTag [$runTag] dispute fixture",
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );

  const lockDoc = await d.EscrowLock.findOne({ escrowId: "$dispEscrowId" });

  await d.dispute_records.updateOne(
    { escrowId: "$dispEscrowId" },
    {
      `$set: {
        escrowId: "$dispEscrowId",
        ...(lockDoc?._id ? { escrowLockId: lockDoc._id } : {}),
        initiatorUid: "$obsUid",
        bondAmount: 1000,
        selectedElders: ["usr_elder_1", "usr_elder_2", "usr_elder_3", "usr_elder_4", "usr_elder_5"],
        votesForConsumer: 3,
        votesForMerchant: 1,
        status: "VOTING",
        reason: "$memoTag [$runTag] quorum check",
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );

  printjson({
    seededObserver: await d.PioneerNode.countDocuments({ uid: "$obsUid" }),
    seededLowUptime: await d.PioneerNode.countDocuments({ uid: "$lowUid" }),
    seededDispRecord: await d.dispute_records.countDocuments({ escrowId: "$dispEscrowId" })
  });
})();
"@
  $seedOut = Invoke-MongoJs -JsCode $seedJs
  Write-Host ($seedOut -join " ") -ForegroundColor Gray

  Write-Host "`n[2/4] Running /api/swap 403 and 422 security checks..." -ForegroundColor Yellow
  Assert-Check -Name "SWAP: OBSERVER tier rejected (403)" -ExpectedCodes @(403) -Method "POST" -Path "/api/swap" -Body @{
    pioneerUid  = $obsUid
    direction   = "PI_TO_MBZR"
    amount      = "1"
    exactPeg    = $false
    previewOnly = $true
    memo        = "$memoTag [$runTag] - OBSERVER"
    metadata    = @{ source = $memoTag; runTag = $runTag; scenario = "OBSERVER" }
  }

  Assert-Check -Name "SWAP: Uptime < 85% rejected (403)" -ExpectedCodes @(403) -Method "POST" -Path "/api/swap" -Body @{
    pioneerUid  = $lowUid
    direction   = "PI_TO_MBZR"
    amount      = "1"
    exactPeg    = $false
    previewOnly = $true
    memo        = "$memoTag [$runTag] - UPTIME_SUSPENDED"
    metadata    = @{ source = $memoTag; runTag = $runTag; scenario = "UPTIME_SUSPENDED" }
  }

  Assert-Check -Name "SWAP: Quota / lifetime cap exceeded rejected (422)" -ExpectedCodes @(422) -Method "POST" -Path "/api/swap" -Body @{
    pioneerUid  = $QuotaTestUid
    direction   = "PI_TO_MBZR"
    amount      = "999999999"
    exactPeg    = $false
    previewOnly = $true
    memo        = "$memoTag [$runTag] - QUOTA_EXCEEDED"
    metadata    = @{ source = $memoTag; runTag = $runTag; scenario = "QUOTA_EXCEEDED" }
  }

  Write-Host "`n[3/4] Running vault, payment and dispute guard checks..." -ForegroundColor Yellow
  Assert-Check -Name "VAULT: Reject missing escrowId (400)" -ExpectedCodes @(400) -Method "GET" -Path "/api/vault"
  Assert-Check -Name "VAULT: Reject secretKey in POST body (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/vault" -Body @{
    action = "LOCK"; escrowId = "${runTag}_VAULT"; secretKey = "SBADSECRETKEY"; memo = $memoTag
  }
  Assert-Check -Name "VAULT: Reject unsupported action (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/vault" -Body @{
    action = "INVALID_ACTION"; escrowId = "${runTag}_VAULT"; memo = $memoTag
  }
  Assert-Check -Name "PAY_APPROVE: Reject empty payload (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/payments/approve" -Body @{}
  Assert-Check -Name "PAY_APPROVE: Reject missing paymentId (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/payments/approve" -Body @{
    metadata = @{ source = $memoTag; runTag = $runTag }
  }
  Assert-Check -Name "PAY_COMPLETE: Reject missing paymentId and txid (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/payments/complete" -Body @{}
  Assert-Check -Name "PAY_COMPLETE: Reject missing txid (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/payments/complete" -Body @{
    paymentId = "${runTag}_pay_missing_txid"
  }
  Assert-Check -Name "DISPUTE_RESOLVE: Reject secretKey in body (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/escrow/dispute/resolve" -Body @{
    escrowId = $dispEscrowId; ruling = "FAVOR_MERCHANT"; secretKey = "SBADSECRETKEY"
  }
  Assert-Check -Name "DISPUTE_RESOLVE: Reject empty identifiers (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/escrow/dispute/resolve" -Body @{}
  Assert-Check -Name "DISPUTE_RESOLVE: Pending quorum vote returns 200/202" -ExpectedCodes @(200, 202) -Method "POST" -Path "/api/escrow/dispute/resolve" -Body @{
    escrowId        = $dispEscrowId
    ruling          = "FAVOR_MERCHANT"
    payoutToAddress = "GAU5Y5UWUQ5ETIEI5HWVJR7VDMXUETTSKQ4UKOIIGIW6GVIMCR354UJ3"
  }
  Assert-Check -Name "DISPUTE_RESOLVE: Reject invalid ruling (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/escrow/dispute/resolve" -Body @{
    escrowId = $dispEscrowId
    ruling   = "BOGUS_RULING"
  }
} finally {
  if (-not $SkipCleanup) {
    Write-Host "`n[4/4] Cleaning up temporary test records and auditing MeshLedger..." -ForegroundColor Yellow
    $cleanJs = @"
(async () => {
  const d = db.getSiblingDB("$DbName");
  const testUids = ["$obsUid", "$lowUid", "test_observer_uid", "test_low_uptime_uid"];
  const delNodes = await d.PioneerNode.deleteMany({
    `$or: [
      { uid: { `$in: testUids } },
      { uid: { `$regex: "^bzr_auto_guard_" } }
    ]
  });
  const delLocks = await d.EscrowLock.deleteMany({ escrowId: { `$regex: "^bzr_auto_guard_" } });
  const delDisps = await d.dispute_records.deleteMany({ escrowId: { `$regex: "^bzr_auto_guard_" } });
  const ledgerHits = await d.MeshLedger.countDocuments({
    walletId: { `$in: testUids }
  });
  printjson({
    deletedTestNodes: delNodes.deletedCount,
    deletedTestLocks: delLocks.deletedCount,
    deletedTestDisputes: delDisps.deletedCount,
    remainingTestMeshLedgerDocs: ledgerHits
  });
})();
"@
    $cleanOut = Invoke-MongoJs -JsCode $cleanJs
    Write-Host ($cleanOut -join " ") -ForegroundColor Gray
  }
}

Write-Host "`n=== SUMMARY: $passed passed, $failed failed ===" -ForegroundColor $(if ($failed -eq 0) { "Green" } else { "Red" })
if ($failed -ne 0) {
  exit 1
}
