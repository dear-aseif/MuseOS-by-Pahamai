-- Balas berkutip: parent_message_id sudah ada sejak skema v1.
-- Migrasi ini menambah indeks dan penjaga bahwa pesan yang dibalas
-- harus berada di kanal yang sama dan belum dihapus.
create index if not exists messages_parent_message_id_idx
  on public.messages (parent_message_id)
  where parent_message_id is not null;

create or replace function public.validate_message_reply_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.parent_message_id is not null then
    if new.parent_message_id = new.id then
      raise exception 'Pesan tidak bisa membalas dirinya sendiri';
    end if;
    if not exists (
      select 1 from public.messages parent
      where parent.id = new.parent_message_id
        and parent.channel_id = new.channel_id
        and parent.deleted_at is null
    ) then
      raise exception 'Pesan yang dibalas tidak ada di kanal ini';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_message_reply_target on public.messages;
create trigger trg_validate_message_reply_target
  before insert or update of parent_message_id, channel_id
  on public.messages
  for each row execute function public.validate_message_reply_target();
