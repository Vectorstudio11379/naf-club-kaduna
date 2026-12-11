-- NAF Club website assistant: question limits.
-- Run once in Supabase → SQL Editor (after schema.sql).
-- Each visitor gets a set number of questions per time window (the edge function
-- passes 4 per 24 hours by default). A second, wider limit per network address stops
-- someone from getting around it by clearing their browser.

create table if not exists public.chat_usage (
  visitor      text primary key,          -- hashed id, never a raw IP address
  questions    int not null default 0,
  window_start timestamptz not null default now()
);

-- Row-level security on, with no policies: the public can never read or change it.
-- Only the edge function (service role) touches it, through the functions below.
alter table public.chat_usage enable row level security;

-- Takes one question. Returns how many are left, or -1 if the limit is reached.
create or replace function public.chat_take(p_visitor text, p_limit int, p_window_hours int)
returns int language plpgsql security definer set search_path = public as $$
declare used int;
begin
  insert into chat_usage (visitor) values (p_visitor)
  on conflict (visitor) do update set
    questions    = case when chat_usage.window_start < now() - make_interval(hours => p_window_hours) then 0 else chat_usage.questions end,
    window_start = case when chat_usage.window_start < now() - make_interval(hours => p_window_hours) then now() else chat_usage.window_start end;

  update chat_usage set questions = questions + 1
   where visitor = p_visitor and questions < p_limit
  returning questions into used;

  if used is null then return -1; end if;
  return p_limit - used;
end $$;

-- Gives a question back when the AI could not answer (so a failure never costs the visitor).
create or replace function public.chat_refund(p_visitor text)
returns void language sql security definer set search_path = public as $$
  update chat_usage set questions = greatest(questions - 1, 0) where visitor = p_visitor;
$$;

-- When the visitor's window started (to tell them when they get new questions).
create or replace function public.chat_window(p_visitor text)
returns timestamptz language sql security definer set search_path = public as $$
  select window_start from chat_usage where visitor = p_visitor;
$$;

revoke all on function public.chat_take(text, int, int) from public, anon, authenticated;
revoke all on function public.chat_refund(text)         from public, anon, authenticated;
revoke all on function public.chat_window(text)         from public, anon, authenticated;
grant execute on function public.chat_take(text, int, int) to service_role;
grant execute on function public.chat_refund(text)         to service_role;
grant execute on function public.chat_window(text)         to service_role;

-- Old rows are harmless, but you can clear them any time:
--   delete from public.chat_usage where window_start < now() - interval '7 days';
