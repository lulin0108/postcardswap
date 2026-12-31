create table public.pc_events (
 day date not null default ((statement_timestamp() at time zone 'Asia/Shanghai')::date),
 visitor uuid not null,
 step text not null check (step in ('visit','open','write','save')),
 primary key (day,visitor,step)
);
alter table public.pc_events enable row level security;
revoke all on table public.pc_events from public,anon,authenticated;
grant insert (visitor,step) on table public.pc_events to anon;
create policy pc_write_only on public.pc_events for insert to anon
with check (
 (select current_setting('request.headers',true)::jsonb->>'origin') = 'https://lulin0108.github.io'
 and day = ((statement_timestamp() at time zone 'Asia/Shanghai')::date)
 and substr(visitor::text,15,1)='4'
 and substr(visitor::text,20,1) in ('8','9','a','b')
 and step in ('visit','open','write','save')
);
comment on table public.pc_events is 'Only a random browser ID renewed each Beijing day, a day and one of four postcard actions. No names, media, notes, URLs, or user account fields.';
create view public.pc_daily with (security_invoker = true) as
with c as (
 select day,
 count(*) filter(where step='visit') as v,
 count(*) filter(where step='open') as o,
 count(*) filter(where step='write') as w,
 count(*) filter(where step='save') as s
 from public.pc_events
 where visitor not in ('bcf18ad5-74c3-421b-9be6-72da1bd6e938','3a213825-56e3-41e0-8d74-f3548ae490e6')
 group by day
), t as (select (now() at time zone 'Asia/Shanghai')::date as today)
select t.today-i as "日期",coalesce(c.v,0) as "打开网站",coalesce(c.o,0) as "拆开欢迎信",coalesce(c.w,0) as "开始制作",coalesce(c.s,0) as "点击保存"
from t cross join lateral generate_series(0,greatest(0,t.today-date '2026-12-31')) as g(i)
left join c on c.day=t.today-i order by 1 desc;
revoke all on table public.pc_daily from public,anon,authenticated;
comment on view public.pc_daily is '明信片星球 · 北京时间每日浏览器去重。点击保存不等于成功下载。';
