-- Fastest Finger V2: additive migration. Run in Supabase SQL Editor.
-- Leaves V1 tables and policies untouched.
begin;
create schema if not exists ffv2;
revoke all on schema ffv2 from public, anon, authenticated;
create table if not exists ffv2.quizzes(
 id uuid primary key default gen_random_uuid(),
 title text not null check (length(title) between 1 and 100),
 questions jsonb not null default '[]' check(jsonb_typeof(questions)='array'),
 updated_at timestamptz not null default now()
);
create table if not exists ffv2.admin_sessions(token uuid primary key default gen_random_uuid(), expires_at timestamptz not null default now()+interval '8 hours');
create table if not exists ffv2.login_guard(id int primary key check(id=1), window_start timestamptz not null default now(), failures int not null default 0);
insert into ffv2.login_guard(id) values(1) on conflict do nothing;
create table if not exists ffv2.rooms(
 code text primary key check(code ~ '^[A-Z0-9]{5}$'),
 host_token uuid not null default gen_random_uuid(),
 display_token uuid not null default gen_random_uuid(),
 title text not null, questions jsonb not null,
 idx int not null default -1,
 phase text not null default 'ready' check(phase in ('ready','live','answering','exhausted','correct','revealed','skipped','finished')),
 active uuid, deadline timestamptz, stopped_seconds int,
 blocked uuid[] not null default '{}',
 revision bigint not null default 0, attempt bigint not null default 0,
 event text not null default 'created', settings jsonb not null default '{"audio":"tv","volume":80}',
 created_at timestamptz not null default now()
);
create table if not exists ffv2.players(
 id uuid primary key default gen_random_uuid(), token uuid not null unique default gen_random_uuid(),
 room_code text not null references ffv2.rooms(code) on delete cascade,
 name text not null check(length(name) between 1 and 24), photo text, points int not null default 0,
 created_at timestamptz not null default now()
);
create index if not exists ffv2_players_room_idx on ffv2.players(room_code);
create table if not exists ffv2.attempts(
 room_code text not null references ffv2.rooms(code) on delete cascade, question_idx int not null,
 attempt bigint not null, player_id uuid not null references ffv2.players(id),
 started_at timestamptz not null default now(), result text, primary key(room_code,attempt)
);
create table if not exists ffv2.awards(
 room_code text not null references ffv2.rooms(code) on delete cascade,
 question_idx int not null, player_id uuid not null references ffv2.players(id),
 points int not null, primary key(room_code,question_idx)
);
-- Only non-sensitive revision notifications are exposed to Realtime.
create table if not exists public.ffv2_signals(code text primary key, revision bigint not null);
alter table public.ffv2_signals enable row level security;
revoke all on public.ffv2_signals from public, anon, authenticated;
grant select on public.ffv2_signals to anon, authenticated;
drop policy if exists ffv2_signal_read on public.ffv2_signals;
create policy ffv2_signal_read on public.ffv2_signals for select to anon,authenticated using(true);
do $$ begin
 alter publication supabase_realtime add table public.ffv2_signals;
exception when duplicate_object then null; when undefined_object then null; end $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('ffv2-media','ffv2-media',false,2097152,array['image/jpeg','image/png','image/webp'])
 on conflict(id) do update set public=false,file_size_limit=2097152,allowed_mime_types=excluded.allowed_mime_types;
-- No anon/authenticated policies for this private bucket. The Vercel server signs only authorized assets.
create or replace function ffv2.touch(c text, ev text) returns void
 language plpgsql set search_path=pg_catalog,ffv2 as $$
declare rev bigint;
begin
 update ffv2.rooms set revision=revision+1,event=ev where code=c returning revision into rev;
 insert into public.ffv2_signals(code,revision) values(c,rev)
 on conflict(code) do update set revision=excluded.revision;
end $$;
create or replace function ffv2.admin_ok(t text) returns boolean
 language sql stable set search_path=pg_catalog,ffv2 as $$
 select exists(select 1 from ffv2.admin_sessions where token::text=t and expires_at>now())
