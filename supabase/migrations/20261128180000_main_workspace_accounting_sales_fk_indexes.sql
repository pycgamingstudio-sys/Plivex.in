-- Cover frequently joined and referenced Main Workspace accounting/sales foreign keys.
begin;
create index if not exists journal_entries_created_by_idx on public.journal_entries(created_by);
create index if not exists journal_entries_posted_by_idx on public.journal_entries(posted_by) where posted_by is not null;
create index if not exists journal_entry_lines_account_id_idx on public.journal_entry_lines(account_id);
create index if not exists sales_orders_client_id_idx on public.sales_orders(client_id) where client_id is not null;
create index if not exists sales_orders_created_by_idx on public.sales_orders(created_by);
create index if not exists sales_order_items_stock_id_idx on public.sales_order_items(stock_id) where stock_id is not null;
create index if not exists delivery_challans_created_by_idx on public.delivery_challans(created_by);
create index if not exists delivery_challans_order_idx on public.delivery_challans(workspace_id,sales_order_id);
create index if not exists delivery_challan_items_order_item_idx on public.delivery_challan_items(workspace_id,sales_order_item_id);
create index if not exists delivery_challan_items_stock_id_idx on public.delivery_challan_items(stock_id) where stock_id is not null;
commit;
