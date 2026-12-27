# Statement import checks

Use a disposable workspace with a linked bank account. Open Bank accounting at 360 px.
Select a CSV with a single credit. Check the preview. Reverse start and end dates and confirm import stops before upload.
Choose a file larger than 5 MB. Confirm the picker clears and import is disabled. Choose a valid file with a different amount. Verify only the new rows appear.
With isolated storage enabled, confirm a failed upload preserves the selection for retry and a successful import clears it. Reload and reconcile exactly once. Storage verification is pending.

Run node --test src/global/tests/bank-statement-form.test.mjs for markup checks.
