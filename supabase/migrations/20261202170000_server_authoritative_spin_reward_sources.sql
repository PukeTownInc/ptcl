-- Server-authoritative Reactor Reels spin rewards for non-spin game features.
create table if not exists public.reactor_reels_reward_claims (
  user_id uuid not null references auth.users(id) on delete cascade,
  reward_key text not null,
  reward_date date not null,
  spins_awarded integer not null check (spins_awarded > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, reward_key, reward_date)
);
alter table public.reactor_reels_reward_claims enable row level security;
revoke all on public.reactor_reels_reward_claims from public, anon, authenticated;
grant all on public.reactor_reels_reward_claims to service_role;

create or replace function public.claim_reactor_reels_spin_reward(p_user_id uuid, p_reward_key text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_award integer;
  v_existing public.reactor_reels_reward_claims%rowtype;
  v_data jsonb;
  v_balance integer;
begin
  if p_user_id is null or p_reward_key is null then
    raise exception 'Player and reward key are required' using errcode = '22023';
  end if;

  -- Fixed server-defined rewards. The client cannot choose the spin amount.
  case
    when p_reward_key = 'daily_boost' then v_award := 5;
    when p_reward_key = 'roadmap_daily_gift' then v_award := 3;
    when p_reward_key = 'all_missions_ad' then v_award := 10;
    when p_reward_key = 'radiation_sweep' then v_award := 1;
    when p_reward_key = 'extra_lucky' then v_award := 3;
    when p_reward_key = 'jackpot_fragments' then v_award := 50;
    when p_reward_key = 'mission_ad:claistreak' then v_award := 5;
    when p_reward_key = 'mission_ad:roadmapDailyGift' then v_award := 5;
    when p_reward_key = 'mission_ad:spins' then v_award := 5;
    when p_reward_key = 'mission_ad:earnpp' then v_award := 5;
    when p_reward_key = 'mission_ad:wheel' then v_award := 5;
    when p_reward_key = 'mission_ad:ads' then v_award := 5;
    when p_reward_key = 'streak:1' then v_award := 2;
    when p_reward_key = 'streak:2' then v_award := 3;
    when p_reward_key = 'streak:3' then v_award := 4;
    when p_reward_key = 'streak:4' then v_award := 5;
    when p_reward_key = 'streak:5' then v_award := 7;
    when p_reward_key = 'streak:6' then v_award := 8;
    when p_reward_key = 'streak:7' then v_award := 15;
    else raise exception 'Unsupported spin reward source' using errcode = '22023';
  end case;

  select * into v_existing
    from public.reactor_reels_reward_claims
   where user_id = p_user_id and reward_key = p_reward_key and reward_date = v_today;

  if found then
    select data into v_data from public.user_profiles where id = p_user_id;
    return jsonb_build_object(
      'grantedSpins', v_existing.spins_awarded,
      'spinsRemaining', coalesce((v_data->>'spinsRemaining')::integer, 0),
      'alreadyClaimed', true
    );
  end if;

  select data into v_data
    from public.user_profiles
   where id = p_user_id
   for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;

  v_balance := greatest(0, coalesce((v_data->>'spinsRemaining')::integer, 0)) + v_award;
  v_data := jsonb_set(v_data, '{spinsRemaining}', to_jsonb(v_balance), true);

  insert into public.reactor_reels_reward_claims(user_id, reward_key, reward_date, spins_awarded)
  values (p_user_id, p_reward_key, v_today, v_award);

  update public.user_profiles set data = v_data, last_synced = now() where id = p_user_id;

  return jsonb_build_object(
    'grantedSpins', v_award,
    'spinsRemaining', v_balance,
    'alreadyClaimed', false
  );
end;
$function$;

revoke all on function public.claim_reactor_reels_spin_reward(uuid,text) from public, anon, authenticated;
grant execute on function public.claim_reactor_reels_spin_reward(uuid,text) to service_role;
