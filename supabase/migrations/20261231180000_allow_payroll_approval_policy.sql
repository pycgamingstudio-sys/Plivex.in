-- HR requests a payroll.finalize policy before creating an approval request.
-- Preserve every existing action and the independent reviewer requirement.
set local lock_timeout = '5s';
alter table public.workspace_approval_policies
  drop constraint workspace_approval_policies_action_type_check,
  add constraint workspace_approval_policies_action_type_check
  check (action_type in (
    'expense.create', 'expense.update', 'invoice.issue', 'invoice.payment.record',
    'journal.post', 'bank.credit.allocate', 'bank.debit.allocate', 'contract.send',
    'payroll.finalize'
  ));
