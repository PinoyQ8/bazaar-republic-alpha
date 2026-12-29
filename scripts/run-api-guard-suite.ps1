param(
  [string]$BaseUrl = "http://127.0.0.1:3000",
  [string]$DbName = "bazaar_republic",
  [string]$QuotaTestUid = "5f747bc9-1302-4135-a40d-af7880174f16",
  [switch]$UseAuth,
  [switch]$SkipCleanup
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Set-Location "J:\Project-Bazaar\bazaar-republic\bazaar-republic-alpha"

$GuardAuthHeaders = @{}
if ($UseAuth) {
  if (-not [string]::IsNullOrWhiteSpace($env:SYNC_WORKER_SECRET)) {
    $workerSecret = $env:SYNC_WORKER_SECRET.Trim()
    $GuardAuthHeaders["x-sync-worker-secret"] = $workerSecret
    $GuardAuthHeaders["Authorization"] = "Bearer $workerSecret"
  }
  if (-not [string]::IsNullOrWhiteSpace($env:BZR_GUARD_BEARER_TOKEN)) {
    $GuardAuthHeaders["Authorization"] = "Bearer $($env:BZR_GUARD_BEARER_TOKEN.Trim())"
  }
  if (-not [string]::IsNullOrWhiteSpace($env:ADMIN_SECRET)) {
    $GuardAuthHeaders["x-admin-secret"] = $env:ADMIN_SECRET.Trim()
  }
  if (-not [string]::IsNullOrWhiteSpace($env:BZR_GUARD_COOKIE)) {
    $GuardAuthHeaders["Cookie"] = $env:BZR_GUARD_COOKIE.Trim()
  }
  if ($env:BZR_GUARD_DEV_LOCAL -eq "1") {
    $GuardAuthHeaders["x-pioneer-local"] = "1"
  }
  if ($GuardAuthHeaders.Count -eq 0) {
    Write-Host "[WARN] -UseAuth specified, but no auth environment variables (SYNC_WORKER_SECRET, BZR_GUARD_BEARER_TOKEN, ADMIN_SECRET, BZR_GUARD_COOKIE, BZR_GUARD_DEV_LOCAL) are set." -ForegroundColor Yellow
  }
}

$memoTag        = "Bazaar Republic testing"
$runTag         = "bzr_auto_guard_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
$obsUid         = "${runTag}_obs"
$lowUid         = "${runTag}_low"
$citizenUid     = "${runTag}_cit"
$elder1Uid      = "${runTag}_elder_1"
$elder2Uid      = "${runTag}_elder_2"
$dispEscrowId   = "${runTag}_DISP"
$conflictEscrow = "${runTag}_DISP_403"
$dupEscrow      = "${runTag}_DISP_409_DUP"
$settledEscrow  = "${runTag}_DISP_409_SETTLED"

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
$authModeLabel = if ($UseAuth) { "OPT-IN (" + (($GuardAuthHeaders.Keys | Sort-Object) -join ", ") + ")" } else { "UNAUTHENTICATED" }
Write-Host "Auth Mode  : $authModeLabel"

try {
  Write-Host "`n[1/6] Seeding temporary PioneerNode, Elder & Dispute fixtures..." -ForegroundColor Yellow
  $seedJs = @"
(async () => {
  const d = db.getSiblingDB("$DbName");
  const now = new Date();
  const exp = new Date(Date.now() + 48 * 60 * 60 * 1000);
  const panelElders = ["$elder1Uid", "$elder2Uid", "usr_elder_3", "usr_elder_4", "usr_elder_5"];

  const nodeDefs = [
    { uid: "$obsUid", tier: "OBSERVER", assignedChamber: "CITIZEN", uptimeShield: 95, isElderEligible: false },
    { uid: "$lowUid", tier: "CITIZEN", assignedChamber: "CITIZEN", uptimeShield: 70, isElderEligible: false },
    { uid: "$citizenUid", tier: "CITIZEN", assignedChamber: "CITIZEN", uptimeShield: 96, isElderEligible: false },
    { uid: "$elder1Uid", tier: "GENESIS", assignedChamber: "GENESIS", uptimeShield: 99, isElderEligible: true },
    { uid: "$elder2Uid", tier: "GENESIS", assignedChamber: "GENESIS", uptimeShield: 99, isElderEligible: true }
  ];

  for (let i = 0; i < nodeDefs.length; i++) {
    const n = nodeDefs[i];
    await d.PioneerNode.updateOne(
      { uid: n.uid },
      {
        `$set: {
          uid: n.uid,
          username: n.uid,
          nodeId: n.uid + "_node",
          tier: n.tier,
          assignedChamber: n.assignedChamber,
          isElderEligible: n.isElderEligible,
          isFrozen: false,
          quarantineStatus: "NONE",
          status: "ACTIVE",
          trustScore: 100,
          uptimeShield: n.uptimeShield,
          mintedPiTotal: 0,
          mbzrBalance: 10000,
          lastActivityTimestamp: now,
          lastHeartbeat: now,
          updatedAt: now
        },
        `$setOnInsert: { createdAt: now }
      },
      { upsert: true }
    );
  }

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
        selectedElders: panelElders,
        votesForConsumer: 1,
        votesForMerchant: 1,
        status: "VOTING",
        reason: "$memoTag [$runTag] quorum check",
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );

  await d.EscrowLock.updateOne(
    { escrowId: "$conflictEscrow" },
    {
      `$set: {
        escrowId: "$conflictEscrow",
        consumerUid: "$obsUid",
        providerId: "65f1a2b3c4d5e6f7a8b9c0d1",
        amount: 10,
        token: "PI",
        status: "DISPUTED",
        timelockExpiresAt: exp,
        serviceDescription: "$memoTag [$runTag] 403 conflict check",
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );
  const cLock = await d.EscrowLock.findOne({ escrowId: "$conflictEscrow" });
  await d.dispute_records.updateOne(
    { escrowId: "$conflictEscrow" },
    {
      `$set: {
        escrowId: "$conflictEscrow",
        ...(cLock?._id ? { escrowLockId: cLock._id } : {}),
        initiatorUid: "$obsUid",
        bondAmount: 1000,
        selectedElders: panelElders,
        votesForConsumer: 0,
        votesForMerchant: 0,
        votes: [],
        status: "VOTING",
        reason: "$memoTag [$runTag] conflicted party check",
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );

  await d.EscrowLock.updateOne(
    { escrowId: "$dupEscrow" },
    {
      `$set: {
        escrowId: "$dupEscrow",
        consumerUid: "$obsUid",
        providerId: "65f1a2b3c4d5e6f7a8b9c0d1",
        amount: 10,
        token: "PI",
        status: "DISPUTED",
        timelockExpiresAt: exp,
        serviceDescription: "$memoTag [$runTag] 409 duplicate vote check",
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );
  const dLock = await d.EscrowLock.findOne({ escrowId: "$dupEscrow" });
  await d.dispute_records.updateOne(
    { escrowId: "$dupEscrow" },
    {
      `$set: {
        escrowId: "$dupEscrow",
        ...(dLock?._id ? { escrowLockId: dLock._id } : {}),
        initiatorUid: "$obsUid",
        bondAmount: 1000,
        selectedElders: panelElders,
        votesForConsumer: 1,
        votesForMerchant: 0,
        votes: [{ voterUid: "$elder1Uid", decision: "FAVOR_CONSUMER", createdAt: now }],
        status: "VOTING",
        reason: "$memoTag [$runTag] duplicate vote check",
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );
  const dRec = await d.dispute_records.findOne({ escrowId: "$dupEscrow" });
  if (dRec?._id) {
    await d.dispute_vote_records.deleteMany({ disputeId: dRec._id }).catch(() => null);
    await d.dispute_vote_records.insertOne({
      disputeId: dRec._id,
      escrowId: "$dupEscrow",
      voterUid: "$elder1Uid",
      voterId: "$elder1Uid",
      decision: "FAVOR_CONSUMER",
      createdAt: now
    }).catch(() => null);
  }

  await d.EscrowLock.updateOne(
    { escrowId: "$settledEscrow" },
    {
      `$set: {
        escrowId: "$settledEscrow",
        consumerUid: "$obsUid",
        providerId: "65f1a2b3c4d5e6f7a8b9c0d1",
        amount: 10,
        token: "PI",
        status: "REFUNDED",
        timelockExpiresAt: exp,
        serviceDescription: "$memoTag [$runTag] 409 settled check",
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );
  const sLock = await d.EscrowLock.findOne({ escrowId: "$settledEscrow" });
  await d.dispute_records.updateOne(
    { escrowId: "$settledEscrow" },
    {
      `$set: {
        escrowId: "$settledEscrow",
        ...(sLock?._id ? { escrowLockId: sLock._id } : {}),
        initiatorUid: "$obsUid",
        bondAmount: 1000,
        selectedElders: panelElders,
        votesForConsumer: 3,
        votesForMerchant: 0,
        status: "RESOLVED_CONSUMER",
        reason: "$memoTag [$runTag] already settled check",
        updatedAt: now
      },
      `$setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );

  printjson({
    seededNodes: await d.PioneerNode.countDocuments({ uid: { `$regex: "^$runTag" } }),
    seededDisputes: await d.dispute_records.countDocuments({ escrowId: { `$regex: "^$runTag" } })
  });
})();
"@
  $seedOut = Invoke-MongoJs -JsCode $seedJs
  Write-Host ($seedOut -join " ") -ForegroundColor Gray

  Write-Host "`n[2/6] Running /api/swap 403 and 422 security checks..." -ForegroundColor Yellow
  Assert-Check -Name "SWAP: OBSERVER tier rejected (403)" -ExpectedCodes @(403) -Method "POST" -Path "/api/swap" -Headers $GuardAuthHeaders -Body @{
    pioneerUid  = $obsUid
    direction   = "PI_TO_MBZR"
    amount      = "1"
    exactPeg    = $false
    previewOnly = $true
    memo        = "$memoTag [$runTag] - OBSERVER"
    metadata    = @{ source = $memoTag; runTag = $runTag; scenario = "OBSERVER" }
  }

  Assert-Check -Name "SWAP: Uptime < 85% rejected (403)" -ExpectedCodes @(403) -Method "POST" -Path "/api/swap" -Headers $GuardAuthHeaders -Body @{
    pioneerUid  = $lowUid
    direction   = "PI_TO_MBZR"
    amount      = "1"
    exactPeg    = $false
    previewOnly = $true
    memo        = "$memoTag [$runTag] - UPTIME_SUSPENDED"
    metadata    = @{ source = $memoTag; runTag = $runTag; scenario = "UPTIME_SUSPENDED" }
  }

  Assert-Check -Name "SWAP: Quota / lifetime cap exceeded rejected (422)" -ExpectedCodes @(422) -Method "POST" -Path "/api/swap" -Headers $GuardAuthHeaders -Body @{
    pioneerUid  = $QuotaTestUid
    direction   = "PI_TO_MBZR"
    amount      = "999999999"
    exactPeg    = $false
    previewOnly = $true
    memo        = "$memoTag [$runTag] - QUOTA_EXCEEDED"
    metadata    = @{ source = $memoTag; runTag = $runTag; scenario = "QUOTA_EXCEEDED" }
  }

  Write-Host "`n[3/6] Running vault, payment and base dispute guard checks..." -ForegroundColor Yellow
  Assert-Check -Name "VAULT: Reject missing escrowId (400)" -ExpectedCodes @(400) -Method "GET" -Path "/api/vault" -Headers $GuardAuthHeaders
  Assert-Check -Name "VAULT: Reject secretKey in POST body (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/vault" -Headers $GuardAuthHeaders -Body @{
    action = "LOCK"; escrowId = "${runTag}_VAULT"; secretKey = "SBADSECRETKEY"; memo = $memoTag
  }
  Assert-Check -Name "VAULT: Reject unsupported action (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/vault" -Headers $GuardAuthHeaders -Body @{
    action = "INVALID_ACTION"; escrowId = "${runTag}_VAULT"; memo = $memoTag
  }
  Assert-Check -Name "PAY_APPROVE: Reject empty payload (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/payments/approve" -Headers $GuardAuthHeaders -Body @{}
  Assert-Check -Name "PAY_APPROVE: Reject missing paymentId (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/payments/approve" -Headers $GuardAuthHeaders -Body @{
    metadata = @{ source = $memoTag; runTag = $runTag }
  }
  Assert-Check -Name "PAY_COMPLETE: Reject missing paymentId and txid (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/payments/complete" -Headers $GuardAuthHeaders -Body @{}
  Assert-Check -Name "PAY_COMPLETE: Reject missing txid (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/payments/complete" -Headers $GuardAuthHeaders -Body @{
    paymentId = "${runTag}_pay_missing_txid"
  }
  Assert-Check -Name "DISPUTE_RESOLVE: Reject secretKey in body (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/escrow/dispute/resolve" -Headers $GuardAuthHeaders -Body @{
    escrowId = $dispEscrowId; ruling = "FAVOR_MERCHANT"; secretKey = "SBADSECRETKEY"
  }
  Assert-Check -Name "DISPUTE_RESOLVE: Reject empty identifiers (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/escrow/dispute/resolve" -Headers $GuardAuthHeaders -Body @{}
  Assert-Check -Name "DISPUTE_RESOLVE: Pending quorum vote returns 200/202" -ExpectedCodes @(200, 202) -Method "POST" -Path "/api/escrow/dispute/resolve" -Headers $GuardAuthHeaders -Body @{
    escrowId        = $dispEscrowId
    ruling          = "FAVOR_MERCHANT"
    payoutToAddress = "GAU5Y5UWUQ5ETIEI5HWVJR7VDMXUETTSKQ4UKOIIGIW6GVIMCR354UJ3"
  }
  Assert-Check -Name "DISPUTE_RESOLVE: Reject invalid ruling (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/escrow/dispute/resolve" -Headers $GuardAuthHeaders -Body @{
    escrowId = $dispEscrowId
    ruling   = "BOGUS_RULING"
  }

  Write-Host "`n[4/6] Running session & token validation checks..." -ForegroundColor Yellow
  Assert-Check -Name "AUTH_PI_VERIFY: Reject missing token (401)" -ExpectedCodes @(401) -Method "POST" -Path "/api/auth/pi-verify" -Body @{}
  Assert-Check -Name "AUTH_PI_VERIFY: Reject invalid/forged token (401)" -ExpectedCodes @(401) -Method "POST" -Path "/api/auth/pi-verify" -Body @{
    accessToken = "forged_or_expired_pi_token_check"
  }
  Assert-Check -Name "AUTH_VERIFY: Reject invalid SEP-0010 payload (400/401)" -ExpectedCodes @(400, 401) -Method "POST" -Path "/api/auth/verify" -Body @{
    publicKey    = "INVALID_KEY"
    challengeXdr = ""
  }
  Assert-Check -Name "AUTH_CHALLENGE_CONFIRM: Reject missing identifiers (400)" -ExpectedCodes @(400) -Method "POST" -Path "/api/auth/challenge/confirm" -Body @{}
  Assert-Check -Name "AUTH_CHALLENGE_CONFIRM: Reject unknown challengeId (404)" -ExpectedCodes @(404) -Method "POST" -Path "/api/auth/challenge/confirm" -Body @{
    challengeId = "${runTag}_challenge"
    accessToken = "dummy_token"
  }

  Write-Host "`n[5/6] Running RBAC & Elder-vs-Founder boundary checks..." -ForegroundColor Yellow
  Assert-Check -Name "FOUNDER_ACCOUNT_ROLE: Reject unauthenticated role switch (401/403)" -ExpectedCodes @(401, 403) -Method "POST" -Path "/api/founder/account-role" -Body @{
    targetUid     = $citizenUid
    targetTier    = "BAZAAR_FOUNDER"
    requestedRole = "FOUNDER"
  }
  Assert-Check -Name "FOUNDER_SUCCESSION: Reject unauthenticated succession mutation (401/403)" -ExpectedCodes @(401, 403) -Method "POST" -Path "/api/founder/succession" -Body @{
    action = "STATUS"
    uid    = $citizenUid
  }
  Assert-Check -Name "GUARDIAN: Reject unauthenticated guardian execution (401/403)" -ExpectedCodes @(401, 403) -Method "POST" -Path "/api/guardian" -Body @{
    action = "EXECUTE"
    uid    = $citizenUid
  }
  Assert-Check -Name "DISPUTE_RESOLVE: Reject conflicted party elderUid (403)" -ExpectedCodes @(403) -Method "POST" -Path "/api/escrow/dispute/resolve" -Headers $GuardAuthHeaders -Body @{
    escrowId = $conflictEscrow
    elderUid = $obsUid
    ruling   = "FAVOR_CONSUMER"
  }
  Assert-Check -Name "DISPUTE_RESOLVE: Reject duplicate Elder vote (409)" -ExpectedCodes @(409) -Method "POST" -Path "/api/escrow/dispute/resolve" -Headers $GuardAuthHeaders -Body @{
    escrowId = $dupEscrow
    elderUid = $elder1Uid
    ruling   = "FAVOR_CONSUMER"
  }
  Assert-Check -Name "DISPUTE_RESOLVE: Reject vote on already-settled dispute (409)" -ExpectedCodes @(409) -Method "POST" -Path "/api/escrow/dispute/resolve" -Headers $GuardAuthHeaders -Body @{
    escrowId = $settledEscrow
    elderUid = $elder2Uid
    ruling   = "FAVOR_CONSUMER"
  }

  Write-Host "`n[6/6] Running additional high-risk route guards (stasis & heir)..." -ForegroundColor Yellow
  Assert-Check -Name "STASIS: Reject unknown/unauthenticated pioneer stasis trigger (400/401/403/404)" -ExpectedCodes @(400, 401, 403, 404) -Method "POST" -Path "/api/engage-stasis" -Body @{
    uid    = "${runTag}_nonexistent_stasis"
    reason = "$memoTag [$runTag]"
  }
  Assert-Check -Name "REGISTER_HEIR: Reject unauthenticated heir registration (400/401/403)" -ExpectedCodes @(400, 401, 403) -Method "POST" -Path "/api/register-heir" -Body @{
    citizen_uid = $citizenUid
    heir_uid    = $elder1Uid
  }
} finally {
  if (-not $SkipCleanup) {
    Write-Host "`n[CLEANUP] Removing temporary test records & auditing MeshLedger..." -ForegroundColor Yellow
    $cleanJs = @"
(async () => {
  const d = db.getSiblingDB("$DbName");
  const testUids = ["$obsUid", "$lowUid", "$citizenUid", "$elder1Uid", "$elder2Uid", "test_observer_uid", "test_low_uptime_uid"];
  const delNodes = await d.PioneerNode.deleteMany({
    `$or: [
      { uid: { `$in: testUids } },
      { uid: { `$regex: "^bzr_auto_guard_" } }
    ]
  });

  const delVotes = await d.dispute_vote_records.deleteMany({
    `$or: [
      { escrowId: { `$regex: "^bzr_auto_guard_" } },
      { voterUid: { `$regex: "^bzr_auto_guard_" } }
    ]
  }).catch(() => ({ deletedCount: 0 }));

  const delLocks = await d.EscrowLock.deleteMany({ escrowId: { `$regex: "^bzr_auto_guard_" } });
  const delDisps = await d.dispute_records.deleteMany({ escrowId: { `$regex: "^bzr_auto_guard_" } });
  const ledgerHits = await d.MeshLedger.countDocuments({
    walletId: { `$in: testUids }
  });
  printjson({
    deletedTestNodes: delNodes.deletedCount,
    deletedTestLocks: delLocks.deletedCount,
    deletedTestDisputes: delDisps.deletedCount,
    deletedTestVotes: delVotes?.deletedCount || 0,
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
