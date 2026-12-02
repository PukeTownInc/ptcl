-- Make daily spin reset and Contagion Cache rewards server-authoritative.
create table if not exists public.reactor_reels_cache_claims (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  tier text not null check (tier in ('blue','purple','orange','yellow')),
  via_ad boolean not null,
  reward jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.reactor_reels_cache_claims enable row level security;
revoke all on public.reactor_reels_cache_claims from public, anon, authenticated;
grant all on public.reactor_reels_cache_claims to service_role;

create or replace function public.ensure_reactor_reels_daily_reset(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_data jsonb;
  v_today text := (now() at time zone 'utc')::date::text;
  v_last_reset text;
begin
  select data into v_data from public.user_profiles where id = p_user_id for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;
  v_last_reset := coalesce(v_data->>'lastReset', v_today);
  if v_last_reset <> v_today then
    v_data := jsonb_set(v_data, '{spinsRemaining}', '5'::jsonb, true);
    v_data := jsonb_set(v_data, '{freeSpinsClaimed}', 'false'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailySpinRewardClaimedOn}', 'null'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyBoostClaimed}', 'false'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyAdVideosWatched}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyUnlocksUsed}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyXpFree}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyXpBonus}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyDoubleUps}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyExtraLucky}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyHotStreak}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyMysteryPacks}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyPotAccel}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{dailyXpBoosts}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{missions}', coalesce(v_data->'missions','{}'::jsonb) || jsonb_build_object('spins',0,'adsWatched',0,'wheelSpins',0,'roadmapDailyGiftClaimed',false,'allClaimed',false), true);
    v_data := jsonb_set(v_data, '{dailyMissionClaims}', '[]'::jsonb, true);
    v_data := jsonb_set(v_data, '{allMissionsBonusClaimed}', 'false'::jsonb, true);
    v_data := jsonb_set(v_data, '{allMissionsAdBonusClaimed}', 'false'::jsonb, true);
    v_data := jsonb_set(v_data, '{ppEarnedToday}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{streakClaimedToday}', 'false'::jsonb, true);
    v_data := jsonb_set(v_data, '{streakAdWatchedToday}', 'false'::jsonb, true);
    if nullif(v_data->>'lastStreakClaimDate','') is not null
      and ((now() at time zone 'utc')::date - (v_data->>'lastStreakClaimDate')::date) >= 2 then
      v_data := jsonb_set(v_data, '{streakDay}', '0'::jsonb, true);
      v_data := jsonb_set(v_data, '{lastStreakClaimDate}', 'null'::jsonb, true);
    end if;
    v_data := jsonb_set(v_data, '{blueCacheAdClaims}', '0'::jsonb, true);
    v_data := jsonb_set(v_data, '{blueCacheClaimedToday}', 'false'::jsonb, true);
    v_data := jsonb_set(v_data, '{lastFreeCacheClaimDate}', 'null'::jsonb, true);
    v_data := jsonb_set(v_data, '{purpleCacheAdClaimedDate}', 'null'::jsonb, true);
    v_data := jsonb_set(v_data, '{lastReset}', to_jsonb(v_today), true);
    update public.user_profiles set data = v_data, last_synced = now() where id = p_user_id;
  end if;
  return v_data;
end;
$function$;
revoke all on function public.ensure_reactor_reels_daily_reset(uuid) from public, anon, authenticated;
grant execute on function public.ensure_reactor_reels_daily_reset(uuid) to service_role;

