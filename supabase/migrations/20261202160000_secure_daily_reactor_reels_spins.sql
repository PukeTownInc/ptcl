-- Secure, idempotent daily Toxic Twists claim.
-- Only the authenticated spin Edge Function's service-role client can execute this RPC.
create or replace function public.claim_reactor_reels_daily_spins(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_data jsonb;
  v_today date := (now() at time zone 'utc')::date;
  v_spins integer;
begin
  if p_user_id is null then
    raise exception 'Player id is required' using errcode = '22023';
  end if;

  select data
    into v_data
    from public.user_profiles
   where id = p_user_id
   for update;

  if not found then
    raise exception 'Player profile not found' using errcode = 'P0002';
  end if;

  if v_data->>'dailySpinRewardClaimedOn' = v_today::text then
    raise exception 'Daily Toxic Twists already claimed' using errcode = '23505';
  end if;

  v_spins := greatest(0, coalesce((v_data->>'spinsRemaining')::integer, 0)) + 5;
  v_data := jsonb_set(v_data, '{spinsRemaining}', to_jsonb(v_spins), true);
  v_data := jsonb_set(v_data, '{freeSpinsClaimed}', 'true'::jsonb, true);
  v_data := jsonb_set(v_data, '{dailySpinRewardClaimedOn}', to_jsonb(v_today::text), true);

  update public.user_profiles
     set data = v_data,
         last_synced = now()
   where id = p_user_id;

  return jsonb_build_object(
    'grantedSpins', 5,
    'spinsRemaining', v_spins,
    'freeSpinsClaimed', true
  );
end;
$function$;

revoke all on function public.claim_reactor_reels_daily_spins(uuid) from public, anon, authenticated;
grant execute on function public.claim_reactor_reels_daily_spins(uuid) to service_role;
