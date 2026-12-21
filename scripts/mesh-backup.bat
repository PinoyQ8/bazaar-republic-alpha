@echo off
setlocal EnableDelayedExpansion

set "BACKUP_ROOT=M:\BZR_Master_Ledger\DB_Backups"
set "DB_NAME=bazaar_republic"
set "PRIMARY_CONTAINER=pi-app-pinoyq8-bazaar-republic-alpha-db-1"
set "FALLBACK_CONTAINER=bzr-db"

if not exist "%BACKUP_ROOT%" (
  echo [MESH-BACKUP] ERROR: Missing backup root "%BACKUP_ROOT%"
  exit /b 2
)

set "DB_CONTAINER="
for /f "delims=" %%I in ('docker ps -q --filter "name=^/%PRIMARY_CONTAINER%$" --filter "status=running" 2^>nul') do (
  set "DB_CONTAINER=%PRIMARY_CONTAINER%"
)

if not defined DB_CONTAINER (
  for /f "delims=" %%I in ('docker ps -q --filter "name=^/%FALLBACK_CONTAINER%$" --filter "status=running" 2^>nul') do (
    set "DB_CONTAINER=%FALLBACK_CONTAINER%"
  )
)

if not defined DB_CONTAINER (
  echo [MESH-BACKUP] ERROR: No running MongoDB container found.
  exit /b 3
)

for /f "delims=" %%S in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "STAMP=%%S"
set "OUT_DIR=%BACKUP_ROOT%\%DB_NAME%_%STAMP%"
set "TMP_FILE=%OUT_DIR%\%DB_NAME%_%STAMP%.tmp"
set "FINAL_FILE=%OUT_DIR%\%DB_NAME%_%STAMP%.archive.gz"

mkdir "%OUT_DIR%" >nul 2>&1

if not defined MONGO_DUMP_URI (
  set "MONGO_DUMP_URI=mongodb://127.0.0.1:27017/%DB_NAME%?replicaSet=rs0&directConnection=true"
)

echo [MESH-BACKUP] Container: %DB_CONTAINER%
echo [MESH-BACKUP] Target:    %FINAL_FILE%

docker exec -i "%DB_CONTAINER%" mongodump --uri="%MONGO_DUMP_URI%" --archive --gzip > "%TMP_FILE%"
if errorlevel 1 (
  echo [MESH-BACKUP] ERROR: mongodump failed.
  if exist "%TMP_FILE%" del /q "%TMP_FILE%" >nul 2>&1
  exit /b 4
)

for %%F in ("%TMP_FILE%") do set "SZ=%%~zF"
if not defined SZ set "SZ=0"
if %SZ% leq 0 (
  echo [MESH-BACKUP] ERROR: Archive is 0 bytes.
  del /q "%TMP_FILE%" >nul 2>&1
  exit /b 5
)

move /y "%TMP_FILE%" "%FINAL_FILE%" >nul
echo [MESH-BACKUP] OK: %FINAL_FILE% (%SZ% bytes)
exit /b 0