$$;
-- All game transitions lock the room row; only the trusted Vercel function can execute this RPC.
create or replace function public.ffv2_call(act text, p jsonb default '{}'::jsonb) returns jsonb
 language plpgsql security invoker set search_path=pg_catalog,ffv2 as $$
declare
 c text:=upper(trim(coalesce(p->>'code',''))); t text:=coalesce(p->>'token','');
 r ffv2.rooms%rowtype; pl ffv2.players%rowtype; qq ffv2.quizzes%rowtype;
 guard ffv2.login_guard%rowtype; q jsonb; qs jsonb; roster jsonb; out jsonb;
 role_name text; ev text; pts int; k uuid; remaining int; nm text;
begin
 if act='login' then
  select * into guard from ffv2.login_guard where id=1 for update;
  if guard.window_start < now()-interval '1 minute' then
   update ffv2.login_guard set window_start=now(),failures=0 where id=1; guard.failures:=0;
  end if;
  if guard.failures>=6 then return jsonb_build_object('error','Too many PIN attempts. Wait one minute.'); end if;
  if p->>'valid' is distinct from 'true' then
   update ffv2.login_guard set failures=failures+1 where id=1;
   return jsonb_build_object('error','Incorrect Admin PIN.');
  end if;
  update ffv2.login_guard set failures=0 where id=1;
  delete from ffv2.admin_sessions where expires_at<=now();
  insert into ffv2.admin_sessions default values returning token into k;
  return jsonb_build_object('token',k);
 end if;
 if act='catalog' then
  return jsonb_build_object('quizzes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'count',jsonb_array_length(questions)) order by title) from ffv2.quizzes),'[]'));
 end if;
 if act in ('admin_check','library','save_quiz','delete_quiz','logout') then
  if not ffv2.admin_ok(t) then return jsonb_build_object('error','Admin session expired. Enter the PIN again.'); end if;
  if act='admin_check' then return jsonb_build_object('ok',true); end if;
  if act='logout' then delete from ffv2.admin_sessions where token::text=t; return jsonb_build_object('ok',true); end if;
  if act='library' then return jsonb_build_object('quizzes',coalesce((select jsonb_agg(to_jsonb(a) order by title) from ffv2.quizzes a),'[]')); end if;
  if act='delete_quiz' then delete from ffv2.quizzes where id::text=p->>'id'; return jsonb_build_object('ok',true); end if;
  nm:=trim(coalesce(p->>'title','')); qs:=p->'questions';
  if length(nm) not between 1 and 100 or jsonb_typeof(qs) is distinct from 'array' or jsonb_array_length(qs)>100 then raise exception 'Invalid questionnaire'; end if;
  for q in select value from jsonb_array_elements(qs) loop
   if coalesce(q->>'question_type','') not in ('text','image','both') or coalesce(q->>'answer_type','') not in ('text','image','both')
    or (q->>'question_type' in ('text','both') and length(trim(coalesce(q->>'question_text',''))) not between 1 and 2000)
    or (q->>'answer_type' in ('text','both') and length(trim(coalesce(q->>'answer_text',''))) not between 1 and 2000)
    or (q->>'question_type' in ('image','both') and coalesce(q->>'question_image','') !~ '^questions/[0-9a-f-]{36}\.(jpg|png|webp)$')
    or (q->>'answer_type' in ('image','both') and coalesce(q->>'answer_image','') !~ '^questions/[0-9a-f-]{36}\.(jpg|png|webp)$')
    or coalesce((q->>'seconds')::int,0) not between 1 and 300 or coalesce((q->>'points')::int,0) not between 1 and 1000
   then raise exception 'Invalid question: provide content, time 1–300 and points 1–1000'; end if;
  end loop;
  if coalesce(p->>'id','')='' then insert into ffv2.quizzes(title,questions) values(nm,qs) returning id into k;
  else
   update ffv2.quizzes set title=nm,questions=qs,updated_at=now()
    where id::text=p->>'id' and updated_at::text=(p->>'updated_at')::timestamptz::text returning id into k;
   if k is null then raise exception 'Questionnaire changed. Reload before editing.'; end if;
  end if;
  return jsonb_build_object('id',k);
 end if;
 if act='create' then
  select * into qq from ffv2.quizzes where id::text=p->>'quiz_id';
  if not found or jsonb_array_length(qq.questions)=0 then raise exception 'Select a questionnaire containing questions.'; end if;
  qs:=qq.questions;
  if p->>'order'='random' then select jsonb_agg(value order by random()) into qs from jsonb_array_elements(qs); end if;
  loop
   c:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,5));
   begin
    insert into ffv2.rooms(code,title,questions,settings) values(c,qq.title,qs,jsonb_build_object('audio',case when p->>'sound'='false' then 'mute' else 'tv' end,'volume',80)) returning * into r;
    exit;
   exception when unique_violation then null; end;
  end loop;
  perform ffv2.touch(c,'created');
  return jsonb_build_object('code',c,'token',r.host_token,'display_token',r.display_token);
 end if;
 if act='lookup' then return jsonb_build_object('exists',exists(select 1 from ffv2.rooms where code=c)); end if;
 select * into r from ffv2.rooms where code=c for update;
 if not found then raise exception 'Quiz room not found.'; end if;
 if act='join' then
  if r.phase='finished' then raise exception 'Game has already finished.'; end if;
  nm:=trim(coalesce(p->>'name',''));
  if length(nm) not between 1 and 24 then raise exception 'Enter a name between 1 and 24 characters.'; end if;
  if (select count(*) from ffv2.players where room_code=c)>=10 then raise exception 'Room is full (10 players).'; end if;
  insert into ffv2.players(room_code,name) values(c,nm) returning * into pl;
  perform ffv2.touch(c,'join');
  return jsonb_build_object('code',c,'token',pl.token,'player_id',pl.id);
 end if;
 if t=r.host_token::text then role_name:='host';
 elsif t=r.display_token::text then role_name:='display';
 else
  select * into pl from ffv2.players where room_code=c and token::text=t;
  if found then role_name:='player'; else raise exception 'Invalid room session. Join again or use the original host/display link.'; end if;
 end if;
 if act='photo_check' then
  if role_name<>'player' then raise exception 'Player required'; end if;
  return jsonb_build_object('id',pl.id);
 end if;
 if act='photo' then
  if role_name<>'player' or coalesce(p->>'path','') !~ ('^players/'||pl.id::text||'/[0-9a-f-]{36}\.(jpg|png|webp)$') then raise exception 'Invalid player photo'; end if;
  update ffv2.players set photo=p->>'path' where id=pl.id;
  perform ffv2.touch(c,'photo');
 elsif act='buzz' then
  if role_name<>'player' then raise exception 'Player required'; end if;
  if r.phase<>'live' or pl.id=any(r.blocked) or ((p->>'idx')::int is distinct from r.idx or (p->>'attempt')::bigint is distinct from r.attempt) then
   -- A rejected attempt is harmless; return authoritative state below.
   null;
  else
   q:=r.questions->r.idx;
   update ffv2.rooms set phase='answering', active=pl.id, deadline=clock_timestamp()+make_interval(secs=>(q->>'seconds')::int), stopped_seconds=null,attempt=attempt+1 where code=c returning * into r;
   insert into ffv2.attempts(room_code,question_idx,attempt,player_id) values(c,r.idx,r.attempt,pl.id);
   perform ffv2.touch(c,'buzz');
  end if;
 elsif act in ('start','next','correct','steal','reveal','skip','settings') then
  if role_name<>'host' then raise exception 'Host required'; end if;
  if act='settings' then
   if p->>'audio' not in ('tv','host','both','mute') or (p->>'volume')::int not between 0 and 100 then raise exception 'Invalid sound settings'; end if;
   update ffv2.rooms set settings=jsonb_build_object('audio',p->>'audio','volume',(p->>'volume')::int) where code=c;
   perform ffv2.touch(c,'settings');
  elsif (p->>'revision')::bigint is distinct from r.revision then
   raise exception 'Game state changed. Try again.';
  elsif act in ('start','next') and (r.phase='ready' or r.phase in ('correct','revealed','skipped')) then
   if r.idx+1>=jsonb_array_length(r.questions) then
    update ffv2.rooms set phase='finished',active=null,deadline=null where code=c; perform ffv2.touch(c,'finish');
   else
    update ffv2.rooms set idx=idx+1,phase='live',active=null,deadline=null,blocked='{}',stopped_seconds=null where code=c;
    perform ffv2.touch(c,'question');
   end if;
  elsif act='correct' and r.phase='answering' then
   pts:=(r.questions->r.idx->>'points')::int;
   insert into ffv2.awards(room_code,question_idx,player_id,points) values(c,r.idx,r.active,pts);
   update ffv2.players set points=points+pts where id=r.active and room_code=c;
   update ffv2.attempts set result='correct' where room_code=c and attempt=r.attempt;
   update ffv2.rooms set phase='correct',stopped_seconds=greatest(0,ceil(extract(epoch from (deadline-clock_timestamp())))::int),deadline=null where code=c;
   perform ffv2.touch(c,'correct');
  elsif act='steal' and r.phase='answering' then
   update ffv2.attempts set result='wrong' where room_code=c and attempt=r.attempt;
   r.blocked:=array_append(r.blocked,r.active);
   select count(*) into remaining from ffv2.players where room_code=c and not(id=any(r.blocked));
   update ffv2.rooms set phase=case when remaining>0 then 'live' else 'exhausted' end,blocked=r.blocked,active=null,deadline=null,stopped_seconds=null where code=c;
   perform ffv2.touch(c,'steal');
  elsif act in ('reveal','skip') and r.phase in ('live','answering','exhausted') then
   if r.phase='answering' then update ffv2.attempts set result=act where room_code=c and attempt=r.attempt; end if;
   update ffv2.rooms set phase=case when act='reveal' then 'revealed' else 'skipped' end,active=null,deadline=null where code=c;
   perform ffv2.touch(c,act);
  else raise exception 'Action is not available in the current state.'; end if;
 elsif act<>'state' then raise exception 'Unknown action'; end if;
 select * into r from ffv2.rooms where code=c;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'photo',photo,'points',points) order by created_at),'[]') into roster from ffv2.players where room_code=c;
 q:=case when r.idx>=0 then r.questions->r.idx else null end;
 out:=jsonb_build_object('code',c,'role',role_name,'title',r.title,'idx',r.idx,'total',jsonb_array_length(r.questions),'phase',r.phase,'active',r.active,'deadline',r.deadline,'seconds',coalesce((q->>'seconds')::int,15),'points',coalesce((q->>'points')::int,0),'blocked',r.blocked,'revision',r.revision,'attempt',r.attempt,'event',r.event,'settings',r.settings,'players',roster,'server_now',clock_timestamp());
 if role_name='player' then out:=out||jsonb_build_object('player_id',pl.id); end if;
 if role_name='host' then out:=out||jsonb_build_object('display_token',r.display_token,'question',q); end if;
 if role_name='display' and q is not null then
  if r.phase in ('correct','revealed') then out:=out||jsonb_build_object('question',q-'question_type'-'question_text'-'question_image');
  else out:=out||jsonb_build_object('question',q-'answer_type'-'answer_text'-'answer_image'); end if;
 end if;
 return out;
end $$;
revoke all on function public.ffv2_call(text,jsonb) from public,anon,authenticated;
grant execute on function public.ffv2_call(text,jsonb) to service_role;
revoke all on all tables in schema ffv2 from public,anon,authenticated;
revoke all on all functions in schema ffv2 from public,anon,authenticated;
-- Defense in depth: private tables deny non-privileged access, even if accidentally exposed later.
alter table ffv2.quizzes enable row level security;
alter table ffv2.admin_sessions enable row level security;
alter table ffv2.login_guard enable row level security;
alter table ffv2.rooms enable row level security;
alter table ffv2.players enable row level security;
alter table ffv2.attempts enable row level security;
alter table ffv2.awards enable row level security;
grant usage on schema ffv2 to service_role;
grant select, insert, update, delete on all tables in schema ffv2 to service_role;
grant execute on all functions in schema ffv2 to service_role;
grant select, insert, update on public.ffv2_signals to service_role;
create index if not exists ffv2_attempts_player_idx on ffv2.attempts(player_id);
create index if not exists ffv2_awards_player_idx on ffv2.awards(player_id);
commit;
