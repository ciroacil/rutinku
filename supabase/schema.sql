-- ============================================================================
-- RutinKu — Supabase PostgreSQL Schema (Offline-First Habit Tracker PWA)
-- Jalankan seluruh skrip ini di Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Ekstensi UUID
create extension if not exists "pgcrypto";

-- 2. Fungsi trigger otomatis untuk kolom updated_at
create or replace function public.rutinku_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  if new.updated_at is null then
    new.updated_at = now();
  end if;
  return new;
end;
$$;

-- 3. Tabel habits
create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  category text not null default 'Kesehatan',
  icon text not null default 'sparkles',
  color text not null default '#10B981',
  frequency_days smallint[] not null default array[0,1,2,3,4,5,6]::smallint[],
  target_count integer not null default 1 check (target_count >= 1 and target_count <= 99),
  unit text not null default 'kali',
  reminder_time text,
  sort_order integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_rutinku_habits_user_id
  on public.habits (user_id, sort_order);

create index if not exists idx_rutinku_habits_updated_at
  on public.habits (user_id, updated_at desc);

drop trigger if exists trg_rutinku_habits_updated_at on public.habits;
create trigger trg_rutinku_habits_updated_at
before insert or update on public.habits
for each row execute function public.rutinku_set_updated_at();

-- 4. Tabel habit_logs (catatan harian per habit, mendukung LWW & soft-delete offline)
create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null references public.habits(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  status text not null default 'done' check (status in ('done', 'partial', 'skipped', 'none')),
  value integer not null default 0 check (value >= 0),
  note text not null default '',
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint uq_rutinku_habit_log_day unique (habit_id, log_date)
);

create index if not exists idx_rutinku_logs_user_date
  on public.habit_logs (user_id, log_date desc);

create index if not exists idx_rutinku_logs_habit_date
  on public.habit_logs (habit_id, log_date desc);

drop trigger if exists trg_rutinku_logs_updated_at on public.habit_logs;
create trigger trg_rutinku_logs_updated_at
before insert or update on public.habit_logs
for each row execute function public.rutinku_set_updated_at();

-- 5. Tabel user_settings (4 tema warna + mode gelap tersinkron antar perangkat)
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'zamrud' check (theme in ('zamrud', 'samudra', 'senja', 'beri')),
  dark_mode text not null default 'system' check (dark_mode in ('light', 'dark', 'system')),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_rutinku_settings_updated_at on public.user_settings;
create trigger trg_rutinku_settings_updated_at
before insert or update on public.user_settings
for each row execute function public.rutinku_set_updated_at();

-- ============================================================================
-- 6. Row Level Security (RLS) — Setiap pengguna hanya dapat mengakses datanya
-- ============================================================================
alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;
alter table public.user_settings enable row level security;

-- Policies untuk habits
drop policy if exists "habits_select_own" on public.habits;
create policy "habits_select_own"
  on public.habits for select
  using (auth.uid() = user_id);

drop policy if exists "habits_insert_own" on public.habits;
create policy "habits_insert_own"
  on public.habits for insert
  with check (auth.uid() = user_id);

drop policy if exists "habits_update_own" on public.habits;
create policy "habits_update_own"
  on public.habits for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "habits_delete_own" on public.habits;
create policy "habits_delete_own"
  on public.habits for delete
  using (auth.uid() = user_id);

-- Policies untuk habit_logs
drop policy if exists "habit_logs_select_own" on public.habit_logs;
create policy "habit_logs_select_own"
  on public.habit_logs for select
  using (auth.uid() = user_id);

drop policy if exists "habit_logs_insert_own" on public.habit_logs;
create policy "habit_logs_insert_own"
  on public.habit_logs for insert
  with check (auth.uid() = user_id);

drop policy if exists "habit_logs_update_own" on public.habit_logs;
create policy "habit_logs_update_own"
  on public.habit_logs for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "habit_logs_delete_own" on public.habit_logs;
create policy "habit_logs_delete_own"
  on public.habit_logs for delete
  using (auth.uid() = user_id);

-- Policies untuk user_settings
drop policy if exists "user_settings_select_own" on public.user_settings;
create policy "user_settings_select_own"
  on public.user_settings for select
  using (auth.uid() = user_id);

drop policy if exists "user_settings_insert_own" on public.user_settings;
create policy "user_settings_insert_own"
  on public.user_settings for insert
  with check (auth.uid() = user_id);

drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own"
  on public.user_settings for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 6b. Tabel tasks (Tugas & Event sekali jalan / terjadwal, offline-first)
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'task' check (kind in ('task', 'event')),
  title text not null check (char_length(trim(title)) > 0),
  category text not null default 'Produktivitas',
  icon text not null default 'check-square',
  color text not null default '#1D6FE2',
  due_date date not null,
  start_time text,
  end_time text,
  location text not null default '',
  priority text not null default 'normal' check (priority in ('normal', 'penting', 'mendesak')),
  status text not null default 'pending' check (status in ('pending', 'done')),
  subtasks jsonb not null default '[]'::jsonb,
  note text not null default '',
  sort_order integer not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_rutinku_tasks_user_due
  on public.tasks (user_id, due_date asc, sort_order asc);

create index if not exists idx_rutinku_tasks_updated_at
  on public.tasks (user_id, updated_at desc);

drop trigger if exists trg_rutinku_tasks_updated_at on public.tasks;
create trigger trg_rutinku_tasks_updated_at
before insert or update on public.tasks
for each row execute function public.rutinku_set_updated_at();

alter table public.tasks enable row level security;

drop policy if exists "tasks_select_own" on public.tasks;
create policy "tasks_select_own"
  on public.tasks for select
  using (auth.uid() = user_id);

drop policy if exists "tasks_insert_own" on public.tasks;
create policy "tasks_insert_own"
  on public.tasks for insert
  with check (auth.uid() = user_id);

drop policy if exists "tasks_update_own" on public.tasks;
create policy "tasks_update_own"
  on public.tasks for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "tasks_delete_own" on public.tasks;
create policy "tasks_delete_own"
  on public.tasks for delete
  using (auth.uid() = user_id);

-- ============================================================================
-- 7. Izin Akses (GRANT) untuk role authenticated (wajib bersama RLS)
-- ============================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.habits to authenticated;
grant select, insert, update, delete on table public.habit_logs to authenticated;
grant select, insert, update, delete on table public.user_settings to authenticated;
grant select, insert, update, delete on table public.tasks to authenticated;

-- Muat ulang cache skema PostgREST
notify pgrst, 'reload schema';
