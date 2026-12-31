alter policy pc_write_only on public.pc_events with check (
 (select current_setting('request.headers', true))::jsonb->>'origin' = 'https://lulin0108.github.io'
 and day = ((statement_timestamp() at time zone 'Asia/Shanghai')::date)
 and substr(visitor::text,15,1)='4'
 and substr(visitor::text,20,1) in ('8','9','a','b')
 and step in ('visit','open','write','save')
);
