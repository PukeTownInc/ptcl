create table if not exists public.reactor_reels_vault_unlocks (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_unlocked bigint not null check (amount_unlocked >= 50000),
  created_at timestamptz not null default now()
);
alter table public.reactor_reels_vault_unlocks enable row level security;
revoke all on public.reactor_reels_vault_unlocks from public,anon,authenticated;
grant all on public.reactor_reels_vault_unlocks to service_role;

create or replace function public.unlock_reactor_reels_vault(p_user_id uuid,p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public,pg_temp
as $function$
declare
  v_existing public.reactor_reels_vault_unlocks%rowtype;
  v_data jsonb;
  v_amount bigint;
begin
  if p_user_id is null or p_request_id is null then raise exception 'Player and request id are required' using errcode = '22023'; end if;
  select * into v_existing from public.reactor_reels_vault_unlocks where request_id=p_request_id;
  if found then
    if v_existing.user_id<>p_user_id then raise exception 'Request belongs to another player' using errcode = '42501'; end if;
    select data into v_data from public.user_profiles where id=p_user_id;
    return jsonb_build_object('amountUnlocked',v_existing.amount_unlocked,'lockedPotPP',coalesce((v_data->>'lockedPotPP')::bigint,0),'withdrawablePP',coalesce((v_data->>'withdrawablePP')::bigint,0),'dailyUnlocksUsed',coalesce((v_data->>'dailyUnlocksUsed')::integer,0),'alreadyClaimed',true);
  end if;
  perform public.ensure_reactor_reels_daily_reset(p_user_id);
  select data into v_data from public.user_profiles where id=p_user_id for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;
  select * into v_existing from public.reactor_reels_vault_unlocks where request_id=p_request_id;
  if found then
    if v_existing.user_id<>p_user_id then raise exception 'Request belongs to another player' using errcode = '42501'; end if;
    return jsonb_build_object('amountUnlocked',v_existing.amount_unlocked,'lockedPotPP',coalesce((v_data->>'lockedPotPP')::bigint,0),'withdrawablePP',coalesce((v_data->>'withdrawablePP')::bigint,0),'dailyUnlocksUsed',coalesce((v_data->>'dailyUnlocksUsed')::integer,0),'alreadyClaimed',true);
  end if;
  v_amount:=coalesce((v_data->>'lockedPotPP')::bigint,0);
  if v_amount<50000 then raise exception 'Vault must contain at least 50,000 PP before unlocking' using errcode = 'P0001'; end if;
  v_data:=jsonb_set(v_data,'{lockedPotPP}','0'::jsonb,true);
  v_data:=jsonb_set(v_data,'{withdrawablePP}',to_jsonb(coalesce((v_data->>'withdrawablePP')::bigint,0)+v_amount),true);
  v_data:=jsonb_set(v_data,'{dailyUnlocksUsed}',to_jsonb(coalesce((v_data->>'dailyUnlocksUsed')::integer,0)+1),true);
  insert into public.reactor_reels_vault_unlocks(request_id,user_id,amount_unlocked) values(p_request_id,p_user_id,v_amount);
  update public.user_profiles set data=v_data,last_synced=now() where id=p_user_id;
  return jsonb_build_object('amountUnlocked',v_amount,'lockedPotPP',0,'withdrawablePP',coalesce((v_data->>'withdrawablePP')::bigint,0),'dailyUnlocksUsed',coalesce((v_data->>'dailyUnlocksUsed')::integer,0),'alreadyClaimed',false);
end;
$function$;
revoke all on function public.unlock_reactor_reels_vault(uuid,uuid) from public,anon,authenticated;
grant execute on function public.unlock_reactor_reels_vault(uuid,uuid) to service_role;
