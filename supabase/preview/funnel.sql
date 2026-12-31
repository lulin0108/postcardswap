-- Anonymous, per-draft milestones. No card IDs, letter identifiers, media or text.
create table public.pc_funnel_events (
  day date not null default ((statement_timestamp() at time zone 'Asia/Shanghai')::date),
  visitor uuid not null,
  attempt uuid not null,
  step text not null check(step in
    ('editor','photo','photo_error','note','address','submit','invalid','render_error',
     'local_ok','local_error','link_try','link_ok','link_error','copy_ok','envelope','export_click','invite_save',
     'mail_visit','mail_ready','mail_open','mail_error')),
  seq smallint not null check(seq between 1 and 21),
  check (visitor <> attempt and substr(visitor::text,15,1)='4' and substr(attempt::text,15,1)='4'
    and substr(visitor::text,20,1) in ('8','9','a','b') and substr(attempt::text,20,1) in ('8','9','a','b')),
  primary key(day,visitor,attempt,step)
);
alter table public.pc_funnel_events enable row level security;
revoke all on public.pc_funnel_events from public,anon,authenticated;
grant insert(visitor, attempt, step, seq) on public.pc_funnel_events to anon;
create policy pc_funnel_append on public.pc_funnel_events for insert to anon
with check (
  (select current_setting('request.headers',true))::jsonb->>'origin'='https://lulin0108.github.io'
  and day=(statement_timestamp() at time zone 'Asia/Shanghai')::date
  and visitor not in ('bcf18ad5-74c3-421b-9be6-72da1bd6e938','3a213825-56e3-41e0-8d74-f3548ae490e6')
);
comment on table public.pc_funnel_events is 'Daily random browser and attempt IDs with the order of first milestones only. Reader visits are independent of sender drafts.';

-- Highest completed outcome wins. Retried errors never override later success.
create view public.pc_funnel_attempts with (security_invoker=true) as
with milestone as (
  select day,visitor,attempt,
    bool_or(step='editor') as started,
    bool_or(step='photo') as photo,
    bool_or(step='note') as note,
    bool_or(step='address') as address,
    bool_or(step='submit') as submitted,
    bool_or(step='local_ok') as saved,
    bool_or(step='link_try') as tried,
    bool_or(step='link_ok') as linked,
    bool_or(step='copy_ok') as copied,
    bool_or(step='envelope') as envelope,
    bool_or(step='export_click') as exported,
    bool_or(step='invite_save') as invite_save,
    bool_or(step='mail_visit') as arrived,
    bool_or(step='mail_ready') as fetched,
    bool_or(step='mail_open') as opened,
    bool_or(step='mail_error') as missed,
    bool_or(step='link_error') as link_error,
    bool_or(step='local_error') as local_error,
    bool_or(step='photo_error') as photo_error,
    bool_or(step='invalid') as invalid,
    bool_or(step='render_error') as render_error,
    (array_agg(step order by seq desc,step))[1] as last_step
  from public.pc_funnel_events
  group by day,visitor,attempt
)
select *,case
  when not started then null
  when linked and copied then 12
  when linked and invite_save then 13
  when linked and envelope then 11
  when linked then 10
  when tried and link_error then 9
  when tried then 8
  when saved and exported then 14
  when saved then 7
  when local_error then 6
  when submitted and render_error then 5
  when submitted and invalid and not (photo or note or address) then 4
  when submitted and last_step not in ('photo','note','address','photo_error') then 3
  when photo or note or address then 2
  when photo_error then 1
  else 0
end as stage
from milestone;
revoke all on public.pc_funnel_attempts from public,anon,authenticated;

create view public.pc_funnel_daily with (security_invoker=true) as
select day as "日期",
  count(distinct visitor) filter(where started) as "进入编辑器的浏览器",
  count(*) filter(where started) as "开始制作张数",
  count(*) filter(where started and photo) as "选图成功",
  count(*) filter(where started and note) as "输入留言",
  count(*) filter(where started and address) as "填写称呼或署名",
  count(*) filter(where started and submitted) as "点保存并继续",
  count(*) filter(where started and saved) as "本机保存成功",
  count(*) filter(where started and exported) as "点击导出卡片",
  count(*) filter(where started and tried) as "尝试生成收信码",
  count(*) filter(where started and linked) as "生成收信码成功",
  count(*) filter(where started and envelope) as "打开分享图",
  count(*) filter(where started and invite_save) as "点击保存信封图",
  count(*) filter(where started and copied) as "复制链接成功",
  count(*) filter(where not started and linked) as "其他卡生成收信码",
  count(*) filter(where arrived) as "收信页请求次数",
  count(*) filter(where arrived and fetched) as "取信成功次数",
  count(*) filter(where arrived and opened) as "拆开来信次数",
  count(*) filter(where arrived and missed) as "取信失败次数"
