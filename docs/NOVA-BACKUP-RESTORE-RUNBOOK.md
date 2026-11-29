# Nova / Plivex backup, restore and rollback runbook

This runbook defines a safe recovery procedure. It does not claim that a production restore drill has been completed.

## Recovery principles

1. Never test restore by overwriting the live production project.
2. Restore a backup into a separate disposable Supabase project first.
3. Do not apply a destructive migration or deploy a new Edge Function until its rollback path is recorded.
4. Prefer forward-fix migrations for production data. A schema rollback must not silently discard data written after deployment.
5. Preserve the current deployed Edge Function source/version and frontend release identifier before a rollout.

## Before a release

- Confirm Supabase's configured backup / point-in-time recovery entitlement and retention window in the project dashboard. Do not assume a backup exists merely because the project is paid or healthy.
- Record the latest successful backup timestamp and the earliest recoverable timestamp.
- Export the current migration list and record the Git commit SHA being released.
- Record deployed Edge Function versions and the current Cloudflare Pages production deployment.
- Verify that required secrets are configured in Supabase, not in the frontend bundle or Git repository.
- Identify the owner for the release and the person authorized to approve recovery.

## Restore drill (isolated project only)

1. Create or select a disposable Supabase project with no production customer data.
2. Restore the selected backup into that isolated project using the Supabase dashboard's supported restore workflow.
3. Compare the restored migration history with the recorded migration list.
4. Run schema smoke checks for Auth, workspace membership, invoice/expense records, inventory, purchase orders, tax-rule metadata and Nova's private metric/rate-limit tables.
5. Run the repository's isolated migration replay and Global foundation tests.
6. Exercise a read-only Nova request and a confirmed write against synthetic records in the disposable project.
7. Verify RLS and service-role-only grants again after restore.
8. Record restore start/end time, backup timestamp, migration SHA, test results and any data-loss window.
9. Destroy the disposable project only after evidence is retained and the drill is signed off.

## Rollback decision

- Frontend-only regression: roll Cloudflare Pages back to the last known-good deployment.
- Edge Function regression: redeploy the last known-good function source and verify its version and authenticated health checks.
- Additive schema regression: deploy a reviewed forward-fix migration where possible.
- Destructive schema/data regression: stop writes, preserve evidence, and obtain owner approval before any recovery action. A point-in-time restore replaces project state and can discard writes after the restore point; it is not an ordinary rollback button.

## Nova-specific recovery acceptance

- The restored project can authenticate an owner and a non-owner member.
- A member cannot read another workspace's data.
- Nova's confirmation endpoint rejects unauthorized roles and unsupported action types.
- A confirmed write is idempotent and appears exactly once after refresh.
- Metric and rate-limit tables remain inaccessible to anon/authenticated roles.
- A failed or interrupted model stream does not cause a second provider call after visible output.

## Evidence still required

A maintainer must attach the backup retention configuration, backup timestamp, isolated restore log, migration replay output, RLS/grant audit and the signed restore-drill result before marking the backup/restore/rollback roadmap item fully verified. No production restore was initiated as part of this PR.
