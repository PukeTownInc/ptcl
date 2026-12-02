import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameState, MissionState, WithdrawalRecord, CacheBoxTier, CacheBoxReward, SpinResult } from './types';
import {
  ALL_MISSIONS_BONUS,
  DAILY_XP_BONUS_CAP,
  DAILY_XP_FREE_CAP,
  FREE_SPINS_BASE,
  FREE_SPINS_DAILY_BONUS,
  MIN_UNLOCK_PP,
  MISSIONS,
  PLINKO_MULTIPLIERS,
} from './constants';
import { supabase } from './lib/supabase';

function todayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  const da = new Date(a + 'T00:00:00Z').getTime();
  const db = new Date(b + 'T00:00:00Z').getTime();
  return Math.round((db - da) / 86400000);
}

function computeStreakReset(state: GameState, today: string): string | null {
  const lastClaim = state.lastStreakClaimDate;
  if (!lastClaim) return state.lastStreakClaimDate;
  const gap = daysBetween(lastClaim, today);
  if (gap >= 2) return null;
  return lastClaim;
}

function defaultState(): GameState {
  return {
    xp: 0,
    lockedPotPP: 0,
    withdrawablePP: 0,
    totalEarnedPP: 0,
    spinsRemaining: FREE_SPINS_BASE,
    freeSpinsClaimed: false,
    dailyBoostClaimed: false,
    dailyAdVideosWatched: 0,
    dailyUnlocksUsed: 0,
    dailyXpFree: 0,
    dailyXpBonus: 0,
    dailyDoubleUps: 0,
    dailyExtraLucky: 0,
    dailyHotStreak: 0,
    dailyMysteryPacks: 0,
    dailyPotAccel: 0,
    dailyXpBoosts: 0,
    xpBoostUntil: null,
    hotStreakUntil: null,
    potAccelUntil: null,
    doubleUpPending: null,
    extraLuckyPending: false,
    missions: { spins: 0, adsWatched: 0, wheelSpins: 0, roadmapDailyGiftClaimed: false, allClaimed: false },
    dailyMissionClaims: [],
    allMissionsBonusClaimed: false,
    allMissionsAdBonusClaimed: false,
    ppEarnedToday: 0,
    streakDay: 0,
    streakClaimedToday: false,
    streakAdWatchedToday: false,
    lastStreakClaimDate: null,
    bestStreak: 0,
    streakPPBoostUntil: null,
    referrals: 0,
    loginStreak: 0,
    lastLogin: null,
    lastWithdraw: null,
    faucetpayEmail: '',
    withdrawalHistory: [],
    lastReset: todayUTC(),
    spinsToday: 0,
    totalSpins: 0,
    jackpotWins: 0,
    leaderboardClaims: {},
    leaderboardPeriodStarts: {},
    flagsClaimedOn: todayUTC(),
    monthlyResetDate: todayUTC(),
    lastFreeCacheClaimDate: null,
    blueCacheAdClaims: 0,
    blueCacheClaimedToday: false,
    purpleCacheAdClaimedDate: null,
    jackpotFragments: 0,
  };
}

function emptyMissions(): MissionState {
  return { spins: 0, adsWatched: 0, wheelSpins: 0, roadmapDailyGiftClaimed: false, allClaimed: false };
}

