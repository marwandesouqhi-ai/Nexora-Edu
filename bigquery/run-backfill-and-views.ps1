# Backfill existing Firestore documents into BigQuery, then create the schema views.
# Prerequisite: Application Default Credentials, e.g.  gcloud auth application-default login
#   (or $env:GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account key with
#    Cloud Datastore User + BigQuery Data Editor + BigQuery User).
# Run AFTER the bq-* extension instances are ACTIVE, so writes made during the import are not lost.
# The import reads every document once (Firestore reads are billed) and streams it to BigQuery.
# Re-running the backfill appends the same documents to the changelog again; use -SkipBackfill
# to (re)create only the schema views.

param([switch]$SkipBackfill)

$ErrorActionPreference = 'Stop'
$Project  = 'gen-lang-client-0125290990'
$Database = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633'
$Dataset  = 'firestore_export'
$Location = 'europe-west2'
$Collections = 'students','subscriptions','attendance','exam_results','teacher_workspaces','users','workspace_summaries','platform_payments','support_tickets'

# The schema-views script treats -f as a glob: it needs a relative path with forward slashes.
Set-Location (Split-Path $PSScriptRoot -Parent)

if (-not $env:GOOGLE_APPLICATION_CREDENTIALS -and -not (Test-Path "$env:APPDATA\gcloud\application_default_credentials.json")) {
  throw 'No Application Default Credentials found. See the prerequisite at the top of this file.'
}

if (-not $SkipBackfill) {
  foreach ($c in $Collections) {
    Write-Host "=== Backfill: $c ===" -ForegroundColor Cyan
    npx --yes @firebaseextensions/fs-bq-import-collection --non-interactive `
      -P $Project -B $Project -q false -s $c -d $Dataset -t $c -l $Location `
      --firestore-instance-id $Database -b 300 -m false -u false `
      --failed-batch-output "bigquery/failed-batches-$c.json"
    if ($LASTEXITCODE -ne 0) { throw "Backfill failed for $c" }
  }
}

foreach ($c in $Collections) {
  Write-Host "=== Schema view: $c ===" -ForegroundColor Cyan
  # The tool exits 0 even when it finds no schema file, so check its output too.
  $out = npx --yes @firebaseextensions/fs-bq-schema-views --non-interactive `
    -P $Project -B $Project -d $Dataset -t $c -f "bigquery/schemas/$c.json" 2>&1 | Out-String
  Write-Host $out
  if ($LASTEXITCODE -ne 0 -or $out -match 'No schema files found|"code":\s*4\d\d') { throw "Schema view failed for $c" }
}
