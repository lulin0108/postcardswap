-- Only the three public RPCs are exposed. No user accounts or listing endpoint.
create schema pc_mail;
revoke all on schema pc_mail from public, anon, authenticated;
grant usage on schema pc_mail to anon;

create table pc_mail.letters (
    address text primary key check(address ~ '^[a-f0-9]{64}$'),
    revoke_hash text not null check(revoke_hash ~ '^[a-f0-9]{64}$'),
    ciphertext bytea not null check(octet_length(ciphertext) between 32 and 3145728),
    posted timestamptz not null default now(),
    expires timestamptz not null default now() + interval '30 days'
);
alter table pc_mail.letters enable row level security;
revoke all on table pc_mail.letters from public, anon, authenticated;
create index pc_mail_expiry on pc_mail.letters(expires);
-- Encrypted data is incompressible. Avoid redundant TOAST compression.
alter table pc_mail.letters alter column ciphertext set storage external;

create function pc_mail.post(box_id text, secret_hash text, parcel text)
returns timestamptz language plpgsql volatile strict security definer set search_path = '' as $$
declare
  raw bytea;
  until_at timestamptz;
begin
  if auth.uid() is not null or current_setting('role',true) is distinct from 'anon' then raise insufficient_privilege; end if;
  if box_id !~ '^[a-f0-9]{64}$' or secret_hash !~ '^[a-f0-9]{64}$'
      or octet_length(parcel) not between 44 and 4194304 then raise exception 'invalid parcel'; end if;
  raw := decode(parcel, 'base64');
  perform pg_advisory_xact_lock(219017061,1283);
  if (select count(*) from pc_mail.letters where posted>now()-interval '1 minute') >= 45
     or (select coalesce(sum(octet_length(ciphertext)),0) from pc_mail.letters) + octet_length(raw)>300*1024*1024
     or pg_database_size(current_database())>410*1024*1024 then
      raise exception 'postbox_busy';
  end if;
  insert into pc_mail.letters(address,revoke_hash,ciphertext) values(box_id,secret_hash,raw) returning expires into until_at;
  return until_at;
end;
$$;
create function pc_mail.collect(box_id text) returns text language plpgsql volatile strict security definer set search_path = '' as $$
begin
  if auth.uid() is not null or current_setting('role',true) is distinct from 'anon' then raise insufficient_privilege; end if;
  if box_id !~ '^[a-f0-9]{64}$' then return null; end if;
  return (select replace(encode(ciphertext,'base64'), chr(10),'') from pc_mail.letters where address=box_id and expires>now());
end;
$$;
create function pc_mail.withdraw(box_id text, secret text) returns boolean language plpgsql volatile strict security definer set search_path = '' as $$
begin
  if auth.uid() is not null or current_setting('role',true) is distinct from 'anon' then raise insufficient_privilege; end if;
  if box_id !~ '^[a-f0-9]{64}$' or secret !~ '^[a-f0-9]{64}$' then return false; end if;
  delete from pc_mail.letters where address=box_id and revoke_hash=encode(sha256(convert_to(secret,'UTF8')),'hex');
  return found;
end;
$$;
revoke all on all functions in schema pc_mail from public,anon,authenticated;
grant execute on function pc_mail.post(text,text,text),pc_mail.collect(text),pc_mail.withdraw(text,text) to anon;

create function public.pc_letter_put(box_id text, secret_hash text, parcel text) returns timestamptz
language sql volatile strict security invoker set search_path = '' as $$ select pc_mail.post($1,$2,$3) $$;
create function public.pc_letter_get(box_id text) returns text
language sql volatile strict security invoker set search_path = '' as $$ select pc_mail.collect($1) $$;
create function public.pc_letter_drop(box_id text,secret text) returns boolean
language sql volatile strict security invoker set search_path = '' as $$ select pc_mail.withdraw($1,$2) $$;
revoke all on function public.pc_letter_put(text,text,text),public.pc_letter_get(text),public.pc_letter_drop(text,text) from public,anon,authenticated;
grant execute on function public.pc_letter_put(text,text,text),public.pc_letter_get(text),public.pc_letter_drop(text,text) to anon;
create extension if not exists pg_cron;
select cron.schedule('pc-mail-expiry','14 * * * *', 'delete from pc_mail.letters where expires<=now()');
notify pgrst, 'reload schema';
