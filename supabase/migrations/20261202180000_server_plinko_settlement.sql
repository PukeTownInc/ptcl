create table if not exists public.reactor_reels_plinko_requests (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  bet_pp integer not null check (bet_pp = 100),
  pocket_index integer not null check (pocket_index between 0 and 7),
  multiplier numeric(4,2) not null,
  payout_pp integer not null,
  response jsonb,
  created_at timestamptz not null default now()
);
alter table public.reactor_reels_plinko_requests enable row level security;
revoke all on public.reactor_reels_plinko_requests from public,anon,authenticated;
grant all on public.reactor_reels_plinko_requests to service_role;

create or replace function public.settle_reactor_reels_plinko(p_user_id uuid,p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public,pg_temp
as $function$
declare
  v_existing public.reactor_reels_plinko_requests%rowtype;
  v_data jsonb;
  v_pocket integer;
  v_multiplier numeric(4,2);
  v_payout integer;
  v_pot bigint;
  v_response jsonb;
begin
  if p_user_id is null or p_request_id is null then raise exception 'Player and request id are required' using errcode = '22023'; end if;
  select * into v_existing from public.reactor_reels_plinko_requests where request_id=p_request_id;
  if found then
    if v_existing.user_id<>p_user_id then raise exception 'Request belongs to another player' using errcode = '42501'; end if;
    return coalesce(v_existing.response,jsonb_build_object('ok',true,'pocketIndex',v_existing.pocket_index,'multiplier',v_existing.multiplier,'payoutPP',v_existing.payout_pp));
  end if;
  select data into v_data from public.user_profiles where id=p_user_id for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;
  select * into v_existing from public.reactor_reels_plinko_requests where request_id=p_request_id;
  if found then
    if v_existing.user_id<>p_user_id then raise exception 'Request belongs to another player' using errcode = '42501'; end if;
    return coalesce(v_existing.response,jsonb_build_object('ok',true,'pocketIndex',v_existing.pocket_index,'multiplier',v_existing.multiplier,'payoutPP',v_existing.payout_pp));
  end if;
  v_pot:=coalesce((v_data->>'lockedPotPP')::bigint,0);
  if v_pot<100 then raise exception 'Not enough Puke Points to play Plinko' using errcode = 'P0001'; end if;
  v_pocket:=floor(random()*8)::integer;
  v_multiplier:=case v_pocket when 0 then 0.2 when 1 then 0.5 when 2 then 0.8 when 3 then 1.2 when 4 then 2.0 when 5 then 0.8 when 6 then 0.5 else 0.2 end;
  v_payout:=round(100*v_multiplier)::integer;
  v_pot:=least(500000,v_pot-100+v_payout);
  v_data:=jsonb_set(v_data,'{lockedPotPP}',to_jsonb(v_pot),true);
  if v_payout>100 then
    v_data:=jsonb_set(v_data,'{totalEarnedPP}',to_jsonb(coalesce((v_data->>'totalEarnedPP')::bigint,0)+(v_payout-100)),true);
    v_data:=jsonb_set(v_data,'{ppEarnedToday}',to_jsonb(coalesce((v_data->>'ppEarnedToday')::bigint,0)+(v_payout-100)),true);
  end if;
  v_response:=jsonb_build_object('ok',true,'pocketIndex',v_pocket,'multiplier',v_multiplier,'payoutPP',v_payout,'lockedPotPP',v_pot,
    'totalEarnedPP',coalesce((v_data->>'totalEarnedPP')::bigint,0),'ppEarnedToday',coalesce((v_data->>'ppEarnedToday')::bigint,0));
  insert into public.reactor_reels_plinko_requests(request_id,user_id,bet_pp,pocket_index,multiplier,payout_pp,response)
  values(p_request_id,p_user_id,100,v_pocket,v_multiplier,v_payout,v_response);
  update public.user_profiles set data=v_data,last_synced=now() where id=p_user_id;
  return v_response;
end;
$function$;
revoke all on function public.settle_reactor_reels_plinko(uuid,uuid) from public,anon,authenticated;
grant execute on function public.settle_reactor_reels_plinko(uuid,uuid) to service_role;
