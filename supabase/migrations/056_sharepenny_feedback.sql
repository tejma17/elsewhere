-- Voluntary SharePenny feedback. No public table/RPC access and no expense data.
begin;
create table sharepenny_usage_private.feedback (
 id uuid primary key default gen_random_uuid(),
 actor text not null,
 submission uuid not null,
 uid text check(length(uid) between 1 and 128),
 name text not null default '' check(length(name)<=160),
 email text not null default '' check(length(email)<=320),
 kind text not null check(kind in ('feedback','suggestion','problem')),
 rating smallint check(rating between 1 and 5),
 message text not null default '' check(length(message)<=2000),
 status text not null default 'new' check(status in ('new','reviewed','resolved')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(actor,submission),
 check(rating is not null or length(btrim(message))>0)
);
create index sp_feedback_created on sharepenny_usage_private.feedback(created_at desc,id);
create index sp_feedback_actor on sharepenny_usage_private.feedback(actor,created_at);
alter table sharepenny_usage_private.feedback enable row level security;
revoke all on sharepenny_usage_private.feedback from public,anon,authenticated;

create function public.sp_feedback_store(p_action text,p_identity text default '',p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text; old sharepenny_usage_private.feedback; record_id uuid; rows jsonb; totals jsonb;
 k text:=coalesce(p_data->>'kind','all'); s text:=coalesce(p_data->>'status','all');
 q text:=left(coalesce(p_data->>'search',''),120); off integer:=coalesce((p_data->>'offset')::integer,0); total bigint;
begin
 if p_action='submit' then
  if length(p_identity) not between 1 and 200 or k not in ('feedback','suggestion','problem') or length(coalesce(p_data->>'message',''))>2000
    or (p_data->>'rating' is not null and (p_data->>'rating')::integer not between 1 and 5)
    or (p_data->>'rating' is null and length(btrim(coalesce(p_data->>'message','')))=0) then raise exception 'Use valid feedback.';end if;
  a:=sharepenny_usage_private.key(p_identity);
  perform pg_advisory_xact_lock(hashtextextended('sp-feedback:'||a,0));
  select * into old from sharepenny_usage_private.feedback where actor=a and submission=(p_data->>'id')::uuid;
  if found then
   if old.kind<>k or old.rating is distinct from (p_data->>'rating')::smallint or old.message<>coalesce(p_data->>'message','') then raise exception 'Submission identifier already used.';end if;
   return jsonb_build_object('saved',true,'id',old.id);
  end if;
  if (select count(*) from sharepenny_usage_private.feedback where actor=a and created_at>now()-interval '1 day')>=10 then return '{"limited":true}';end if;
  insert into sharepenny_usage_private.feedback(actor,submission,uid,name,email,kind,rating,message)
   values(a,(p_data->>'id')::uuid,nullif(p_data->>'uid',''),left(coalesce(p_data->>'name',''),160),left(coalesce(p_data->>'email',''),320),k,(p_data->>'rating')::smallint,coalesce(p_data->>'message','')) returning id into record_id;
  return jsonb_build_object('saved',true,'id',record_id);
 elsif p_action='update' then
  if s not in ('new','reviewed','resolved') then raise exception 'Use a feedback status.';end if;
  update sharepenny_usage_private.feedback set status=s,updated_at=now() where id=(p_data->>'id')::uuid returning id into record_id;
  return jsonb_build_object('saved',record_id is not null);
 elsif p_action='list' then
  if k not in ('all','feedback','suggestion','problem') or s not in ('all','new','reviewed','resolved') or off<0 or off>100000 then raise exception 'Use supported feedback filters.';end if;
  select count(*) into total from sharepenny_usage_private.feedback f where (k='all' or f.kind=k) and (s='all' or f.status=s) and (q='' or strpos(lower(f.name||' '||f.email||' '||f.message),lower(q))>0);
  select coalesce(jsonb_agg(to_jsonb(f) order by f.created_at desc,f.id),'[]') into rows from
   (select id,uid,name,email,kind,rating,message,status,created_at,updated_at from sharepenny_usage_private.feedback f
    where (k='all' or f.kind=k) and (s='all' or f.status=s) and (q='' or strpos(lower(f.name||' '||f.email||' '||f.message),lower(q))>0)
    order by f.created_at desc,f.id limit 30 offset off) f;
  select jsonb_build_object('total',count(*),'new',count(*) filter(where status='new'),'problems',count(*) filter(where kind='problem'),'suggestions',count(*) filter(where kind='suggestion'),'rated',count(rating),'average',round(avg(rating),2),
   'stars',jsonb_build_array(count(*) filter(where rating=1),count(*) filter(where rating=2),count(*) filter(where rating=3),count(*) filter(where rating=4),count(*) filter(where rating=5))) into totals from sharepenny_usage_private.feedback;
  return jsonb_build_object('rows',rows,'total',total,'offset',off,'limit',30,'summary',totals);
 end if;
 raise exception 'Unsupported feedback action.';
end $$;
revoke all on function public.sp_feedback_store(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sp_feedback_store(text,text,jsonb) to service_role;
commit;
