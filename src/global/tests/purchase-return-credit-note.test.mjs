import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../../supabase/migrations/20261129160000_stage2_supplier_credit_notes.sql", import.meta.url), "utf8");
const panel = await readFile(new URL("../../components/global/GlobalPart4Panel.jsx", import.meta.url), "utf8");

test("each positive issued purchase return creates one workspace-scoped supplier credit note", () => {
  assert.match(migration, /unique\(workspace_id,purchase_return_id\)/);
  assert.match(migration, /unique\(workspace_id,credit_note_number\)/);
  assert.match(migration, /supplier_credit_note_id/);
  assert.match(migration, /supplier_credit_note_number/);
  assert.match(migration, /if v_total>0 then/);
  assert.match(migration, /references global\.purchase_returns\(workspace_id,id\)/);
  assert.match(migration, /references global\.suppliers\(workspace_id,id\)/);
});

test("supplier credit notes are read-only for clients and created by the server return transaction", () => {
  assert.match(migration, /revoke insert,update,delete on global\.supplier_credit_notes from anon,authenticated/);
  assert.match(migration, /insert into global\.supplier_credit_notes/);
  assert.match(migration, /supplier_credit_note_number',v_credit_number/);
  assert.match(panel, /A supplier credit note was issued/);
});
