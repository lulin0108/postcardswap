// Emit a self-contained database smoke test. No credentials or real table reads.
// Use the generated SQL in a disposable transaction in Supabase SQL Editor.
const fs=require('node:fs'), path=require('node:path')
const schema=fs.readFileSync(path.join(__dirname,'../../supabase/migrations/20261231073158_postcard_writing_funnel.sql'),'utf8')
  .replace("notify pgrst,'reload schema';","")
  .replaceAll('public.pc_funnel','pg_temp.pc_funnel')
  .replace('create table pg_temp.pc_funnel_events','create temporary table pc_funnel_events')
  .replaceAll('create view pg_temp.pc_funnel_','create temporary view pc_funnel_')
if(/public\.pc_funnel|^create (?:view|table)|^notify/im.test(schema)) throw Error('Test schema must be temporary')
console.log(`-- Test only, in a temporary schema and a rolled-back transaction.
-- Expected: 1 browser, 15 drafts, 15 successful QR results, no client reads.
begin;
${schema}

insert into pg_temp.pc_funnel_events(visitor,attempt,step,seq)
select '00000000-0000-4000-8000-000000000001'::uuid,a.attempt,st.step,st.seq
from (select gen_random_uuid() as attempt from generate_series(1,15)) a
cross join unnest(array['editor','note','photo','submit','local_ok','link_try','link_error','link_ok','copy_ok']) with ordinality as st(step,seq);
select (select count(*) from pg_temp.pc_funnel_events) as n,
 (select json_agg(d) from pg_temp.pc_funnel_daily d) as daily,
 (select json_agg(b) from pg_temp.pc_funnel_browsers b) as browsers,
 (select sum("草稿张数") from pg_temp.pc_funnel_stops) as drafts,
 has_column_privilege('anon','pg_temp.pc_funnel_events','visitor','insert') as insert_ok,
 has_table_privilege('anon','pg_temp.pc_funnel_events','select') as can_read,
 has_table_privilege('anon','pg_temp.pc_funnel_daily','select') as can_read_totals;
rollback;
`)
