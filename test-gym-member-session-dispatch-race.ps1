param(
  [string]$PostgresBin = 'C:\Program Files\PostgreSQL\17\bin'
)

$ErrorActionPreference = 'Stop'
$initdb = Join-Path $PostgresBin 'initdb.exe'
$pgCtl = Join-Path $PostgresBin 'pg_ctl.exe'
$psql = Join-Path $PostgresBin 'psql.exe'
foreach ($executable in @($initdb, $pgCtl, $psql)) {
  if (-not (Test-Path -LiteralPath $executable)) { throw "Required local PostgreSQL program is missing: $executable" }
}

$repoRoot = (Resolve-Path $PSScriptRoot).Path
$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ("gym-member-dispatch-race-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot | Out-Null
$dataDir = Join-Path $tempRoot 'data'
$portProbe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$portProbe.Start()
$port = ([System.Net.IPEndPoint]$portProbe.LocalEndpoint).Port
$portProbe.Stop()
$serverStarted = $false
$stageFile = Join-Path $tempRoot 'progress.log'
function Write-Stage([string]$Stage) {
  [IO.File]::AppendAllText($stageFile, "$Stage`r`n")
}

function Invoke-LocalSql([string]$Sql, [switch]$Quiet) {
  $arguments = @('-h', '127.0.0.1', '-p', [string]$port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1')
  if ($Quiet) { $arguments += @('-Atq') }
  $arguments += @('-c', $Sql)
  $output = & $psql @arguments 2>&1
  if ($LASTEXITCODE -ne 0) { throw "Disposable PostgreSQL SQL failed: $($output -join [Environment]::NewLine)" }
  return ($output -join [Environment]::NewLine).Trim()
}

function Start-LocalSqlFile([string]$SqlPath, [string]$Tag) {
  $stdout = Join-Path $tempRoot "$Tag.stdout.log"
  $stderr = Join-Path $tempRoot "$Tag.stderr.log"
  $argumentLine = "-h 127.0.0.1 -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 -A -t -q -f `"$SqlPath`""
  return Start-Process -FilePath $psql -ArgumentList $argumentLine -PassThru -NoNewWindow -RedirectStandardOutput $stdout -RedirectStandardError $stderr
}

function Wait-ForSleepState([string]$ApplicationName) {
  for ($attempt = 0; $attempt -lt 100; $attempt++) {
    $sleeping = Invoke-LocalSql "SELECT count(*) FROM pg_catalog.pg_stat_activity WHERE application_name = '$ApplicationName' AND wait_event = 'PgSleep';" -Quiet
    if ($sleeping -eq '1') { return }
    Start-Sleep -Milliseconds 50
  }
  throw "Race lock-holder did not enter its controlled sleep: $ApplicationName"
}


try {
  & $initdb -D $dataDir -U postgres --auth-local=trust --auth-host=trust --no-instructions | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Local initdb failed with exit code $LASTEXITCODE" }
  # Do not pipe pg_ctl's start output: on Windows the server can inherit that
  # pipe and keep PowerShell waiting even after pg_ctl has started successfully.
  & $pgCtl -D $dataDir -o "-h 127.0.0.1 -p $port" -l (Join-Path $tempRoot 'postgres.log') start
  if ($LASTEXITCODE -ne 0) { throw "Local PostgreSQL start failed with exit code $LASTEXITCODE" }
  $serverStarted = $true
  Write-Stage 'server-started'
  Write-Output 'Disposable PostgreSQL 17 cluster is listening on 127.0.0.1 only.'

  Invoke-LocalSql @'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE SCHEMA gym_management_private;
CREATE TABLE public.gym_members(
  id uuid PRIMARY KEY,
  auth_user_id uuid REFERENCES auth.users(id),
  phone_e164 text NOT NULL,
  status text NOT NULL,
  membership_end date
);
'@ | Out-Null
  Write-Stage 'fixtures-created'
  Write-Output 'Created local-only Supabase prerequisite fixtures.'

  foreach ($migration in @(
    '202612070001_gym_member_sessions.sql',
    '202612070002_gym_member_login_lookup.sql',
    '202612070003_gym_member_session_uncertain_refresh.sql',
    '202612070004_gym_member_session_rotation_ack.sql',
    '202612070005_gym_member_session_dispatch_start.sql',
    '202612070006_gym_member_session_expired_lease_reclaim.sql'
  )) {
    $migrationPath = Join-Path $repoRoot (Join-Path 'supabase/migrations' $migration)
    $output = & $psql -h 127.0.0.1 -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction -f $migrationPath 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Local migration failed ($migration): $($output -join [Environment]::NewLine)" }
    Write-Output "Applied in disposable database: $migration"
    Write-Stage "migration-$migration"
  }

  Invoke-LocalSql @'
INSERT INTO auth.users(id) VALUES ('11111111-1111-4111-8111-111111111111');
INSERT INTO public.gym_members(id, auth_user_id, phone_e164, status, membership_end)
VALUES ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', '+919876543210', 'active', NULL);
'@ | Out-Null
  Write-Stage 'member-fixtures-created'
  Write-Output 'Created isolated Auth/member fixture records.'

  # An expired lease with no dispatch marker can be recovered. The old exact
  # claimant can neither dispatch nor release after the new lease takes over.
  $reclaimDigest = 'c'.PadLeft(64, 'c')
  $reclaimOldLease = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  $reclaimNewLease = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  Invoke-LocalSql "INSERT INTO gym_management_private.gym_member_sessions(session_digest,member_id,auth_user_id,encrypted_token_envelope,created_at,last_used_at,expires_at,token_version) VALUES ('$reclaimDigest','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',decode(repeat('ab',42),'hex'),clock_timestamp()-interval '1 minute',clock_timestamp(),clock_timestamp()+interval '1 day',3); SELECT public.claim_gym_member_session_refresh('$reclaimDigest',3,'$reclaimOldLease',5); UPDATE gym_management_private.gym_member_sessions SET refresh_lease_until=clock_timestamp()-interval '1 second' WHERE session_digest='$reclaimDigest';" | Out-Null
  $reclaimClaimResult = Invoke-LocalSql "SELECT public.claim_gym_member_session_refresh('$reclaimDigest',3,'$reclaimNewLease',20);" -Quiet
  $oldDispatchResult = Invoke-LocalSql "SELECT public.mark_gym_member_session_refresh_dispatched('$reclaimDigest',3,'$reclaimOldLease');" -Quiet
  $oldReleaseResult = Invoke-LocalSql "SELECT public.release_gym_member_session_refresh('$reclaimDigest',3,'$reclaimOldLease');" -Quiet
  $reclaimRowResult = Invoke-LocalSql "SELECT (refresh_lease_id='$reclaimNewLease'::uuid AND refresh_dispatch_lease_id IS NULL)::text FROM gym_management_private.gym_member_sessions WHERE session_digest='$reclaimDigest';" -Quiet
  $reclaimState = "$reclaimClaimResult|$oldDispatchResult|$oldReleaseResult|$reclaimRowResult"
  if ($reclaimState -ne 't|f|f|true') { throw "Expired pre-dispatch reclaim expected true|false|false|true, got: $reclaimState" }
  Write-Output 'PASS expired pre-dispatch lease reclaim: new claimant succeeds; old claimant dispatch and release are rejected.'

  # Even after its deadline, a lease with a durable dispatch marker cannot be
  # reclaimed because Auth may have consumed its single-use refresh token.
  $dispatchedExpiredDigest = 'e'.PadLeft(64, 'e')
  $dispatchedExpiredOldLease = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  $dispatchedExpiredNewLease = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
  Invoke-LocalSql "INSERT INTO gym_management_private.gym_member_sessions(session_digest,member_id,auth_user_id,encrypted_token_envelope,created_at,last_used_at,expires_at,token_version) VALUES ('$dispatchedExpiredDigest','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',decode(repeat('ab',42),'hex'),clock_timestamp()-interval '1 minute',clock_timestamp(),clock_timestamp()+interval '1 day',4); SELECT public.claim_gym_member_session_refresh('$dispatchedExpiredDigest',4,'$dispatchedExpiredOldLease',5); SELECT public.mark_gym_member_session_refresh_dispatched('$dispatchedExpiredDigest',4,'$dispatchedExpiredOldLease'); UPDATE gym_management_private.gym_member_sessions SET refresh_lease_until=clock_timestamp()-interval '1 second' WHERE session_digest='$dispatchedExpiredDigest';" | Out-Null
  $dispatchedExpiredState = Invoke-LocalSql "SELECT public.claim_gym_member_session_refresh('$dispatchedExpiredDigest',4,'$dispatchedExpiredNewLease',20)::text || '|' || (SELECT (refresh_lease_id='$dispatchedExpiredOldLease'::uuid AND refresh_dispatch_lease_id='$dispatchedExpiredOldLease'::uuid)::text FROM gym_management_private.gym_member_sessions WHERE session_digest='$dispatchedExpiredDigest');" -Quiet
  if ($dispatchedExpiredState -ne 'false|true') { throw "Dispatched expired lease must stay unreclaimable, got: $dispatchedExpiredState" }
  Write-Output 'PASS dispatched lease cannot be reclaimed after expiry.'

  # Force two real PostgreSQL sessions to contend on the same expired session
  # row. Reclaim is the sole valid winner; stale dispatch must fail regardless
  # of which waiting statement PostgreSQL schedules first.
  $dispatchReclaimDigest = '1'.PadLeft(64, '1')
  $dispatchReclaimOldLease = '11111111-1111-4111-8111-111111111112'
  $dispatchReclaimNewLease = '22222222-2222-4222-8222-222222222223'
  Invoke-LocalSql "INSERT INTO gym_management_private.gym_member_sessions(session_digest,member_id,auth_user_id,encrypted_token_envelope,created_at,last_used_at,expires_at,token_version) VALUES ('$dispatchReclaimDigest','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',decode(repeat('ab',42),'hex'),clock_timestamp()-interval '1 minute',clock_timestamp(),clock_timestamp()+interval '1 day',5); SELECT public.claim_gym_member_session_refresh('$dispatchReclaimDigest',5,'$dispatchReclaimOldLease',5); UPDATE gym_management_private.gym_member_sessions SET refresh_lease_until=clock_timestamp()-interval '1 second' WHERE session_digest='$dispatchReclaimDigest';" | Out-Null
  $contentionSql = Join-Path $tempRoot 'dispatch-reclaim-lock-holder.sql'
  $concurrentDispatchSql = Join-Path $tempRoot 'dispatch-versus-reclaim-dispatch.sql'
  $concurrentReclaimSql = Join-Path $tempRoot 'dispatch-versus-reclaim-claim.sql'
  [IO.File]::WriteAllText($contentionSql, "SET application_name='dispatch-reclaim-holder'; BEGIN; UPDATE gym_management_private.gym_member_sessions SET last_used_at=last_used_at WHERE session_digest='$dispatchReclaimDigest'; SELECT pg_catalog.pg_sleep(3); COMMIT;", [Text.Encoding]::ASCII)
  [IO.File]::WriteAllText($concurrentDispatchSql, "SET application_name='dispatch-reclaim-dispatch'; SELECT public.mark_gym_member_session_refresh_dispatched('$dispatchReclaimDigest',5,'$dispatchReclaimOldLease');", [Text.Encoding]::ASCII)
  [IO.File]::WriteAllText($concurrentReclaimSql, "SET application_name='dispatch-reclaim-claim'; SELECT public.claim_gym_member_session_refresh('$dispatchReclaimDigest',5,'$dispatchReclaimNewLease',20);", [Text.Encoding]::ASCII)
  $holderProcess = Start-LocalSqlFile $contentionSql 'dispatch-reclaim-holder'
  Wait-ForSleepState 'dispatch-reclaim-holder'
  $dispatchRaceProcess = Start-LocalSqlFile $concurrentDispatchSql 'dispatch-reclaim-dispatch'
  $reclaimRaceProcess = Start-LocalSqlFile $concurrentReclaimSql 'dispatch-reclaim-claim'
  Start-Sleep -Milliseconds 300
  if ($reclaimRaceProcess.HasExited) { throw 'The valid reclaim completed before the lock-holder released the session row.' }
  $holderProcess | Wait-Process -Timeout 15
  $dispatchRaceProcess | Wait-Process -Timeout 15
  $reclaimRaceProcess | Wait-Process -Timeout 15
  $holderError = [IO.File]::ReadAllText((Join-Path $tempRoot 'dispatch-reclaim-holder.stderr.log')).Trim()
  $dispatchError = [IO.File]::ReadAllText((Join-Path $tempRoot 'dispatch-reclaim-dispatch.stderr.log')).Trim()
  $reclaimError = [IO.File]::ReadAllText((Join-Path $tempRoot 'dispatch-reclaim-claim.stderr.log')).Trim()
  if ($holderError -or $dispatchError -or $reclaimError) { throw "Concurrent PostgreSQL statement errors: holder=$holderError dispatch=$dispatchError reclaim=$reclaimError" }
  $dispatchRaceResult = (Get-Content -LiteralPath (Join-Path $tempRoot 'dispatch-reclaim-dispatch.stdout.log') -Raw).Trim()
  $reclaimRaceResult = (Get-Content -LiteralPath (Join-Path $tempRoot 'dispatch-reclaim-claim.stdout.log') -Raw).Trim()
  if ($dispatchRaceResult -notmatch '(?m)^f$' -or $reclaimRaceResult -notmatch '(?m)^t$') { throw "Dispatch-versus-reclaim expected dispatch=false and reclaim=true; got dispatch=$dispatchRaceResult reclaim=$reclaimRaceResult" }
  $dispatchRaceState = Invoke-LocalSql "SELECT (refresh_lease_id='$dispatchReclaimNewLease'::uuid AND refresh_dispatch_lease_id IS NULL)::text FROM gym_management_private.gym_member_sessions WHERE session_digest='$dispatchReclaimDigest';" -Quiet
  if ($dispatchRaceState -ne 'true') { throw "Concurrent reclaim did not leave exactly the new undispatched claim: $dispatchRaceState" }
  Write-Output 'PASS dispatch-versus-reclaim race: reclaim=true; stale dispatch=false; new claim remains the sole winner.'
  # Release wins the row lock. The waiting dispatch RPC must return false, so
  # the app's gate prevents any Auth request. A late uncertain marker is false
  # because no request was sent; ordinary resolution remains valid.
  $releaseFirstDigest = 'a'.PadLeft(64, 'a')
  $releaseFirstLease = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  Invoke-LocalSql "INSERT INTO gym_management_private.gym_member_sessions(session_digest,member_id,auth_user_id,encrypted_token_envelope,created_at,last_used_at,expires_at,token_version) VALUES ('$releaseFirstDigest','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',decode(repeat('ab',42),'hex'),clock_timestamp()-interval '1 minute',clock_timestamp(),clock_timestamp()+interval '1 day',1); SELECT public.claim_gym_member_session_refresh('$releaseFirstDigest',1,'$releaseFirstLease',20);" | Out-Null
  $releaseSql = Join-Path $tempRoot 'release-first.sql'
  $dispatchSql = Join-Path $tempRoot 'dispatch-after-release.sql'
  [IO.File]::WriteAllText($releaseSql, "SET application_name='release-first-holder'; BEGIN; SELECT public.release_gym_member_session_refresh('$releaseFirstDigest',1,'$releaseFirstLease'); SELECT pg_catalog.pg_sleep(1); COMMIT;", [Text.Encoding]::ASCII)
  [IO.File]::WriteAllText($dispatchSql, "SELECT public.mark_gym_member_session_refresh_dispatched('$releaseFirstDigest',1,'$releaseFirstLease');", [Text.Encoding]::ASCII)
  $releaseProcess = Start-LocalSqlFile $releaseSql 'release-first'
  Write-Stage 'release-first-process-started'
  Wait-ForSleepState 'release-first-holder'
  Write-Stage 'release-first-lock-observed'
  $dispatchProcess = Start-LocalSqlFile $dispatchSql 'dispatch-after-release'
  $releaseProcess | Wait-Process -Timeout 15
  $dispatchProcess | Wait-Process -Timeout 15
  $releaseFirstSqlErrors = [IO.File]::ReadAllText((Join-Path $tempRoot 'release-first.stderr.log')).Trim() + [IO.File]::ReadAllText((Join-Path $tempRoot 'dispatch-after-release.stderr.log')).Trim()
  if ($releaseFirstSqlErrors) { throw "Release-first PostgreSQL errors: $releaseFirstSqlErrors" }
  $releaseResult = [IO.File]::ReadAllText((Join-Path $tempRoot 'release-first.stdout.log')).Trim()
  if ($releaseResult -notmatch '(?m)^t$') { throw "Release-first expected release=true; got: $releaseResult" }
  $releaseDispatchResult = (Get-Content -LiteralPath (Join-Path $tempRoot 'dispatch-after-release.stdout.log') -Raw).Trim()
  if ($releaseDispatchResult -notmatch '(?m)^f$') { throw "Release-first expected dispatch=false; got: $releaseDispatchResult" }
  $releaseFirstState = Invoke-LocalSql "SELECT public.mark_gym_member_session_refresh_uncertain('$releaseFirstDigest',1,'$releaseFirstLease')::text || '|' || (SELECT count(*) FROM public.resolve_gym_member_session('$releaseFirstDigest'))::text;" -Quiet
  if ($releaseFirstState -ne 'false|1') { throw "Release-first then uncertainty expected false|1 (no dispatch; still resolvable), got: $releaseFirstState" }
  Write-Output 'PASS release-first: release=true; waiting dispatch=false; no Auth request is allowed; late uncertainty=false; resolution count=1.'

  # Dispatch wins the row lock. Release must recheck the row and fail; the same
  # claimant can then mark uncertainty, and resolution remains denied.
  $dispatchFirstDigest = 'b'.PadLeft(64, 'b')
  $dispatchFirstLease = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  Invoke-LocalSql "INSERT INTO gym_management_private.gym_member_sessions(session_digest,member_id,auth_user_id,encrypted_token_envelope,created_at,last_used_at,expires_at,token_version) VALUES ('$dispatchFirstDigest','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',decode(repeat('ab',42),'hex'),clock_timestamp()-interval '1 minute',clock_timestamp(),clock_timestamp()+interval '1 day',2); SELECT public.claim_gym_member_session_refresh('$dispatchFirstDigest',2,'$dispatchFirstLease',20);" | Out-Null
  $dispatchFirstSql = Join-Path $tempRoot 'dispatch-first.sql'
  $releaseAfterDispatchSql = Join-Path $tempRoot 'release-after-dispatch.sql'
  [IO.File]::WriteAllText($dispatchFirstSql, "SET application_name='dispatch-first-holder'; BEGIN; SELECT public.mark_gym_member_session_refresh_dispatched('$dispatchFirstDigest',2,'$dispatchFirstLease'); SELECT pg_catalog.pg_sleep(1); COMMIT;", [Text.Encoding]::ASCII)
  [IO.File]::WriteAllText($releaseAfterDispatchSql, "SELECT public.release_gym_member_session_refresh('$dispatchFirstDigest',2,'$dispatchFirstLease');", [Text.Encoding]::ASCII)
  $dispatchProcess = Start-LocalSqlFile $dispatchFirstSql 'dispatch-first'
  Wait-ForSleepState 'dispatch-first-holder'
  $releaseProcess = Start-LocalSqlFile $releaseAfterDispatchSql 'release-after-dispatch'
  Write-Stage 'dispatch-first-processes-started'
  $dispatchProcess | Wait-Process -Timeout 15
  $releaseProcess | Wait-Process -Timeout 15
  $dispatchFirstSqlErrors = [IO.File]::ReadAllText((Join-Path $tempRoot 'dispatch-first.stderr.log')).Trim() + [IO.File]::ReadAllText((Join-Path $tempRoot 'release-after-dispatch.stderr.log')).Trim()
  if ($dispatchFirstSqlErrors) { throw "Dispatch-first PostgreSQL errors: $dispatchFirstSqlErrors" }
  $dispatchFirstResult = [IO.File]::ReadAllText((Join-Path $tempRoot 'dispatch-first.stdout.log')).Trim()
  if ($dispatchFirstResult -notmatch '(?m)^t$') { throw "Dispatch-first expected dispatch=true; got: $dispatchFirstResult" }
  $releaseResult = (Get-Content -LiteralPath (Join-Path $tempRoot 'release-after-dispatch.stdout.log') -Raw).Trim()
  if ($releaseResult -notmatch '(?m)^f$') { throw "Dispatch-first expected release=false; got: $releaseResult" }
  $dispatchDenyState = Invoke-LocalSql "SELECT public.mark_gym_member_session_refresh_uncertain('$dispatchFirstDigest',2,'$dispatchFirstLease')::text || '|' || (SELECT count(*) FROM public.resolve_gym_member_session('$dispatchFirstDigest'))::text;" -Quiet
  if ($dispatchDenyState -ne 'true|0') { throw "Dispatch-first uncertainty expected true|0 (denied), got: $dispatchDenyState" }
  Write-Output 'PASS dispatch-first: dispatch=true; waiting release=false; uncertainty=true; resolution count=0.'

  $permissions = Invoke-LocalSql @'
SELECT bool_and(
  p.prosecdef
  AND p.proconfig IS NOT NULL AND pg_catalog.array_length(p.proconfig, 1) = 1 AND pg_catalog.replace(p.proconfig[1], pg_catalog.chr(34), '') = 'search_path='
  AND has_function_privilege('service_role', p.oid, 'EXECUTE')
  AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
  AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
)
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('mark_gym_member_session_refresh_dispatched','mark_gym_member_session_refresh_uncertain','claim_gym_member_session_refresh','rotate_gym_member_session','release_gym_member_session_refresh','confirm_gym_member_session_refresh');
'@ -Quiet
  if ($permissions -ne 't') { throw "RPC security/grant check failed: $permissions" }
  $tableSecurity = Invoke-LocalSql "SELECT c.relrowsecurity AND NOT has_table_privilege('anon','gym_management_private.gym_member_sessions','SELECT') AND NOT has_table_privilege('authenticated','gym_management_private.gym_member_sessions','SELECT') AND NOT has_table_privilege('service_role','gym_management_private.gym_member_sessions','SELECT') FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='gym_management_private' AND c.relname='gym_member_sessions';" -Quiet
  if ($tableSecurity -ne 't') { throw "Session table security check failed: $tableSecurity" }
  Write-Output 'PASS catalog: RLS/direct-access restrictions, SECURITY DEFINER, empty search_path, service_role-only RPC execution.'
  Write-Output "Disposable database validation passed. Temporary files remain at: $tempRoot"
}
finally {
  if ($serverStarted) {
    & $pgCtl -D $dataDir -m fast stop
    if ($LASTEXITCODE -ne 0) { Write-Warning "Disposable PostgreSQL may still be running. Stop it with pg_ctl -D `"$dataDir`" -m fast stop." }
  }
}
