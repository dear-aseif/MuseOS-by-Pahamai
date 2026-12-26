-- MuseOS Task 45: Pemberitahuan tugas selesai untuk Owner (lonceng + push HP)
-- Melonggarkan check constraint kolom kind pada public.urgent_notifications
-- agar menerima 'task_completed' di samping 'urgent_assigned' dan 'marked_urgent'.
-- Tidak mengubah baris lama, RLS, trigger guard, maupun indeks yang sudah ada.

do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_attribute a on a.attrelid = t.oid and a.attnum = any(c.conkey)
    where n.nspname = 'public'
      and t.relname = 'urgent_notifications'
      and c.contype = 'c'
      and a.attname = 'kind'
  loop
    execute format(
      'alter table public.urgent_notifications drop constraint if exists %I',
      v_constraint_name
    );
  end loop;

  alter table public.urgent_notifications
    add constraint urgent_notifications_kind_check
    check (kind in ('urgent_assigned', 'marked_urgent', 'task_completed'));
end
$$;
