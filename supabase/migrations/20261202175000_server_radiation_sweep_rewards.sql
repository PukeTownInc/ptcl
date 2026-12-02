create table if not exists public.reactor_reels_sweep_claims (
  user_id uuid not null references auth.users(id) on delete cascade,
  reward_date date not null,
  request_id uuid not null unique,
  pp_awarded integer not null check (pp_awarded between 0 and 200),
  spins_awarded integer not null check (spins_awarded between 0 and 2),
  xp_awarded integer not null check (xp_awarded between 0 and 200),
  created_at timestamptz not null default now(),
  primary key (user_id,reward_date)
);
alter table public.reactor_reels_sweep_claims enable row level security;
revoke all on public.reactor_reels_sweep_claims from public,anon,authenticated;
grant all on public.reactor_reels_sweep_claims to service_role;

create or replace function public.bank_reactor_reels_sweep_rewards(
  p_user_id uuid,p_request_id uuid,p_pp integer,p_spins integer,p_xp integer
) returns jsonb
language plpgsql
security definer
set search_path = public,pg_temp
as $function$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_data jsonb;
  v_existing public.reactor_reels_sweep_claims%rowtype;
begin
  if p_user_id is null or p_request_id is null or p_pp not between 0 and 200
    or p_spins not between 0 and 2 or p_xp not between 0 and 200
    or (p_pp+p_spins+p_xp)=0 then
    raise exception 'Invalid Radiation Sweep reward request' using errcode = '22023';
  end if;
  perform public.ensure_reactor_reels_daily_reset(p_user_id);
  select data into v_data from public.user_profiles where id=p_user_id for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;
  select * into v_existing from public.reactor_reels_sweep_claims where user_id=p_user_id and reward_date=v_today;
  if found then
    if v_existing.request_id <> p_request_id then raise exception 'Radiation Sweep reward already banked today' using errcode = '23505'; end if;
    return jsonb_build_object('pp',v_existing.pp_awarded,'spins',v_existing.spins_awarded,'xp',v_existing.xp_awarded,
      'spinsRemaining',coalesce((v_data->>'spinsRemaining')::integer,0),'lockedPotPP',coalesce((v_data->>'lockedPotPP')::bigint,0),
      'xpTotal',coalesce((v_data->>'xp')::integer,0),'totalEarnedPP',coalesce((v_data->>'totalEarnedPP')::bigint,0),
      'ppEarnedToday',coalesce((v_data->>'ppEarnedToday')::bigint,0),'dailyXpFree',coalesce((v_data->>'dailyXpFree')::integer,0),'alreadyClaimed',true);
  end if;
  v_data:=jsonb_set(v_data,'{lockedPotPP}',to_jsonb(least(500000,coalesce((v_data->>'lockedPotPP')::bigint,0)+p_pp)),true);
  v_data:=jsonb_set(v_data,'{totalEarnedPP}',to_jsonb(coalesce((v_data->>'totalEarnedPP')::bigint,0)+p_pp),true);
  v_data:=jsonb_set(v_data,'{ppEarnedToday}',to_jsonb(coalesce((v_data->>'ppEarnedToday')::bigint,0)+p_pp),true);
  v_data:=jsonb_set(v_data,'{spinsRemaining}',to_jsonb(coalesce((v_data->>'spinsRemaining')::integer,0)+p_spins),true);
  v_data:=jsonb_set(v_data,'{xp}',to_jsonb(coalesce((v_data->>'xp')::integer,0)+p_xp),true);
  v_data:=jsonb_set(v_data,'{dailyXpFree}',to_jsonb(coalesce((v_data->>'dailyXpFree')::integer,0)+p_xp),true);
  insert into public.reactor_reels_sweep_claims(user_id,reward_date,request_id,pp_awarded,spins_awarded,xp_awarded)
  values(p_user_id,v_today,p_request_id,p_pp,p_spins,p_xp);
  update public.user_profiles set data=v_data,last_synced=now() where id=p_user_id;
  return jsonb_build_object('pp',p_pp,'spins',p_spins,'xp',p_xp,
    'spinsRemaining',coalesce((v_data->>'spinsRemaining')::integer,0),'lockedPotPP',coalesce((v_data->>'lockedPotPP')::bigint,0),
    'xpTotal',coalesce((v_data->>'xp')::integer,0),'totalEarnedPP',coalesce((v_data->>'totalEarnedPP')::bigint,0),
    'ppEarnedToday',coalesce((v_data->>'ppEarnedToday')::bigint,0),'dailyXpFree',coalesce((v_data->>'dailyXpFree')::integer,0),'alreadyClaimed',false);
end;
$function$;
revoke all on function public.bank_reactor_reels_sweep_rewards(uuid,uuid,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.bank_reactor_reels_sweep_rewards(uuid,uuid,integer,integer,integer) to service_role;
