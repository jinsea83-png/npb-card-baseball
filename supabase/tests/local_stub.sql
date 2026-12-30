-- ============================================================================
-- local_stub.sql — 로컬 PostgreSQL 검증 전용 스텁 (Supabase 배포에는 쓰지 않는다!)
--   Supabase가 제공하는 역할(anon/authenticated/service_role)과 auth.users 테이블만 흉내 낸다.
--   적용 순서: create database -> 이 파일 -> migrations/0001..0005
-- ============================================================================
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text,
  is_anonymous boolean default false,
  created_at timestamptz default now()
);
grant usage on schema auth to anon, authenticated, service_role;
grant select on auth.users to service_role;
