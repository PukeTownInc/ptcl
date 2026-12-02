import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const REGULAR_IDS = [
  "cashlab", "beetle", "wastepit", "toxiccloud", "puke", "slime", "sneeze", "tp",
  "pill", "germ", "beaker", "vomit", "toxic", "barrel", "warn", "rich",
] as const;
const ALL_IDS = [
  ...REGULAR_IDS, "wild", "scatter", "bonus", "hazard", "radiationSweep", "jackpot",
] as const;
type SymbolId = typeof ALL_IDS[number];
const SYMBOLS: Record<SymbolId, { weight: number; pays: [number, number, number] }> = {
  cashlab: { weight: 2.5, pays: [30, 90, 300] },
  beetle: { weight: 3, pays: [8, 24, 75] },
  wastepit: { weight: 2.2, pays: [10, 30, 100] },
  toxiccloud: { weight: 1.8, pays: [15, 45, 160] },
  puke: { weight: 26, pays: [50, 150, 500] },
  slime: { weight: 24, pays: [2, 4, 11] },
  sneeze: { weight: 21, pays: [40, 120, 400] },
  tp: { weight: 18, pays: [3, 6, 16] },
  pill: { weight: 15, pays: [3, 7, 19] },
  germ: { weight: 13, pays: [3, 8, 23] },
  beaker: { weight: 10, pays: [4, 10, 30] },
  vomit: { weight: 8, pays: [5, 12, 37] },
  toxic: { weight: 6, pays: [6, 16, 48] },
  barrel: { weight: 4, pays: [7, 20, 64] },
  warn: { weight: 2.5, pays: [12, 35, 130] },
  rich: { weight: 1.5, pays: [18, 55, 220] },
  wild: { weight: 2, pays: [0, 0, 0] },
  scatter: { weight: 2, pays: [0, 0, 0] },
  bonus: { weight: 1.5, pays: [0, 0, 0] },
  hazard: { weight: 1.2, pays: [0, 0, 0] },
  radiationSweep: { weight: 4, pays: [0, 0, 0] },
  jackpot: { weight: 1, pays: [0, 0, 0] },
};
const TOTAL_WEIGHT = ALL_IDS.reduce((sum, id) => sum + SYMBOLS[id].weight, 0);
type Position = [number, number];
type WinLine = {
  symbols: SymbolId[];
  pp: number;
  xp: number;
  count: number;
  positions: Position[];
  paths: Position[][];
};

