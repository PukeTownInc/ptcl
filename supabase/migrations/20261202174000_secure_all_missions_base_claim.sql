create or replace function public.claim_reactor_reels_all_missions_base(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_data jsonb;
  v_required text[] := array['claistreak','roadmapDailyGift','spins','earnpp','wheel','ads'];
  v_id text;
  v_claims jsonb;
begin
  if p_user_id is null then raise exception 'Player id is required' using errcode = '22023'; end if;
  perform public.ensure_reactor_reels_daily_reset(p_user_id);
  select data into v_data from public.user_profiles where id=p_user_id for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;
  if coalesce((v_data->>'allMissionsBonusClaimed')::boolean,false) then
    return jsonb_build_object('claimed',true,'alreadyClaimed',true);
  end if;
  v_claims := coalesce(v_data->'dailyMissionClaims','[]'::jsonb);
  foreach v_id in array v_required loop
    if not (v_claims ? v_id) then
      raise exception 'Complete every daily mission before claiming the full contamination bonus' using errcode = '42501';
    end if;
  end loop;
  v_data := jsonb_set(v_data,'{allMissionsBonusClaimed}','true'::jsonb,true);
  update public.user_profiles set data=v_data,last_synced=now() where id=p_user_id;
  return jsonb_build_object('claimed',true,'alreadyClaimed',false);
end;
$function$;
revoke all on function public.claim_reactor_reels_all_missions_base(uuid) from public,anon,authenticated;
grant execute on function public.claim_reactor_reels_all_missions_base(uuid) to service_role;
