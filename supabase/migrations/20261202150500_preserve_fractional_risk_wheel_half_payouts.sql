create or replace function public.claim_reactor_reels_wheel(
  p_user_id uuid, p_request_id uuid
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  v_request public.reactor_reels_wheel_requests%rowtype;
  v_state public.reactor_reels_state%rowtype;
  v_data jsonb;
  v_payout numeric;
  v_new_pot numeric;
  v_response jsonb;
begin
  select * into v_request
    from public.reactor_reels_wheel_requests
   where request_id = p_request_id and user_id = p_user_id
   for update;
  if not found then raise exception 'Risk Wheel request not found' using errcode = 'P0002'; end if;
  if v_request.claim_response is not null then return v_request.claim_response; end if;

  select * into v_state
    from public.reactor_reels_state
   where user_id = p_user_id
   for update;
  if not found or v_state.pending_risk_request_id is distinct from p_request_id
     or v_state.pending_risk_stake is distinct from v_request.stake
     or v_state.pending_risk_outcome is distinct from v_request.outcome then
    raise exception 'Risk Wheel claim is no longer pending' using errcode = '55000';
  end if;

  select data into v_data
    from public.user_profiles
   where id = p_user_id
   for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;

  v_payout := case v_request.outcome
    when 'double' then v_request.stake * 2
    when 'half' then v_request.stake / 2.0
    when 'safe' then v_request.stake
    else 0
  end;
  v_new_pot := least(500000, greatest(0, coalesce((v_data->>'lockedPotPP')::numeric, 0)) + v_payout);
  v_data := jsonb_set(v_data, '{lockedPotPP}', to_jsonb(v_new_pot), true);
  v_data := jsonb_set(v_data, '{totalEarnedPP}', to_jsonb(greatest(0, coalesce((v_data->>'totalEarnedPP')::numeric, 0)) + v_payout), true);
  v_data := jsonb_set(v_data, '{ppEarnedToday}', to_jsonb(greatest(0, coalesce((v_data->>'ppEarnedToday')::numeric, 0)) + v_payout), true);
  v_data := jsonb_set(v_data, '{doubleUpPending}', 'null'::jsonb, true);
  v_data := jsonb_set(v_data, '{missions,wheelSpins}', to_jsonb(greatest(0, coalesce((v_data#>>'{missions,wheelSpins}')::integer, 0) + 1)), true);

  update public.user_profiles set data = v_data, last_synced = now() where id = p_user_id;
  update public.reactor_reels_state
     set pending_risk_stake = null,
         pending_risk_outcome = null,
         pending_risk_request_id = null,
         updated_at = now()
   where user_id = p_user_id;

  v_response := jsonb_build_object(
    'outcome', v_request.outcome,
    'stake', v_request.stake,
    'amount', v_payout,
    'lockedPotPP', v_new_pot,
    'totalEarnedPP', v_data->'totalEarnedPP',
    'ppEarnedToday', v_data->'ppEarnedToday'
  );
  update public.reactor_reels_wheel_requests
     set claim_response = v_response, claimed_at = now()
   where request_id = p_request_id and user_id = p_user_id;
  return v_response;
end;
$$;

revoke all on function public.claim_reactor_reels_wheel(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_reactor_reels_wheel(uuid, uuid) to service_role;
