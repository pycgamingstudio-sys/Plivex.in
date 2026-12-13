"""Build the approved owner-pilot transaction. Database access stays in the caller."""

import hashlib
import re
import sys
from pathlib import Path

VERSIONS = (
    "20261128130002", "20261130270000", "20261206093328",
    "20261212050430", "20261212113000", "20261212113100",
    "20261212113200", "20261212113300", "20261212113400",
    "20261213083124", "20261213122500",
)

# These jobs are new to the production ledger. Keep them inactive until the
# broader release. The Nova reply cleanup only accesses the new queue.
PAUSED_JOBS = (
    "plivex-workspace-webhook-sweep",
    "plivex-workspace-scheduled-automation-sweep",
    "plivex-workspace-automation-sweep",
    "plivex-workspace-automation-escalations",
    "plivex-main-workspace-approval-escalation",
    "plivex-main-workspace-approval-expiry",
    "plivex-business-task-invoice-followups",
)
CLEANUP = "nova-wa-clear-expired-reply-payloads"


def quoted(value):
    return "'" + value.replace("'", "''") + "'"


def build(ledger, paths):
    if tuple(path.name.split("_", 1)[0] for path in paths) != VERSIONS:
        raise ValueError("The migration selection differs from the approved 11 files.")
    sql = [
        "BEGIN;",
        "SET LOCAL lock_timeout = '5s';",
        "SET LOCAL statement_timeout = '90s';",
        "SET LOCAL standard_conforming_strings = on;",
        "LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE;",
        "LOCK TABLE public.workspace_approval_requests IN SHARE ROW EXCLUSIVE MODE;",
        f"""
DO $pilot_preflight$
BEGIN
  IF (SELECT encode(sha256(convert_to(
           string_agg(version || '|' || coalesce(name, ''), E'\\n' ORDER BY version)
             || E'\\n', 'UTF8')), 'hex')
      FROM supabase_migrations.schema_migrations)
       IS DISTINCT FROM {quoted(hashlib.sha256(ledger.read_bytes()).hexdigest())} THEN
    RAISE EXCEPTION 'Production migration ledger changed after the verified backup' USING ERRCODE='PT101';
  END IF;
  IF EXISTS(SELECT 1 FROM public.workspace_approval_requests)
     OR to_regclass('public.workspace_documents') IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy approval or document rows require review' USING ERRCODE='PT102';
  END IF;
  IF EXISTS(SELECT 1 FROM cron.job WHERE jobname IN ({", ".join(map(quoted, (*PAUSED_JOBS, CLEANUP)))})) THEN
    RAISE EXCEPTION 'A pilot scheduler name already exists' USING ERRCODE='PT103';
  END IF;
END
$pilot_preflight$;
""",
    ]
    for path in paths:
        version, name = path.stem.split("_", 1)
        raw = path.read_text().strip()
        opens = list(re.finditer(r"(?im)^begin;[ \t]*$", raw))
        closes = list(re.finditer(r"(?im)^commit;[ \t]*$", raw))
        if len(opens) != 1 or len(closes) != 1 or closes[0].end() != len(raw):
            raise ValueError(f"Unexpected transaction boundaries in {path.name}.")
        if not all(not line.strip() or line.lstrip().startswith("--") for line in raw[:opens[0].start()].splitlines()):
            raise ValueError(f"Unexpected SQL before transaction in {path.name}.")
        body = raw[opens[0].end():closes[0].start()]
        sql.extend([
            f"\\echo Applying {version}",
            body,
            "INSERT INTO supabase_migrations.schema_migrations(version, name, statements)"
            f" VALUES ({quoted(version)}, {quoted(name)}, ARRAY[{quoted(raw)}]);",
        ])
    sql.append(f"""
SELECT cron.alter_job(jobid, active := false)
FROM cron.job WHERE jobname IN ({", ".join(map(quoted, PAUSED_JOBS))});
DO $pilot_postflight$
BEGIN
  IF (SELECT count(*) FROM cron.job WHERE NOT active AND
      jobname IN ({", ".join(map(quoted, PAUSED_JOBS))})) <> {len(PAUSED_JOBS)} THEN
    RAISE EXCEPTION 'Could not hold the unrelated scheduler jobs' USING ERRCODE='PT104';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.nova_wa_links'::regclass AND relrowsecurity)
     OR has_table_privilege('authenticated','public.nova_wa_links','select')
     OR has_function_privilege('authenticated','public.main_workspace_wa_entitled(text)','execute') THEN
    RAISE EXCEPTION 'Owner pilot access checks failed' USING ERRCODE='PT105';
  END IF;
END
$pilot_postflight$;
COMMIT;
""")
    return "\n".join(sql)


if __name__ == "__main__":
    ledger_path, list_path = map(Path, sys.argv[1:])
    print(build(ledger_path, [Path(line) for line in list_path.read_text().splitlines()]))
