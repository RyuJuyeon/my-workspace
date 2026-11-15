-- 개인 AI 워크스페이스 — 데이터베이스 설계도 (docs/05-데이터모델.md)
-- 지금은 파일만 둡니다. 실제 적용은 10단계(Supabase SQL 편집기에서 실행)에서 합니다.
-- 모든 표: owner_id 기준 행 수준 보안(RLS) 켬. 앱 서버는 service_role 키로 접속하고 owner_id 로 걸러 읽습니다.
-- 삭제 정책(DELETE)은 만들지 않습니다(절대 규칙 2). 정리는 status = 'trashed' 로만 합니다.

create table if not exists tasks (
  id text primary key,
  owner_id uuid not null,
  area text not null,
  title text not null,
  type text not null default 'task',
  status text not null default 'todo' check (status in ('todo','done','held','trashed')),
  priority smallint not null default 2,
  due date,
  planned_for date,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  sample boolean default false
);

create table if not exists events (
  id text primary key,
  owner_id uuid not null,
  area text not null,
  title text not null,
  start timestamptz not null,
  "end" timestamptz not null,
  source text not null default 'manual',
  status text not null default 'confirmed',
  hidden_until date,
  sample boolean default false
);

create table if not exists messages (
  id text primary key,
  owner_id uuid not null,
  channel text not null,
  from_name text not null,
  reply_to text,                       -- AI 입력에 넣지 않음
  subject text not null,
  summary text not null check (char_length(summary) <= 200),  -- 본문 저장 안 함, 200자 요약만
  needs_reply boolean not null default false,
  area text not null,
  received_at timestamptz not null,
  purge_at date not null,              -- 지울 날짜(7일)
  hidden_until date,
  status text not null default 'open',
  sensitive boolean default false,
  sample boolean default false
);

create table if not exists approvals (
  id text primary key,
  owner_id uuid not null,
  grade text not null check (grade in ('A','B','C')),
  kind text not null,
  title text not null,
  reason text not null,
  payload jsonb not null,              -- 실행에 쓸 내용
  approved_hash text,                  -- 승인 당시 내용의 지문
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  decided_at timestamptz,              -- 결정 시각
  execute_after timestamptz,
  executed_at timestamptz,             -- 실행 시각
  result text,
  error text,                          -- 오류
  sample boolean default false
);

create table if not exists drafts (
  id text primary key,
  owner_id uuid not null,
  "to" text not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  approval_id text not null
);

create table if not exists file_records (
  id text primary key,
  owner_id uuid not null,
  action text not null,
  collection text not null,
  target_id text not null,
  target_title text not null,
  at timestamptz not null default now()
);

create table if not exists audit_log (
  id text primary key,
  owner_id uuid not null,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  target text not null,
  result text not null
);

create table if not exists llm_usage (
  id text primary key,
  owner_id uuid not null,
  at timestamptz not null default now(),
  purpose text not null,
  tier text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12,6) not null default 0,
  fallback boolean not null default false,
  note text
);

create table if not exists settings (
  id text not null,
  owner_id uuid not null,
  monthly_budget_usd numeric(10,2) not null default 10,
  calendar_map jsonb,
  primary key (owner_id, id)
);

-- 6단계: 연동 상태(토큰은 암호문만)
create table if not exists integrations (
  id text not null,
  owner_id uuid not null,
  connected boolean not null default false,
  account text,
  scopes jsonb not null default '[]',
  token_enc text,
  last_sync_at timestamptz,
  last_error text,
  last_result text,
  primary key (owner_id, id)
);

-- 6·10단계: 예약 작업 실행 기록
create table if not exists jobs (
  id text not null,
  owner_id uuid not null,
  last_run_at timestamptz,
  last_minute_key text,
  last_status text,
  last_message text,
  fail_streak integer not null default 0,
  quiet_until timestamptz,
  primary key (owner_id, id)
);

-- 7단계: 업무 지시(단계별 결과 저장 → 재시작해도 이어짐)
create table if not exists orders (
  id text primary key,
  owner_id uuid not null,
  instruction text not null,
  title text not null,
  area text,
  revision integer not null default 1,
  status text not null,
  steps jsonb not null,
  feedback text,
  parent_id text,
  output_folder text,
  output_files jsonb not null default '[]',
  used_fallback boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  error text
);

-- 8단계: 지식 노트와 묶음
create table if not exists notes (
  id text primary key,
  owner_id uuid not null,
  title text not null,
  kind text not null,
  area text not null,
  concepts jsonb not null default '[]',
  cluster text,
  ai_locked boolean not null default false,
  body text not null default '',
  status text not null default 'active' check (status in ('active','trashed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists clusters (
  id text primary key,
  owner_id uuid not null,
  name text not null,
  color text not null,
  concepts jsonb not null default '[]',
  note_ids jsonb not null default '[]'
);

-- 영역은 config/areas.json 에서 관리합니다(코드 배포와 함께 움직임).

-- ── 행 수준 보안 ───────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['tasks','events','messages','approvals','drafts','file_records','audit_log','llm_usage','settings','integrations','jobs','orders','notes','clusters']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists owner_select on %I', t);
    execute format('drop policy if exists owner_insert on %I', t);
    execute format('drop policy if exists owner_update on %I', t);
    execute format('create policy owner_select on %I for select using (owner_id = auth.uid())', t);
    execute format('create policy owner_insert on %I for insert with check (owner_id = auth.uid())', t);
    execute format('create policy owner_update on %I for update using (owner_id = auth.uid())', t);
  end loop;
end $$;