function dailyResetIfNeeded(state: GameState): GameState {
  const today = todayUTC();
  if (state.lastReset === today) return state;

  let loginStreak = state.loginStreak;
  let lastLogin = state.lastLogin;
  if (state.lastLogin) {
    const gap = daysBetween(state.lastLogin, today);
    if (gap > 1) loginStreak = 0;
  }

  return {
    ...state,
    spinsRemaining: FREE_SPINS_BASE,
    freeSpinsClaimed: false,
    dailyBoostClaimed: false,
    dailyAdVideosWatched: 0,
    dailyUnlocksUsed: 0,
    dailyXpFree: 0,
    dailyXpBonus: 0,
    dailyExtraLucky: 0,
    dailyHotStreak: 0,
    dailyMysteryPacks: 0,
    dailyPotAccel: 0,
    dailyXpBoosts: 0,
    xpBoostUntil: null,
    hotStreakUntil: null,
    potAccelUntil: null,
    doubleUpPending: null,
    extraLuckyPending: false,
    missions: emptyMissions(),
    dailyMissionClaims: [],
    allMissionsBonusClaimed: false,
    allMissionsAdBonusClaimed: false,
    ppEarnedToday: 0,
    streakClaimedToday: false,
    streakAdWatchedToday: false,
    streakDay: computeStreakReset(state, today) === null ? 0 : state.streakDay,
    lastReset: today,
    spinsToday: 0,
    loginStreak,
    lastLogin,
    lastStreakClaimDate: computeStreakReset(state, today),
    blueCacheAdClaims: 0,
    blueCacheClaimedToday: false,
    purpleCacheAdClaimedDate: null,
  };
}