create or replace function public.claim_reactor_reels_cache_box(
  p_user_id uuid, p_request_id uuid, p_tier text, p_via_ad boolean
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_existing public.reactor_reels_cache_claims%rowtype;
  v_data jsonb;
  v_reward jsonb := '{}'::jsonb;
  v_roll numeric;
  v_spins integer;
  v_xp integer;
  v_pp integer;
  v_fragments integer;
  v_cost integer := 0;
  v_spin_balance integer;
  v_pot bigint;
begin
  if p_user_id is null or p_request_id is null or p_tier not in ('blue','purple','orange','yellow') then
    raise exception 'Invalid cache claim request' using errcode = '22023';
  end if;
  select * into v_existing from public.reactor_reels_cache_claims where request_id = p_request_id;
  if found then
    if v_existing.user_id <> p_user_id then raise exception 'Request belongs to another player' using errcode = '42501'; end if;
    select data into v_data from public.user_profiles where id = p_user_id;
    return jsonb_build_object('reward',v_existing.reward,'spinsRemaining',coalesce((v_data->>'spinsRemaining')::integer,0),'lockedPotPP',coalesce((v_data->>'lockedPotPP')::bigint,0),'xp',coalesce((v_data->>'xp')::integer,0),'jackpotFragments',coalesce((v_data->>'jackpotFragments')::integer,0),'totalEarnedPP',coalesce((v_data->>'totalEarnedPP')::bigint,0),'ppEarnedToday',coalesce((v_data->>'ppEarnedToday')::bigint,0),'dailyXpFree',coalesce((v_data->>'dailyXpFree')::integer,0),'lastFreeCacheClaimDate',v_data->>'lastFreeCacheClaimDate','blueCacheAdClaims',coalesce((v_data->>'blueCacheAdClaims')::integer,0),'purpleCacheAdClaimedDate',v_data->>'purpleCacheAdClaimedDate','blueCacheClaimedToday',coalesce((v_data->>'blueCacheClaimedToday')::boolean,false),'alreadyClaimed',true);
  end if;

  perform public.ensure_reactor_reels_daily_reset(p_user_id);
  select data into v_data from public.user_profiles where id = p_user_id for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;

  -- Recheck after taking the per-player lock so concurrent retries remain idempotent.
  select * into v_existing from public.reactor_reels_cache_claims where request_id = p_request_id;
  if found then
    if v_existing.user_id <> p_user_id then raise exception 'Request belongs to another player' using errcode = '42501'; end if;
    return jsonb_build_object('reward',v_existing.reward,'spinsRemaining',coalesce((v_data->>'spinsRemaining')::integer,0),'lockedPotPP',coalesce((v_data->>'lockedPotPP')::bigint,0),'xp',coalesce((v_data->>'xp')::integer,0),'jackpotFragments',coalesce((v_data->>'jackpotFragments')::integer,0),'totalEarnedPP',coalesce((v_data->>'totalEarnedPP')::bigint,0),'ppEarnedToday',coalesce((v_data->>'ppEarnedToday')::bigint,0),'dailyXpFree',coalesce((v_data->>'dailyXpFree')::integer,0),'lastFreeCacheClaimDate',v_data->>'lastFreeCacheClaimDate','blueCacheAdClaims',coalesce((v_data->>'blueCacheAdClaims')::integer,0),'purpleCacheAdClaimedDate',v_data->>'purpleCacheAdClaimedDate','blueCacheClaimedToday',coalesce((v_data->>'blueCacheClaimedToday')::boolean,false),'alreadyClaimed',true);
  end if;

  if p_tier = 'blue' then
    if p_via_ad then
      if coalesce((v_data->>'blueCacheAdClaims')::integer,0) >= 2 then raise exception 'Daily blue cache advert claims used' using errcode = '23505'; end if;
      v_data := jsonb_set(v_data,'{blueCacheAdClaims}',to_jsonb(coalesce((v_data->>'blueCacheAdClaims')::integer,0)+1),true);
    else
      if v_data->>'lastFreeCacheClaimDate' = (now() at time zone 'utc')::date::text then raise exception 'Free blue cache already claimed today' using errcode = '23505'; end if;
      v_data := jsonb_set(v_data,'{lastFreeCacheClaimDate}',to_jsonb((now() at time zone 'utc')::date::text),true);
      v_data := jsonb_set(v_data,'{blueCacheClaimedToday}','true'::jsonb,true);
    end if;
  elsif p_tier = 'purple' and p_via_ad then
    if v_data->>'purpleCacheAdClaimedDate' = (now() at time zone 'utc')::date::text then raise exception 'Purple cache advert already claimed today' using errcode = '23505'; end if;
    v_data := jsonb_set(v_data,'{purpleCacheAdClaimedDate}',to_jsonb((now() at time zone 'utc')::date::text),true);
  else
    v_cost := case p_tier when 'purple' then 5000 when 'orange' then 10000 when 'yellow' then 20000 else 0 end;
    v_pot := coalesce((v_data->>'lockedPotPP')::bigint,0);
    if v_pot < v_cost then raise exception 'Not enough locked Puke Points for this cache' using errcode = 'P0001'; end if;
    v_data := jsonb_set(v_data,'{lockedPotPP}',to_jsonb(v_pot-v_cost),true);
  end if;

  v_roll := random();
  if v_roll < 0.40 then
    case p_tier when 'blue' then v_spins:=1+floor(random()*3)::int; when 'purple' then v_spins:=3+floor(random()*6)::int; when 'orange' then v_spins:=5+floor(random()*8)::int; else v_spins:=10+floor(random()*16)::int; end case;
    v_reward := jsonb_build_object('spins',v_spins);
    v_data := jsonb_set(v_data,'{spinsRemaining}',to_jsonb(coalesce((v_data->>'spinsRemaining')::integer,0)+v_spins),true);
  elsif v_roll < 0.75 then
    case p_tier when 'blue' then v_xp:=5+floor(random()*11)::int; when 'purple' then v_xp:=15+floor(random()*26)::int; when 'orange' then v_xp:=30+floor(random()*51)::int; else v_xp:=75+floor(random()*126)::int; end case;
    v_reward := jsonb_build_object('xp',v_xp);
    v_data := jsonb_set(v_data,'{xp}',to_jsonb(coalesce((v_data->>'xp')::integer,0)+v_xp),true);
    v_data := jsonb_set(v_data,'{dailyXpFree}',to_jsonb(coalesce((v_data->>'dailyXpFree')::integer,0)+v_xp),true);
  elsif v_roll < 0.95 then
    case p_tier when 'blue' then v_pp:=10+floor(random()*41)::int; when 'purple' then v_pp:=50+floor(random()*151)::int; when 'orange' then v_pp:=150+floor(random()*351)::int; else v_pp:=400+floor(random()*801)::int; end case;
    v_reward := jsonb_build_object('pp',v_pp);
    v_pot := least(500000,coalesce((v_data->>'lockedPotPP')::bigint,0)+v_pp);
    v_data := jsonb_set(v_data,'{lockedPotPP}',to_jsonb(v_pot),true);
    v_data := jsonb_set(v_data,'{totalEarnedPP}',to_jsonb(coalesce((v_data->>'totalEarnedPP')::bigint,0)+v_pp),true);
    v_data := jsonb_set(v_data,'{ppEarnedToday}',to_jsonb(coalesce((v_data->>'ppEarnedToday')::bigint,0)+v_pp),true);
  else
    v_fragments := coalesce((v_data->>'jackpotFragments')::integer,0)+1;
    if v_fragments >= 5 then
      v_fragments:=0;
      v_data := jsonb_set(v_data,'{spinsRemaining}',to_jsonb(coalesce((v_data->>'spinsRemaining')::integer,0)+50),true);
      v_reward := jsonb_build_object('jackpotFragment',true,'jackpotUnlocked',true,'spins',50);
    else
      v_reward := jsonb_build_object('jackpotFragment',true);
    end if;
    v_data := jsonb_set(v_data,'{jackpotFragments}',to_jsonb(v_fragments),true);
  end if;

  insert into public.reactor_reels_cache_claims(request_id,user_id,tier,via_ad,reward)
  values(p_request_id,p_user_id,p_tier,p_via_ad,v_reward);
  update public.user_profiles set data=v_data,last_synced=now() where id=p_user_id;
  return jsonb_build_object('reward',v_reward,'spinsRemaining',coalesce((v_data->>'spinsRemaining')::integer,0),'lockedPotPP',coalesce((v_data->>'lockedPotPP')::bigint,0),'xp',coalesce((v_data->>'xp')::integer,0),'jackpotFragments',coalesce((v_data->>'jackpotFragments')::integer,0),'totalEarnedPP',coalesce((v_data->>'totalEarnedPP')::bigint,0),'ppEarnedToday',coalesce((v_data->>'ppEarnedToday')::bigint,0),'dailyXpFree',coalesce((v_data->>'dailyXpFree')::integer,0),'lastFreeCacheClaimDate',v_data->>'lastFreeCacheClaimDate','blueCacheAdClaims',coalesce((v_data->>'blueCacheAdClaims')::integer,0),'purpleCacheAdClaimedDate',v_data->>'purpleCacheAdClaimedDate','blueCacheClaimedToday',coalesce((v_data->>'blueCacheClaimedToday')::boolean,false),'alreadyClaimed',false);
end;
$function$;
revoke all on function public.claim_reactor_reels_cache_box(uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.claim_reactor_reels_cache_box(uuid,uuid,text,boolean) to service_role;

-- Keep the existing spin reward function, but ensure daily balances are reset before it checks eligibility.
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
  v_last_claim date;
  v_streak_day integer;
begin
  if p_user_id is null or p_reward_key is null then raise exception 'Player and reward key are required' using errcode = '22023'; end if;
  case
    when p_reward_key = 'daily_boost' then v_award:=5;
    when p_reward_key = 'roadmap_daily_gift' then v_award:=3;
    when p_reward_key = 'all_missions_ad' then v_award:=10;
    when p_reward_key = 'mission_ad:claistreak' then v_award:=5;
    when p_reward_key = 'mission_ad:roadmapDailyGift' then v_award:=5;
    when p_reward_key = 'mission_ad:spins' then v_award:=5;
    when p_reward_key = 'mission_ad:earnpp' then v_award:=5;
    when p_reward_key = 'mission_ad:wheel' then v_award:=5;
    when p_reward_key = 'mission_ad:ads' then v_award:=5;
    when p_reward_key = 'streak' then v_award:=0;
    else raise exception 'Unsupported spin reward source' using errcode = '22023';
  end case;
  perform public.ensure_reactor_reels_daily_reset(p_user_id);
  select * into v_existing from public.reactor_reels_reward_claims where user_id=p_user_id and reward_key=p_reward_key and reward_date=v_today;
  if found then
    select data into v_data from public.user_profiles where id=p_user_id;
    return jsonb_build_object('grantedSpins',v_existing.spins_awarded,'spinsRemaining',coalesce((v_data->>'spinsRemaining')::integer,0),'alreadyClaimed',true);
  end if;
  select data into v_data from public.user_profiles where id=p_user_id for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;
  -- Recheck the reward ledger after locking the profile to close concurrent retry races.
  select * into v_existing from public.reactor_reels_reward_claims where user_id=p_user_id and reward_key=p_reward_key and reward_date=v_today;
  if found then
    return jsonb_build_object('grantedSpins',v_existing.spins_awarded,'spinsRemaining',coalesce((v_data->>'spinsRemaining')::integer,0),'alreadyClaimed',true);
  end if;
  if p_reward_key='streak' then
    if coalesce((v_data->>'streakClaimedToday')::boolean,false) then raise exception 'Daily streak already claimed' using errcode = '23505'; end if;
    v_last_claim := nullif(v_data->>'lastStreakClaimDate','')::date;
    v_streak_day := coalesce((v_data->>'streakDay')::integer,0);
    if v_last_claim is not null and (v_today - v_last_claim) >= 2 then v_streak_day := 0; end if;
    v_streak_day := case when v_streak_day >= 7 then 1 else v_streak_day + 1 end;
    v_award := case v_streak_day when 1 then 2 when 2 then 3 when 3 then 4 when 4 then 5 when 5 then 7 when 6 then 8 else 15 end;
    v_data := jsonb_set(v_data,'{streakDay}',to_jsonb(v_streak_day),true);
    v_data := jsonb_set(v_data,'{streakClaimedToday}','true'::jsonb,true);
    v_data := jsonb_set(v_data,'{streakAdWatchedToday}','true'::jsonb,true);
    v_data := jsonb_set(v_data,'{lastStreakClaimDate}',to_jsonb(v_today::text),true);
    v_data := jsonb_set(v_data,'{bestStreak}',to_jsonb(greatest(coalesce((v_data->>'bestStreak')::integer,0),v_streak_day)),true);
  elsif p_reward_key='daily_boost' then
    if coalesce((v_data->>'dailyBoostClaimed')::boolean,false) then raise exception 'Daily Radiation Surge already claimed' using errcode = '23505'; end if;
    v_data:=jsonb_set(v_data,'{dailyBoostClaimed}','true'::jsonb,true);
  elsif p_reward_key='roadmap_daily_gift' then
    if coalesce((v_data->'missions'->>'roadmapDailyGiftClaimed')::boolean,false) then raise exception 'Roadmap daily gift already claimed' using errcode = '23505'; end if;
    v_data:=jsonb_set(v_data,'{missions,roadmapDailyGiftClaimed}','true'::jsonb,true);
  elsif p_reward_key='all_missions_ad' then
    if not coalesce((v_data->>'allMissionsBonusClaimed')::boolean,false) then raise exception 'Complete the base mission bonus first' using errcode = '42501'; end if;
    if coalesce((v_data->>'allMissionsAdBonusClaimed')::boolean,false) then raise exception 'All-missions advert bonus already claimed' using errcode = '23505'; end if;
    v_data:=jsonb_set(v_data,'{allMissionsAdBonusClaimed}','true'::jsonb,true);
  elsif left(p_reward_key,11)='mission_ad:' then
    if not coalesce(v_data->'dailyMissionClaims','[]'::jsonb) ? substring(p_reward_key from 12) then raise exception 'Claim the base mission before its advert reward' using errcode = '42501'; end if;
    if coalesce(v_data->'dailyMissionClaims','[]'::jsonb) ? (substring(p_reward_key from 12)||':ad') then raise exception 'Mission advert reward already claimed' using errcode = '23505'; end if;
    v_data:=jsonb_set(v_data,'{dailyMissionClaims}',coalesce(v_data->'dailyMissionClaims','[]'::jsonb)||to_jsonb(substring(p_reward_key from 12)||':ad'),true);
  end if;
  v_balance:=greatest(0,coalesce((v_data->>'spinsRemaining')::integer,0))+v_award;
  v_data:=jsonb_set(v_data,'{spinsRemaining}',to_jsonb(v_balance),true);
  insert into public.reactor_reels_reward_claims(user_id,reward_key,reward_date,spins_awarded) values(p_user_id,p_reward_key,v_today,v_award);
  update public.user_profiles set data=v_data,last_synced=now() where id=p_user_id;
  return jsonb_build_object('grantedSpins',v_award,'spinsRemaining',v_balance,'alreadyClaimed',false);
end;
$function$;
revoke all on function public.claim_reactor_reels_spin_reward(uuid,text) from public, anon, authenticated;
grant execute on function public.claim_reactor_reels_spin_reward(uuid,text) to service_role;

-- Prevent client progress saves from forging server-owned reward claim flags or cache balances.
create or replace function public.save_player_progress(p_user_id uuid, p_progress jsonb)
returns boolean
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_progress jsonb;
  v_updated boolean := false;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then
    raise exception 'Not authorised to save this player profile' using errcode = '42501';
  end if;
  if jsonb_typeof(p_progress) <> 'object' then
    raise exception 'Invalid player progress payload' using errcode = '22023';
  end if;
  v_progress := p_progress - array[
    'lockedPotPP','withdrawablePP','totalEarnedPP','ppEarnedToday',
    'spinsRemaining','freeSpinsClaimed','dailySpinRewardClaimedOn','dailyBoostClaimed',
    'withdrawalHistory','lastWithdraw','slotHistory','totalSpins','spinsToday','jackpotWins','dailyUnlocksUsed',
    'potAccelUntil','hotStreakUntil','lastFreeCacheClaimDate','blueCacheAdClaims',
    'blueCacheClaimedToday','purpleCacheAdClaimedDate','jackpotFragments',
    'allMissionsBonusClaimed','allMissionsAdBonusClaimed','lastReset',
    'streakClaimedToday','streakAdWatchedToday','streakDay','lastStreakClaimDate','bestStreak'
  ]::text[];
  v_progress := v_progress #- '{missions,roadmapDailyGiftClaimed}';
  update public.user_profiles
     set data = coalesce(data, '{}'::jsonb) || v_progress,
         last_synced = now()
   where id = p_user_id;
  v_updated := found;
  return v_updated;
end;
$function$;
revoke all on function public.save_player_progress(uuid,jsonb) from public, anon;
grant execute on function public.save_player_progress(uuid,jsonb) to authenticated;