function randomUnit(): number {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return bytes[0] / 4294967296;
}
function randomInt(maxExclusive: number): number {
  return Math.floor(randomUnit() * maxExclusive);
}
function weightedPick(): SymbolId {
  let roll = randomUnit() * TOTAL_WEIGHT;
  for (const id of ALL_IDS) {
    roll -= SYMBOLS[id].weight;
    if (roll <= 0) return id;
  }
  return "puke";
}
function countScatters(grid: SymbolId[][]): number {
  let count = 0;
  for (let reel = 0; reel < 5; reel++) {
    for (let row = 0; row < 3; row++) if (grid[reel][row] === "scatter") count++;
  }
  return count;
}
function evaluateWays(grid: SymbolId[][]): WinLine[] {
  const wins: WinLine[] = [];
  for (const symbol of REGULAR_IDS) {
    const columns: Position[][] = [];
    for (let reel = 0; reel < 5; reel++) {
      const matches: Position[] = [];
      for (let row = 0; row < 3; row++) {
        const landed = grid[reel][row];
        if (landed === symbol || landed === "wild") matches.push([reel, row]);
      }
      if (matches.length === 0) break;
      columns.push(matches);
    }
    const count = columns.length;
    if (count < 3) continue;
    const prize = SYMBOLS[symbol].pays[Math.min(count - 3, 2)];
    if (prize <= 0) continue;
    const paths: Position[][] = [];
    const buildPaths = (columnIndex: number, path: Position[]) => {
      if (columnIndex === columns.length) {
        paths.push(path.slice());
        return;
      }
      for (const position of columns[columnIndex]) buildPaths(columnIndex + 1, [...path, position]);
    };
    buildPaths(0, []);
    const unique = new Map<string, Position>();
    for (const path of paths) for (const position of path) unique.set(position.join(":"), position);
    wins.push({
      symbols: [symbol], pp: prize, xp: 0, count,
      positions: [...unique.values()], paths,
    });
  }
  return wins;
}
function makeSpin(stickyPositions: Position[]) {
  const grid: SymbolId[][] = Array.from({ length: 5 }, () =>
    Array.from({ length: 3 }, () => weightedPick())
  );
  for (const [reel, row] of stickyPositions) {
    if (Number.isInteger(reel) && Number.isInteger(row) && grid[reel] && row >= 0 && row < 3) {
      grid[reel][row] = "wild";
    }
  }
  const initialGrid = grid.map((reel) => [...reel]);
  const scatterCount = countScatters(grid);
  const bonusReelCount = grid.filter((reel) => reel.includes("bonus")).length;
  const jackpotCount = grid.flat().filter((id) => id === "jackpot").length;
  const radiationSweepCount = grid.flat().filter((id) => id === "radiationSweep").length;
  const hazardPositions: Position[] = [];
  const hazardReveals: { position: Position; symbol: SymbolId }[] = [];
  for (let reel = 0; reel < 5; reel++) {
    for (let row = 0; row < 3; row++) {
      if (grid[reel][row] !== "hazard") continue;
      const position: Position = [reel, row];
      const symbol = REGULAR_IDS[randomInt(REGULAR_IDS.length)];
      hazardPositions.push(position);
      hazardReveals.push({ position, symbol });
      grid[reel][row] = symbol;
    }
  }
  const hazardResolvedGrid = grid.map((reel) => [...reel]);
  const wildColumns = grid.map((reel, index) => reel.includes("wild") ? index : -1).filter((i) => i >= 0);
  const expandedWildColumns = wildColumns.filter(() => randomUnit() < 0.5);
  for (const reel of expandedWildColumns) for (let row = 0; row < 3; row++) grid[reel][row] = "wild";
  const wins = evaluateWays(grid);
  let totalPP = wins.reduce((sum, win) => sum + win.pp, 0);
  let jackpot: { type: "mini" | "minor" | "major" | "grand"; amount: number } | null = null;
  if (jackpotCount >= 3) {
    const amount = 30 + randomInt(271);
    jackpot = { type: amount < 90 ? "mini" : amount < 170 ? "minor" : amount < 240 ? "major" : "grand", amount };
    totalPP += amount;
  }
  const freeSpinsAwarded = scatterCount >= 5 ? 15 : scatterCount === 4 ? 10 : scatterCount === 3 ? 6 : 0;
  const stickyWildPositions: Position[] = grid.flatMap((reel, reelIndex) =>
    reel.map((id, rowIndex) => id === "wild"
      && !wildColumns.includes(reelIndex)
      && !stickyPositions.some(([column, row]) => column === reelIndex && row === rowIndex)
      ? [reelIndex, rowIndex] as Position : null)
      .filter((position): position is Position => position !== null)
  );
  return {
    grid, initialGrid, hazardReveals, hazardResolvedGrid, wins, totalPP,
    xpGained: 1, jackpot, freeSpinsAwarded, bonusAwarded: null,
    scatterCount, radiationSweepCount, bonusReelCount, hazardPositions,
    stickyWildPositions, expandedWildColumns, potFull: false,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) throw new Error("Server configuration incomplete");
    const authClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
    const { data: { user }, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !user) return json({ error: "Invalid session" }, 401);
    const body = await req.json();
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

    if (body?.action === "get_state") {
      const { error: resetError } = await admin.rpc("ensure_reactor_reels_daily_reset", { p_user_id: user.id });
      if (resetError) throw resetError;
      const { error: resetError } = await admin.rpc("ensure_reactor_reels_daily_reset", { p_user_id: user.id });
    if (resetError) throw resetError;
    const [{ data: profile, error: profileError }, { data: reelState, error: stateError }] = await Promise.all([
        admin.from("user_profiles").select("data").eq("id", user.id).single(),
        admin.from("reactor_reels_state").select("free_spins_remaining,sticky_wild_positions,pending_risk_stake,pending_risk_outcome,pending_risk_request_id").eq("user_id", user.id).maybeSingle(),
      ]);
      if (profileError || !profile) throw new Error("Player profile not found");
      if (stateError) throw stateError;
      const player = profile.data ?? {};
      return json({
        spinsRemaining: Number(player.spinsRemaining ?? 0),
        lockedPotPP: Number(player.lockedPotPP ?? 0),
        xp: Number(player.xp ?? 0),
        freeSpinsClaimed: player.dailySpinRewardClaimedOn === new Date().toISOString().slice(0, 10),
        pendingRiskStake: reelState?.pending_risk_stake ?? null,
        pendingRiskOutcome: reelState?.pending_risk_outcome ?? null,
        pendingRiskRequestId: reelState?.pending_risk_request_id ?? null,
        freeSpinsRemaining: reelState?.free_spins_remaining ?? 0,
        stickyWildPositions: reelState?.sticky_wild_positions ?? [],
      });
    }

    if (body?.action === "claim_daily_bonus") {
      const { error: resetError } = await admin.rpc("ensure_reactor_reels_daily_reset", { p_user_id: user.id });
      if (resetError) throw resetError;
      const { data: reward, error: rewardError } = await admin.rpc("claim_reactor_reels_daily_spins", {
        p_user_id: user.id,
      });
      if (rewardError) {
        const status = rewardError.message?.includes("already claimed") ? 409 : 400;
        return json({ error: rewardError.message }, status);
      }
      return json(reward);
    }

    if (body?.action === "claim_mystery_spins") {
      const { error: resetError } = await admin.rpc("ensure_reactor_reels_daily_reset", { p_user_id: user.id });
      if (resetError) throw resetError;
      const requestId = String(body?.requestId ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return json({ error: "A valid reward requestId is required" }, 400);
      }
      const { data: reward, error: rewardError } = await admin.rpc("claim_reactor_reels_mystery_spins", {
        p_user_id: user.id,
        p_request_id: requestId,
      });
      if (rewardError) return json({ error: rewardError.message }, 400);
      return json(reward);
    }

    if (body?.action === "claim_spin_reward") {
      const { error: resetError } = await admin.rpc("ensure_reactor_reels_daily_reset", { p_user_id: user.id });
      if (resetError) throw resetError;
      const rewardKey = String(body?.rewardKey ?? "");
      const { data: reward, error: rewardError } = await admin.rpc("claim_reactor_reels_spin_reward", {
        p_user_id: user.id,
        p_reward_key: rewardKey,
      });
      if (rewardError) return json({ error: rewardError.message }, 400);
      return json(reward);
    }

    if (body?.action === "claim_all_missions_base") {
      const { data: claim, error: claimError } = await admin.rpc("claim_reactor_reels_all_missions_base", {
        p_user_id: user.id,
      });
      if (claimError) return json({ error: claimError.message }, 400);
      return json(claim);
    }

    if (body?.action === "open_cache_box") {
      const requestId = String(body?.requestId ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return json({ error: "A valid cache requestId is required" }, 400);
      }
      const tier = String(body?.tier ?? "");
      const viaAd = body?.viaAd === true;
      const { data: cache, error: cacheError } = await admin.rpc("claim_reactor_reels_cache_box", {
        p_user_id: user.id,
        p_request_id: requestId,
        p_tier: tier,
        p_via_ad: viaAd,
      });
      if (cacheError) return json({ error: cacheError.message }, 400);
      return json(cache);
    }

    if (body?.action === "bank_radiation_sweep") {
      const requestId = String(body?.requestId ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return json({ error: "A valid Radiation Sweep requestId is required" }, 400);
      }
      const { data: banked, error: bankError } = await admin.rpc("bank_reactor_reels_sweep_rewards", {
        p_user_id: user.id,
        p_request_id: requestId,
        p_pp: Number(body?.pp),
        p_spins: Number(body?.spins),
        p_xp: Number(body?.xp),
      });
      if (bankError) return json({ error: bankError.message }, 400);
      return json(banked);
    }

    if (body?.action === "play_plinko") {
      const requestId = String(body?.requestId ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return json({ error: "A valid Plinko requestId is required" }, 400);
      }
      const { data: result, error: resultError } = await admin.rpc("settle_reactor_reels_plinko", {
        p_user_id: user.id,
        p_request_id: requestId,
      });
      if (resultError) return json({ error: resultError.message }, 400);
      return json(result);
    }

    if (body?.action === "unlock_vault") {
      const requestId = String(body?.requestId ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return json({ error: "A valid vault unlock requestId is required" }, 400);
      }
      const { data: result, error: resultError } = await admin.rpc("unlock_reactor_reels_vault", {
        p_user_id: user.id,
        p_request_id: requestId,
      });
      if (resultError) return json({ error: resultError.message }, 400);
      return json(result);
    }

    const requestId = String(body?.requestId ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return json({ error: "A valid requestId is required" }, 400);
    }

    const [{ data: profile, error: profileError }, { data: reelState, error: stateError }] = await Promise.all([
      admin.from("user_profiles").select("data").eq("id", user.id).single(),
      admin.from("reactor_reels_state").select("free_spins_remaining,sticky_wild_positions,pending_risk_stake").eq("user_id", user.id).maybeSingle(),
    ]);
    if (profileError || !profile) throw new Error("Player profile not found");
    if (stateError) throw stateError;
    if (reelState?.pending_risk_stake != null) return json({ error: "Resolve the pending Risk Wheel before spinning" }, 409);

    const stickyPositions = (reelState?.sticky_wild_positions ?? []) as Position[];
    const result = makeSpin(stickyPositions);
    const data = profile.data ?? {};
    let settledPP = result.totalPP;
    const now = Date.now();
    if (Number(data.potAccelUntil ?? 0) > now) settledPP *= 2;
    if (Number(data.hotStreakUntil ?? 0) > now) settledPP = Math.floor(settledPP * 1.5);

    const { data: settlement, error: settlementError } = await admin.rpc("settle_reactor_reels_spin", {
      p_user_id: user.id,
      p_request_id: requestId,
      p_result: { ...result, settledPP },
      p_sticky_wild_positions: result.stickyWildPositions,
      p_free_spins_awarded: result.freeSpinsAwarded,
      p_pending_risk_stake: settledPP,
    });
    if (settlementError) {
      const status = settlementError.message?.includes("No Toxic Twists") ? 409 : 400;
      return json({ error: settlementError.message }, status);
    }
    return json(settlement);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error";
    return json({ error: message }, 400);
  }
});