export function useGameState(userId: string | null) {
  const [state, setState] = useState<GameState | null>(null);
  const [cloudLoading, setCloudLoading] = useState(true);
  const [cloudLoadError, setCloudLoadError] = useState<string | null>(null);
  const [cloudSaveError, setCloudSaveError] = useState<string | null>(null);
  const stateRef = useRef<GameState | null>(null);
  // Serialize writes so a slower, older request can never overwrite a newer balance.
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!userId) {
      setState(null);
      stateRef.current = null;
      setCloudLoadError(null);
      setCloudSaveError(null);
      setCloudLoading(false);
      return;
    }

    let cancelled = false;
    setCloudLoading(true);
    setCloudLoadError(null);
    setCloudSaveError(null);

    (async () => {
      try {
        // The server owns the daily spin reset; hydrate it before reading profile progress.
        const { error: resetError } = await supabase.functions.invoke('reactor-reels-spin', {
          body: { action: 'get_state' },
        });
        if (resetError) throw resetError;
        const { data, error } = await supabase
          .from('user_profiles')
          .select('data')
          .eq('id', userId)
          .maybeSingle();

        if (cancelled) return;

        if (error) throw error;

        if (data?.data) {
          const merged = { ...defaultState(), ...(data.data as Partial<GameState>) };
          const reset = dailyResetIfNeeded(merged);
          setState(reset);
          stateRef.current = reset;
        } else {
          // Only create a new profile when the read succeeded and confirmed no row exists.
          const fresh = dailyResetIfNeeded(defaultState());
          const { error: createError } = await supabase.from('user_profiles').upsert({
            id: userId,
            data: fresh,
          });
          if (createError) throw createError;
          if (cancelled) return;
          setState(fresh);
          stateRef.current = fresh;
        }
      } catch (err) {
        console.error('Cloud load failed; saved balances were not replaced:', err);
        if (!cancelled) {
          setState(null);
          stateRef.current = null;
          setCloudLoadError('Unable to load your saved balances. No new balances have been written. Please refresh and try again.');
        }
      } finally {
        if (!cancelled) setCloudLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [userId]);

  useEffect(() => {
    if (!userId || !state || cloudLoading) return;

    // Save immediately (no debounce window) and serialize snapshots in state order.
    // Supabase returns write failures in { error }; they must be checked explicitly.
    const snapshot = state;
    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        // Save only non-economy progress. PP, spins and withdrawal fields are
        // deliberately excluded by the database function and can only be changed
        // by trusted server-side economy actions.
        const { data, error } = await supabase.rpc('save_player_progress', {
          p_user_id: userId,
          p_progress: snapshot,
        });
        if (error) throw error;
        if (data !== true) throw new Error('Player progress row was not updated.');
        setCloudSaveError(null);
      })
      .catch((err: unknown) => {
        console.error('Cloud save failed:', err);
        setCloudSaveError('Your latest balance could not be saved to the cloud. Keep this page open and try again before refreshing.');
      });
  }, [state, userId, cloudLoading]);

  const updateState = useCallback((updater: (prev: GameState) => GameState) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      stateRef.current = next;
      return next;
    });
  }, []);

  const addXP = useCallback((baseXp: number, viaAd: boolean, skipDailyCap = false) => {
    updateState((prev) => {
      const xpToAdd = baseXp;
      if (skipDailyCap) {
        return { ...prev, xp: prev.xp + xpToAdd, dailyXpFree: prev.dailyXpFree + xpToAdd };
      }

      const freeRemaining = Math.max(0, DAILY_XP_FREE_CAP - prev.dailyXpFree);
      const bonusRemaining = Math.max(0, DAILY_XP_BONUS_CAP - prev.dailyXpBonus);

      if (viaAd) {
        const freePart = Math.min(xpToAdd, freeRemaining);
        const bonusPart = Math.min(Math.max(xpToAdd - freePart, 0), bonusRemaining);
        return { ...prev, xp: prev.xp + freePart + bonusPart, dailyXpFree: prev.dailyXpFree + freePart, dailyXpBonus: prev.dailyXpBonus + bonusPart };
      } else {
        const actual = Math.min(xpToAdd, freeRemaining);
        return { ...prev, xp: prev.xp + actual, dailyXpFree: prev.dailyXpFree + actual };
      }
    });
  }, [updateState]);

  const addPP = useCallback((pp: number) => {
    updateState((prev) => {
      const newPot = Math.min(prev.lockedPotPP + pp, 500000);
      return {
        ...prev,
        lockedPotPP: newPot,
        totalEarnedPP: prev.totalEarnedPP + pp,
        ppEarnedToday: prev.ppEarnedToday + pp,
      };
    });
  }, [updateState]);

  const isPotFull = useCallback((): boolean => {
    return !!stateRef.current && stateRef.current.lockedPotPP >= 500000;
  }, []);

  const unlockPot = useCallback(() => {
    updateState((prev) => {
      if (prev.lockedPotPP < MIN_UNLOCK_PP) return prev;
      const moved = prev.lockedPotPP;
      return { ...prev, lockedPotPP: 0, withdrawablePP: prev.withdrawablePP + moved, dailyUnlocksUsed: prev.dailyUnlocksUsed + 1 };
    });
  }, [updateState]);

  const recordSpin = useCallback((consumeSpin = true) => {
    updateState((prev) => {
      const xpToAdd = 1;
      return {
        ...prev,
        spinsRemaining: consumeSpin ? Math.max(0, prev.spinsRemaining - 1) : prev.spinsRemaining,
        spinsToday: prev.spinsToday + 1,
        totalSpins: prev.totalSpins + 1,
        missions: { ...prev.missions, spins: prev.missions.spins + 1 },
        xp: prev.xp + xpToAdd,
        dailyXpFree: prev.dailyXpFree + xpToAdd,
      };
    });
  }, [updateState]);

  const addSpins = useCallback((n: number) => {
    updateState((prev) => ({ ...prev, spinsRemaining: prev.spinsRemaining + n }));
  }, [updateState]);

  const claimSpinReward = useCallback(async (rewardKey: string): Promise<number> => {
    const { data, error } = await supabase.functions.invoke('reactor-reels-spin', {
      body: { action: 'claim_spin_reward', rewardKey },
    });
    if (error) throw error;
    const grantedSpins = Number(data?.grantedSpins);
    const spinsRemaining = Number(data?.spinsRemaining);
    if (!Number.isInteger(grantedSpins) || grantedSpins <= 0 || !Number.isInteger(spinsRemaining)) {
      throw new Error('The server returned an invalid spin reward.');
    }
    updateState((prev) => ({ ...prev, spinsRemaining }));
    return grantedSpins;
  }, [updateState]);

  const bankRadiationSweep = useCallback(async (
    rewards: { pp: number; spins: number; xp: number },
    requestId: string,
  ) => {
    const { data, error } = await supabase.functions.invoke('reactor-reels-spin', {
      body: { action: 'bank_radiation_sweep', requestId, ...rewards },
    });
    if (error) throw error;
    if (![data?.spinsRemaining, data?.lockedPotPP, data?.xpTotal].every((v) => Number.isFinite(Number(v)))) {
      throw new Error('The server returned an invalid Radiation Sweep settlement.');
    }
    updateState((prev) => ({
      ...prev,
      spinsRemaining: Number(data.spinsRemaining),
      lockedPotPP: Number(data.lockedPotPP),
      xp: Number(data.xpTotal),
      totalEarnedPP: Number(data.totalEarnedPP ?? prev.totalEarnedPP),
      ppEarnedToday: Number(data.ppEarnedToday ?? prev.ppEarnedToday),
      dailyXpFree: Number(data.dailyXpFree ?? prev.dailyXpFree),
    }));
    return { pp: Number(data.pp), spins: Number(data.spins), xp: Number(data.xp) };
  }, [updateState]);

  const watchAd = useCallback(() => {
    updateState((prev) => ({
      ...prev,
      dailyAdVideosWatched: prev.dailyAdVideosWatched + 1,
      missions: { ...prev.missions, adsWatched: prev.missions.adsWatched + 1 },
    }));
  }, [updateState]);

  const claimDailyBonusSpins = useCallback(async (): Promise<number> => {
    const { data, error } = await supabase.functions.invoke('reactor-reels-spin', {
      body: { action: 'claim_daily_bonus' },
    });
    if (error) throw error;
    const spinsRemaining = Number(data?.spinsRemaining);
    const grantedSpins = Number(data?.grantedSpins);
    if (!Number.isFinite(spinsRemaining) || !Number.isFinite(grantedSpins) || grantedSpins !== FREE_SPINS_DAILY_BONUS) {
      throw new Error('The server returned an invalid daily spin reward.');
    }
    updateState((prev) => ({
      ...prev,
      spinsRemaining,
      freeSpinsClaimed: true,
    }));
    return grantedSpins;
  }, [updateState]);

  const claimDailyBoost = useCallback(() => {
    updateState((prev) => prev.dailyBoostClaimed ? prev : { ...prev, dailyBoostClaimed: true, spinsRemaining: prev.spinsRemaining });
  }, [updateState]);

  const claimRoadmapDailyGift = useCallback(() => {
    let accepted = false;
    updateState((prev) => {
      if (prev.missions.roadmapDailyGiftClaimed) return prev;
      accepted = true;
      return { ...prev, missions: { ...prev.missions, roadmapDailyGiftClaimed: true } };
    });
    return accepted;
  }, [updateState]);

  const canClaimFreeCache = useCallback((): boolean => {
    return !!stateRef.current && stateRef.current.lastFreeCacheClaimDate !== todayUTC();
  }, []);

  const canClaimBlueCacheViaAd = useCallback((): boolean => {
    return !!stateRef.current && stateRef.current.blueCacheAdClaims < 2;
  }, []);

  const canClaimPurpleCacheViaAd = useCallback((): boolean => {
    const today = todayUTC();
    return !!stateRef.current && stateRef.current.purpleCacheAdClaimedDate !== today;
  }, []);

  const openCacheBox = useCallback(async (
    tier: CacheBoxTier,
    viaAd = false,
    requestId: string,
  ): Promise<{ ok: boolean; reward: CacheBoxReward }> => {
    const { data, error } = await supabase.functions.invoke('reactor-reels-spin', {
      body: { action: 'open_cache_box', tier, viaAd, requestId },
    });
    if (error) throw error;
    const reward = data?.reward as CacheBoxReward | undefined;
    if (!reward || !Number.isInteger(Number(data?.spinsRemaining))
      || !Number.isFinite(Number(data?.lockedPotPP))
      || !Number.isFinite(Number(data?.xp))
      || !Number.isInteger(Number(data?.jackpotFragments))) {
      throw new Error('The server returned an invalid cache reward.');
    }
    updateState((prev) => ({
      ...prev,
      spinsRemaining: Number(data.spinsRemaining),
      lockedPotPP: Number(data.lockedPotPP),
      xp: Number(data.xp),
      jackpotFragments: Number(data.jackpotFragments),
      totalEarnedPP: Number(data.totalEarnedPP ?? prev.totalEarnedPP),
      ppEarnedToday: Number(data.ppEarnedToday ?? prev.ppEarnedToday),
      dailyXpFree: Number(data.dailyXpFree ?? prev.dailyXpFree),
      lastFreeCacheClaimDate: data.lastFreeCacheClaimDate ?? prev.lastFreeCacheClaimDate,
      blueCacheAdClaims: Number(data.blueCacheAdClaims ?? prev.blueCacheAdClaims),
      purpleCacheAdClaimedDate: data.purpleCacheAdClaimedDate ?? prev.purpleCacheAdClaimedDate,
      blueCacheClaimedToday: data.blueCacheClaimedToday ?? prev.blueCacheClaimedToday,
    }));
    return { ok: true, reward };
  }, [updateState]);

  const playPlinko = useCallback((betPP: number, chosenPocketIndex?: number): { ok: boolean; pocketIndex: number; multiplier: number; payoutPP: number } => {
    if (!stateRef.current || stateRef.current.lockedPotPP < betPP) {
      return { ok: false, pocketIndex: 0, multiplier: 0, payoutPP: 0 };
    }

    let pocketIndex: number;
    if (chosenPocketIndex !== undefined) {
      pocketIndex = chosenPocketIndex;
    } else {
      let pos = 3.5;
      for (let row = 0; row < 8; row++) {
        pos += Math.random() < 0.5 ? -0.5 : 0.5;
      }
      pocketIndex = Math.max(0, Math.min(7, Math.round(pos)));
    }

    const multiplier = PLINKO_MULTIPLIERS[pocketIndex];
    const payoutPP = Math.round(betPP * multiplier);

    updateState((prev) => {
      if (prev.lockedPotPP < betPP) return prev;
      return {
        ...prev,
        lockedPotPP: Math.min(prev.lockedPotPP - betPP + payoutPP, 500000),
        totalEarnedPP: prev.totalEarnedPP + Math.max(0, payoutPP - betPP),
        ppEarnedToday: prev.ppEarnedToday + Math.max(0, payoutPP - betPP),
      };
    });

    return { ok: true, pocketIndex, multiplier, payoutPP };
  }, [updateState]);

  const loginCheck = useCallback(() => {
    updateState((prev) => {
      const today = todayUTC();
      if (prev.lastLogin === today) return prev;

      let streakDay = prev.streakDay;
      if (prev.lastStreakClaimDate) {
        const gap = daysBetween(prev.lastStreakClaimDate, today);
        if (gap >= 2) streakDay = 0;
      }

      const bestStreak = Math.max(prev.bestStreak, streakDay);
      return { ...prev, lastLogin: today, streakDay, streakClaimedToday: false, bestStreak };
    });
  }, [updateState]);

  const setFaucetpayEmail = useCallback((email: string) => {
    updateState((prev) => ({ ...prev, faucetpayEmail: email }));
  }, [updateState]);

  const adjustWithdrawablePP = useCallback((delta: number) => {
    updateState((prev) => ({ ...prev, withdrawablePP: Math.max(0, prev.withdrawablePP + delta) }));
  }, [updateState]);

  const recordWithdrawal = useCallback((rec: WithdrawalRecord) => {
    updateState((prev) => ({
      ...prev,
      withdrawablePP: Math.max(0, prev.withdrawablePP - rec.amountPP),
      lastWithdraw: Date.now(),
      withdrawalHistory: [rec, ...prev.withdrawalHistory].slice(0, 50),
    }));
  }, [updateState]);

  const activateXPBoost = useCallback(() => {
    updateState((prev) => ({ ...prev, dailyXpBoosts: prev.dailyXpBoosts + 1, xpBoostUntil: Date.now() + 3600000 }));
  }, [updateState]);

  const activateHotStreak = useCallback(() => {
    updateState((prev) => ({ ...prev, dailyHotStreak: prev.dailyHotStreak + 1, hotStreakUntil: Date.now() + 10 * 60000 }));
  }, [updateState]);

  const activatePotAccel = useCallback(() => {
    updateState((prev) => ({ ...prev, dailyPotAccel: prev.dailyPotAccel + 1, potAccelUntil: Date.now() + 5 * 60000 }));
  }, [updateState]);

  const useDoubleUp = useCallback(() => {
    updateState((prev) => ({
      ...prev,
      doubleUpPending: null,
      missions: { ...prev.missions, wheelSpins: prev.missions.wheelSpins + 1 },
    }));
  }, [updateState]);

  const useExtraLucky = useCallback(() => {
    updateState((prev) => ({
      ...prev,
      dailyExtraLucky: prev.dailyExtraLucky + 1,
      extraLuckyPending: false,
      spinsRemaining: prev.spinsRemaining,
    }));
  }, [updateState]);

  const syncReactorSpinReward = useCallback((spinsRemaining: number) => {
    updateState((prev) => ({ ...prev, spinsRemaining }));
  }, [updateState]);

  const setDoubleUpPending = useCallback((pp: number) => {
    updateState((prev) => ({ ...prev, doubleUpPending: pp }));
  }, [updateState]);

  const syncReactorSpinSettlement = useCallback((settlement: {
    spinsRemaining: number;
    lockedPotPP: number;
    xp: number;
    payoutPP: number;
    pendingRiskStake: number | null;
    jackpot: SpinResult['jackpot'];
  }) => {
    updateState((prev) => ({
      ...prev,
      spinsRemaining: settlement.spinsRemaining,
      lockedPotPP: settlement.lockedPotPP,
      xp: settlement.xp,
      totalEarnedPP: prev.totalEarnedPP + settlement.payoutPP,
      ppEarnedToday: prev.ppEarnedToday + settlement.payoutPP,
      doubleUpPending: settlement.pendingRiskStake,
      spinsToday: prev.spinsToday + 1,
      totalSpins: prev.totalSpins + 1,
      dailyXpFree: prev.dailyXpFree + 1,
      missions: { ...prev.missions, spins: prev.missions.spins + 1 },
      jackpotWins: prev.jackpotWins + (settlement.jackpot ? 1 : 0),
    }));
  }, [updateState]);

  const hydrateReactorReelsState = useCallback((snapshot: {
    spinsRemaining: number;
    lockedPotPP: number;
    xp: number;
    pendingRiskStake: number | null;
    freeSpinsClaimed?: boolean;
  }) => {
    updateState((prev) => ({
      ...prev,
      spinsRemaining: snapshot.spinsRemaining,
      lockedPotPP: snapshot.lockedPotPP,
      xp: snapshot.xp,
      freeSpinsClaimed: snapshot.freeSpinsClaimed ?? prev.freeSpinsClaimed,
      doubleUpPending: snapshot.pendingRiskStake,
    }));
  }, [updateState]);

  const syncReactorWheelSettlement = useCallback((snapshot: {
    lockedPotPP: number;
    totalEarnedPP: number;
    ppEarnedToday: number;
  } | null) => {
    updateState((prev) => ({
      ...prev,
      ...(snapshot ? {
        lockedPotPP: snapshot.lockedPotPP,
        totalEarnedPP: snapshot.totalEarnedPP,
        ppEarnedToday: snapshot.ppEarnedToday,
      } : {}),
      doubleUpPending: null,
      missions: { ...prev.missions, wheelSpins: prev.missions.wheelSpins + 1 },
    }));
  }, [updateState]);

  const setExtraLuckyPending = useCallback(() => {
    updateState((prev) => ({ ...prev, extraLuckyPending: true }));
  }, [updateState]);

  const claimMissionReward = useCallback((missionId: string, viaAd = false): boolean => {
    let accepted = false;
    updateState((prev) => {
      if (prev.dailyMissionClaims.includes(missionId)) return prev;
      accepted = true;
      const mission = MISSIONS.find(m => m.id === missionId);
      if (!mission) return { ...prev, dailyMissionClaims: [...prev.dailyMissionClaims, missionId] };

      const xpValue = viaAd ? mission.adXp : mission.baseXp;
      const spinsToAdd = viaAd ? mission.adSpins : 0;
      return {
        ...prev,
        dailyMissionClaims: [...prev.dailyMissionClaims, missionId],
        xp: prev.xp + xpValue,
        dailyXpFree: prev.dailyXpFree + xpValue,
        spinsRemaining: prev.spinsRemaining,
      };
    });
    return accepted;
  }, [updateState]);

  const claimAllMissionsBonus = useCallback(async (): Promise<boolean> => {
    const { data, error } = await supabase.functions.invoke('reactor-reels-spin', {
      body: { action: 'claim_all_missions_base' },
    });
    if (error) throw error;
    if (data?.claimed !== true) throw new Error('The server did not confirm the mission bonus.');
    let accepted = false;
    updateState((prev) => {
      if (prev.allMissionsBonusClaimed) return prev;
      accepted = true;
      return { ...prev, allMissionsBonusClaimed: true };
    });
    return accepted;
  }, [updateState]);

  const claimAllMissionsAdBonus = useCallback((): boolean => {
    let accepted = false;
    updateState((prev) => {
      if (prev.allMissionsAdBonusClaimed) return prev;
      accepted = true;
      const { adXp, adSpins } = ALL_MISSIONS_BONUS;
      return {
        ...prev,
        allMissionsAdBonusClaimed: true,
        xp: prev.xp + adXp,
        dailyXpBonus: prev.dailyXpBonus + adXp,
        spinsRemaining: prev.spinsRemaining,
      };
    });
    return accepted;
  }, [updateState]);

  const claimStreakRewardViaAd = useCallback((reward: { spins: number; xp: number; ppBoost?: boolean }) => {
    updateState((prev) => {
      if (prev.streakClaimedToday) return prev;
      const newStreakDay = prev.streakDay >= 7 ? 1 : prev.streakDay + 1;
      const bestStreak = Math.max(prev.bestStreak, newStreakDay);
      return {
        ...prev,
        streakDay: newStreakDay,
        streakClaimedToday: true,
        streakAdWatchedToday: true,
        lastStreakClaimDate: todayUTC(),
        bestStreak,
        spinsRemaining: prev.spinsRemaining,
        xp: prev.xp + reward.xp,
        dailyXpBonus: prev.dailyXpBonus + reward.xp,
        dailyAdVideosWatched: prev.dailyAdVideosWatched + 1,
        missions: { ...prev.missions, adsWatched: prev.missions.adsWatched + 1 },
        streakPPBoostUntil: reward.ppBoost ? Date.now() + 24 * 60 * 60 * 1000 : prev.streakPPBoostUntil,
      };
    });
  }, [updateState]);

  const recordReferral = useCallback(() => {
    updateState((prev) => ({ ...prev, referrals: prev.referrals + 1 }));
  }, [updateState]);

  const recordJackpot = useCallback(() => {
    updateState((prev) => ({ ...prev, jackpotWins: prev.jackpotWins + 1 }));
  }, [updateState]);

  const claimLeaderboardPrize = useCallback((key: string, xp: number, pp: number, rewardType: 'xp' | 'pp') => {
    updateState((prev) => {
      if (prev.leaderboardClaims[key]) return prev;
      if (rewardType === 'xp') {
        return { ...prev, xp: prev.xp + xp, dailyXpBonus: prev.dailyXpBonus + xp, leaderboardClaims: { ...prev.leaderboardClaims, [key]: true } };
      }
      const newPot = Math.min(prev.lockedPotPP + pp, 500000);
      return { ...prev, lockedPotPP: newPot, totalEarnedPP: prev.totalEarnedPP + pp, ppEarnedToday: prev.ppEarnedToday + pp, leaderboardClaims: { ...prev.leaderboardClaims, [key]: true } };
    });
  }, [updateState]);

  const resetLeaderboardClaims = useCallback((keys: string[]) => {
    updateState((prev) => {
      const claims = { ...prev.leaderboardClaims };
      for (const k of keys) delete claims[k];
      return { ...prev, leaderboardClaims: claims };
    });
  }, [updateState]);

  const resetAll = useCallback(() => {
    const fresh = dailyResetIfNeeded(defaultState());
    fresh.lastLogin = todayUTC();
    fresh.loginStreak = 1;
    fresh.streakDay = 0;
    fresh.lastStreakClaimDate = null;
    setState(fresh);
    stateRef.current = fresh;
  }, []);

  return useMemo(() => ({
    state,
    cloudLoading, cloudLoadError, cloudSaveError,
    addXP, addPP, isPotFull, unlockPot,
    recordSpin, addSpins, claimSpinReward, bankRadiationSweep, watchAd, claimDailyBonusSpins, claimDailyBoost,
    claimRoadmapDailyGift, loginCheck, setFaucetpayEmail, adjustWithdrawablePP, recordWithdrawal,
    activateXPBoost, activateHotStreak, activatePotAccel, useDoubleUp,
    useExtraLucky, syncReactorSpinReward, setDoubleUpPending, syncReactorSpinSettlement, hydrateReactorReelsState, syncReactorWheelSettlement, setExtraLuckyPending,
    claimMissionReward, claimAllMissionsBonus, claimAllMissionsAdBonus,
    claimStreakRewardViaAd, recordReferral, recordJackpot, claimLeaderboardPrize,
    resetLeaderboardClaims, resetAll,
    canClaimFreeCache, canClaimBlueCacheViaAd, canClaimPurpleCacheViaAd, openCacheBox,
    playPlinko,
  }), [
    state, cloudLoading, cloudLoadError, cloudSaveError,
    addXP, addPP, isPotFull, unlockPot,
    recordSpin, addSpins, claimSpinReward, watchAd, claimDailyBonusSpins, claimDailyBoost,
    claimRoadmapDailyGift, loginCheck, setFaucetpayEmail, adjustWithdrawablePP, recordWithdrawal,
    activateXPBoost, activateHotStreak, activatePotAccel, useDoubleUp,
    useExtraLucky, syncReactorSpinReward, setDoubleUpPending, syncReactorSpinSettlement, hydrateReactorReelsState, syncReactorWheelSettlement, setExtraLuckyPending,
    claimMissionReward, claimAllMissionsBonus, claimAllMissionsAdBonus,
    claimStreakRewardViaAd, recordReferral, recordJackpot, claimLeaderboardPrize,
    resetLeaderboardClaims, resetAll,
    canClaimFreeCache, canClaimBlueCacheViaAd, canClaimPurpleCacheViaAd, openCacheBox,
    playPlinko,
  ]);
}

export function isXPBoostActive(s: GameState): boolean { return !!s.xpBoostUntil && s.xpBoostUntil > Date.now(); }
export function isStreakPPBoostActive(s: GameState): boolean { return !!s.streakPPBoostUntil && s.streakPPBoostUntil > Date.now(); }
export function isHotStreakActive(s: GameState): boolean { return !!s.hotStreakUntil && s.hotStreakUntil > Date.now(); }
export function isPotAccelActive(s: GameState): boolean { return !!s.potAccelUntil && s.potAccelUntil > Date.now(); }

export type GameActions = ReturnType<typeof useGameState>;