from public.pc_funnel_attempts group by day order by day desc;
revoke all on public.pc_funnel_daily from public,anon,authenticated;

-- Each draft appears once, including an in-progress draft. The browser column is
-- deliberately non-additive, as the same writer can make several different cards.
create view public.pc_funnel_stops with (security_invoker=true) as
with status as (
  select day,visitor,stage,case stage
    when 0 then '打开编辑器，尚无选图或文字记录'
    when 1 then '选图失败，未见成功'
    when 2 then case
      when photo and note then '有图有留言，尚未保存'
      when photo then '已选图，未输入留言'
      when note then '已输入留言，未选图'
      else '只填写了称呼或署名' end
    when 3 then '点了保存，尚无成功记录'
    when 4 then '空卡提示，尚未继续'
    when 5 then '生成图片失败，尚未保存'
    when 6 then '本机保存未确认'
    when 7 then '已存本机，尚未生成收信码'
    when 8 then '请求收信码，尚无结果'
    when 9 then '生成收信码失败，未见成功'
    when 10 then '已生成收信码'
    when 11 then '已生成收信码并打开信封图'
    when 12 then '已生成收信码并复制链接'
    when 13 then '已生成收信码并点击保存信封图'
    when 14 then '已存本机并点击导出，未生成收信码'
  end as outcome
  from public.pc_funnel_attempts where started
)
select day as "日期",outcome as "目前进度",count(*) as "草稿张数",
       count(distinct visitor) as "涉及浏览器",
       round(100.0*count(*)/sum(count(*)) over(partition by day),1) as "占当天草稿百分比"
from status group by day,stage,outcome order by day desc,stage,outcome;
revoke all on public.pc_funnel_stops from public,anon,authenticated;

create view public.pc_funnel_errors with (security_invoker=true) as
select day as "日期", kind as "遇到的问题",count(*) as "发生过的草稿",
  count(*) filter(where recovered) as "同次也有成功记录",count(*) filter(where not recovered) as "未见成功"
from public.pc_funnel_attempts a
cross join lateral (values
  ('选图失败',a.photo_error,a.photo),
  ('空卡提示',a.invalid,a.saved or a.linked),
  ('图片生成失败',a.render_error,a.saved or a.linked),
  ('本机保存未确认',a.local_error,a.saved),
  ('生成收信码失败',a.link_error,a.linked)
) as detail(kind,hit,recovered)
where started and hit group by day,kind order by day desc,kind;
revoke all on public.pc_funnel_errors from public,anon,authenticated;
comment on view public.pc_funnel_daily is '按北京时间。制作和收信分开计数，选图、写字无需固定顺序。每日浏览器数不代表人数。';
comment on view public.pc_funnel_stops is '每个当日新草稿只归一类，包含还在编辑的草稿。涉及浏览器跨行可能重复。';
-- A writer with many drafts counts once, at the most advanced observed outcome.
-- Rank a single real draft per browser. Do not combine a photo in A with a note in B.
create view public.pc_funnel_browsers with (security_invoker=true) as
with ranked as (
  select day,visitor,stage,note,photo,address,
    row_number() over(partition by day,visitor order by
      case stage when 12 then 15 when 13 then 14 when 11 then 13 when 10 then 12
        when 9 then 11 when 8 then 10 when 14 then 9 when 7 then 8
        when 6 then 7 when 5 then 6 when 3 then 5 when 2 then 4
        when 4 then 3 when 1 then 2 else 1 end desc,
      (note and photo) desc,note desc,photo desc,address desc,attempt) as rank_no
  from public.pc_funnel_attempts where started
),points as (
  select day,case
    when stage in (12,13) then '已复制链接或点保存信封'
    when stage in (10,11) then '已生成收信码'
    when stage in (8,9) then '请求收信码，未见成功'
    when stage=14 then '已存本机并点导出'
    when stage=7 then '已存本机，未尝试生成码'
    when stage in (3,5,6) then '尝试保存，尚无成功记录'
    when stage=4 then '空卡提示'
    when stage=1 then '选图失败'
    when photo and note then '有图有留言，尚未保存'
    when note then '已输入留言，未选图'
    when photo then '已选图，未输入留言'
    when address then '只填写了称呼或署名'
    else '仅打开编辑器或未观察到编辑' end as progress
  from ranked where rank_no=1
)
select day as "日期",progress as "当天最远进度",count(*) as "浏览器数",
       round(100.0*count(*)/sum(count(*)) over(partition by day),1) as "占当天写卡浏览器百分比"
from points group by day,progress order by day desc,count(*) desc,progress;
revoke all on public.pc_funnel_browsers from public,anon,authenticated;
comment on view public.pc_funnel_browsers is '每日每浏览器只计一次。取当日新草稿中结果最靠前的一张，不合并多张卡的编辑步骤。';
notify pgrst,'reload schema';
