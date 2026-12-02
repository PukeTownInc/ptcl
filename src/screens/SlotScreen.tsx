import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Flame, Timer } from 'lucide-react';
import type { GameState, Screen, SpinResult, SymbolId } from '../types';
import { MIN_UNLOCK_PP, SYMBOLS, formatPP } from '../constants';
import * as engine from '../slotEngine';
import type { GameActions } from '../useGameState';
import { isHotStreakActive, isPotAccelActive } from '../useGameState';
import { useToast } from '../components/Toast';
import { AdModal } from '../components/AdModal';
import { SpinWheelModal, type WheelOutcome } from '../components/SpinWheelModal';
import { RadiationSweepScreen } from '../components/RadiationSweepScreen';
import { supabase } from '../lib/supabase';

const REEL_DISPLAY = 3;
type ReelPhase = 'idle' | 'spinning' | 'stopped';
type SpinHistoryEntry =
  | { kind: 'spin'; pp: number; symbols: string[]; grid: SymbolId[][]; winCells: [number, number][]; winPaths: [number, number][][]; multiplied?: boolean; multiplier?: string | null }
  | { kind: 'double'; pp: number }
  | { kind: 'half'; pp: number }
  | { kind: 'safe'; pp: number }
  | { kind: 'lose'; pp: number }
  | { kind: 'forfeit'; pp: number };

const MAX_HISTORY = 20;
type SettledSpinResult = SpinResult & {
  settledPP: number;
  payoutPP: number;
  pendingRiskStake: number | null;
  freeSpinsRemaining: number;
  spinsRemaining: number;
  lockedPotPP: number;
  xp: number;
  usedFreeSpin: boolean;
};
export function SlotScreen({ state, actions }: { state: GameState; actions: GameActions; onNavigate?: (screen: Screen) => void }) {
  const toast = useToast();
  const [grid, setGrid] = useState<SymbolId[][]>(() => {
    const init: SymbolId[][] = [];
    for (let r = 0; r < 5; r++) {
      const col: SymbolId[] = [];
      for (let i = 0; i < REEL_DISPLAY; i++) col.push(engine.randomReelStrip(1)[0]);
      init.push(col);
    }
    return init;
  });
  const [spinning, setSpinning] = useState(false);
  const [spinButtonPressed, setSpinButtonPressed] = useState(false);
  const [lastResult, setLastResult] = useState<SpinResult | null>(null);
  const [winPositions, setWinPositions] = useState<Set<string>>(new Set());
  const [winPaths, setWinPaths] = useState<[number, number][][]>([]);
  const [winTraceDs, setWinTraceDs] = useState<string[]>([]);
  const [winPP, setWinPP] = useState(0);
  const [showWinToast, setShowWinToast] = useState(false);
  const [showJackpot, setShowJackpot] = useState<{ type: string; amount: number } | null>(null);
  const [showRadiationSweep, setShowRadiationSweep] = useState(false);
  const [showDoubleUp, setShowDoubleUp] = useState(false);
  const [restoredWheelResult, setRestoredWheelResult] = useState<{ requestId: string; outcome: WheelOutcome } | null>(null);
  const [featureRevealPending, setFeatureRevealPending] = useState(false);
  const featureLocked = featureRevealPending || showDoubleUp || showRadiationSweep || Boolean(state.doubleUpPending);
  const [adModal, setAdModal] = useState<null | { title: string; subtitle?: string; reward: string; onComplete: () => void }>(null);
  const [freeSpinsLeft, setFreeSpinsLeft] = useState(0);
  const mysteryRewardRequestIdRef = useRef<string | null>(null);
  const sweepBankRequestIdRef = useRef<string | null>(null);
  const [stickyWildPositions, setStickyWildPositions] = useState<[number, number][]>([]);
  const [hazardRevealPositions, setHazardRevealPositions] = useState<[number, number][]>([]);
  const [scatterRespinPending, setScatterRespinPending] = useState(false);
  const [activeWinIndex, setActiveWinIndex] = useState(0);
  const reelsRef = useRef<HTMLDivElement>(null);
  const [reelPhases, setReelPhases] = useState<ReelPhase[]>(['idle', 'idle', 'idle', 'idle', 'idle']);
  const [spinStrips, setSpinStrips] = useState<SymbolId[][]>([]);
  const stopTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [autoSpin, setAutoSpin] = useState(false);
  const turbo = false;
  const autoSpinRef = useRef(false);
  const doubleUpResolvedRef = useRef(false);
  const reelsHydratedRef = useRef(false);
  const wheelRequestIdRef = useRef<string | null>(null);
  const [spinHistory, setSpinHistory] = useState<SpinHistoryEntry[]>([]);
  const [potAccelCountdown, setPotAccelCountdown] = useState('');
  const [showPaytable, setShowPaytable] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    return () => {
      stopTimers.current.forEach(clearTimeout);
    };
  }, []);

  useEffect(() => {
    if (reelsHydratedRef.current) return;
    reelsHydratedRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('reactor-reels-spin', {
          body: { action: 'get_state' },
        });
        if (error) throw error;
        if (cancelled || !data || typeof data !== 'object') return;
        const snapshot = data as {
          spinsRemaining: number;
          lockedPotPP: number;
          xp: number;
          freeSpinsClaimed?: boolean;
          pendingRiskStake: number | null;
          pendingRiskOutcome: WheelOutcome | null;
          pendingRiskRequestId: string | null;
          freeSpinsRemaining: number;
          stickyWildPositions: [number, number][];
        };
        if (![snapshot.spinsRemaining, snapshot.lockedPotPP, snapshot.xp, snapshot.freeSpinsRemaining].every(Number.isFinite)) {
          throw new Error('Invalid saved Reactor Reels state.');
        }
        actions.hydrateReactorReelsState({
          spinsRemaining: snapshot.spinsRemaining,
          lockedPotPP: snapshot.lockedPotPP,
          xp: snapshot.xp,
          pendingRiskStake: snapshot.pendingRiskStake,
          freeSpinsClaimed: snapshot.freeSpinsClaimed,
        });
        setFreeSpinsLeft(snapshot.freeSpinsRemaining);
        setStickyWildPositions(snapshot.stickyWildPositions ?? []);
        if (snapshot.pendingRiskStake !== null && snapshot.pendingRiskStake >= 10) {
          doubleUpResolvedRef.current = false;
          setShowDoubleUp(true);
          if (snapshot.pendingRiskOutcome && snapshot.pendingRiskRequestId) {
            wheelRequestIdRef.current = snapshot.pendingRiskRequestId;
            setRestoredWheelResult({ requestId: snapshot.pendingRiskRequestId, outcome: snapshot.pendingRiskOutcome });
          }
        }
      } catch (error) {
        console.error('Reactor Reels state hydration failed:', error);
        toast('error', 'GAME STATE NOT LOADED', 'Refresh the page before starting another spin.');
      }
    })();
    return () => { cancelled = true; };
  }, [actions.hydrateReactorReelsState, toast]);

  useEffect(() => {
    const root = reelsRef.current;
    if (!root || spinning || winPaths.length === 0) { setWinTraceDs([]); return; }
    const bounds = root.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const paths = winPaths.map((route) => route.map(([col, row]) => {
      const cell = root.querySelector<HTMLElement>(`[data-reel-cell="${col}-${row}"]`);
      if (!cell) return null;
      const rect = cell.getBoundingClientRect();
      return [((rect.left + rect.width / 2 - bounds.left) / bounds.width) * 500, ((rect.top + rect.height / 2 - bounds.top) / bounds.height) * 300] as const;
    }).filter((point): point is readonly [number, number] => point !== null));
    setWinTraceDs(paths.filter((points) => points.length > 1).map((points) => points.map(([x,y],i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')));
  }, [winPaths, spinning, grid, reelPhases]);

  useEffect(() => {
    if (!state.potAccelUntil) return;
    const update = () => {
      const remaining = state.potAccelUntil! - Date.now();
      if (remaining <= 0) {
        setPotAccelCountdown('');
        return;
      }
      const mins = Math.floor(remaining / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      setPotAccelCountdown(`${mins}:${String(secs).padStart(2, '0')}`);
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [state.potAccelUntil]);

  useEffect(() => {
    if (spinning || winPP <= 0 || !lastResult || lastResult.wins.length === 0) return;
    const routes = lastResult.wins.flatMap((win) => win.paths?.length ? win.paths : [win.positions]);
    if (routes.length === 0) return;
    let routeIndex = 0;
    const showRoute = () => {
      const route = routes[routeIndex];
      setWinPositions(new Set(route.map(([reel, row]) => `${reel}-${row}`)));
      routeIndex = (routeIndex + 1) % routes.length;
    };
    showRoute();
    if (routes.length === 1) return;
    const interval = setInterval(showRoute, 420);
    return () => clearInterval(interval);
  }, [spinning, winPP, lastResult]);

  const doSpin = useCallback(async () => {
    if (spinning || featureLocked) return;
    if (state.spinsRemaining <= 0 && freeSpinsLeft <= 0) {
      toast('error', 'No Toxic Twists Left', 'Absorb radiation or wait for daily dose');
      return;
    }
    setSpinning(true);
    setWinPositions(new Set());
    setWinPaths([]);
    setWinPP(0);
    setShowWinToast(false);
    setLastResult(null);
    setReelPhases(['spinning', 'spinning', 'spinning', 'spinning', 'spinning']);
    let result: SettledSpinResult;
    try {
      const requestId = crypto.randomUUID();
      const { data, error } = await supabase.functions.invoke('reactor-reels-spin', {
        body: { requestId },
      });
      if (error) throw error;
      if (!data || typeof data !== 'object' || !Array.isArray(data.grid)) {
        throw new Error('The server returned an invalid spin result.');
      }
      result = data as SettledSpinResult;
      if (!Number.isFinite(result.settledPP) || !Number.isFinite(result.spinsRemaining)
        || !Number.isFinite(result.lockedPotPP) || !Number.isFinite(result.xp)
        || !Number.isFinite(result.freeSpinsRemaining)) {
        throw new Error('The server settlement was incomplete.');
      }
      actions.syncReactorSpinSettlement({
        spinsRemaining: result.spinsRemaining,
        lockedPotPP: result.lockedPotPP,
        xp: result.xp,
        payoutPP: Number(result.payoutPP ?? 0),
        pendingRiskStake: result.pendingRiskStake,
        jackpot: result.jackpot,
      });
      setFreeSpinsLeft(result.freeSpinsRemaining);
      setStickyWildPositions(result.stickyWildPositions ?? []);
    } catch (error) {
      console.error('Reactor Reels server spin failed:', error);
      setSpinning(false);
      setReelPhases(['idle', 'idle', 'idle', 'idle', 'idle']);
      toast('error', 'SPIN NOT COMPLETED', error instanceof Error ? error.message : 'Unable to reach the secure spin service. Try again.');
      return;
    }
    setLastResult(result);
    setHazardRevealPositions(result.hazardPositions);
    // Each reel receives a moving 12-symbol strip: nine fillers followed by
    // the actual engine result. The final 3 symbols align when the reel stops.
    setSpinStrips(Array.from({ length: 5 }, (_, r) => [
      ...engine.randomReelStrip(9),
      ...result.initialGrid[r].slice(0, REEL_DISPLAY),
    ]));
    // Match the source HTML's five-reel stop cadence in normal and Turbo modes.
    const baseDelay = turbo ? 175 : 610;
    const stagger = turbo ? 42 : 145;
    const landingDelay = turbo ? 190 : 360;
    for (let r = 0; r < 5; r++) {
      const t = setTimeout(() => {
        setGrid((prev) => {
          const next = [...prev];
          next[r] = result.initialGrid[r].slice(0, REEL_DISPLAY);
          return next;
        });
        setReelPhases((prev) => {
          const next = [...prev];
          next[r] = 'stopped';
          return next;
        });
        if (r === 4) {
          setTimeout(() => {
            const resolveWilds = () => {
              const wildColumns = result.hazardResolvedGrid
                .map((reel, index) => reel.includes('wild') ? index : -1)
                .filter((index) => index >= 0);
              if (wildColumns.length > 0) {
                // Source HTML holds the landed Wilds for 1s before expanding selected columns.
                setTimeout(() => {
                  setGrid(result.grid.map((reel) => [...reel]));
                  setTimeout(() => finishSpin(result), result.expandedWildColumns.length > 0 ? 1050 : 650);
                }, 1000);
              } else {
                finishSpin(result);
              }
            };
            if (result.hazardReveals.length > 0) {
              // Keep landed Hazard faces visible during the source HTML's 2.7s reveal.
              setTimeout(() => {
                setGrid(result.hazardResolvedGrid.map((reel) => [...reel]));
                setHazardRevealPositions([]);
                resolveWilds();
              }, 2700);
            } else {
              resolveWilds();
            }
          }, landingDelay + 90);
        }
      }, baseDelay + r * stagger);
      stopTimers.current.push(t);
    }
    function finishSpin(res: SettledSpinResult) {
      setSpinning(false);
      setReelPhases(['idle', 'idle', 'idle', 'idle', 'idle']);
      setLastResult(res);
      setStickyWildPositions(res.stickyWildPositions);
      const specialTriggered = res.grid.flat().some((id) => id === 'wild')
        || res.hazardPositions.length > 0 || res.scatterCount >= 3 || res.bonusReelCount >= 3
        || (res.jackpot !== null) || res.radiationSweepCount >= 3;
      if (specialTriggered && autoSpinRef.current) {
        autoSpinRef.current = false;
        setAutoSpin(false);
        toast('info', 'AUTO SPIN PAUSED', 'A special feature has triggered');
      }
      if (res.bonusReelCount >= 3) toast('info', 'TOXIC BONUS', 'Board Game Coming Soon');
      // Both feature overlays must wait for the actual longest win animation:
      // each path starts 420ms after the previous one, traces for 1.05s, and
      // winning cells pulse for 1.1s. Keep the reels visible until all have ended.
      const winningPaths = res.wins.flatMap((win) => win.paths?.length ? win.paths : [win.positions]);
      const hasWinHighlight = res.wins.length > 0 || res.jackpot !== null;
      const winAnimationMs = hasWinHighlight
        ? Math.max(0, winningPaths.length - 1) * 420 + 1100
        : 0;
      const featureRevealDelay = winAnimationMs + 180;
      if (res.radiationSweepCount >= 3) {
        setFeatureRevealPending(true);
        setTimeout(() => { setShowRadiationSweep(true); setFeatureRevealPending(false); }, featureRevealDelay);
      }
      // The server has already applied active boosts and settled the spin.
      const finalPP = res.settledPP;
      const hadPotAccel = isPotAccelActive(state);
      const hadHotStreak = isHotStreakActive(state);
      const posSet = new Set<string>();
      res.wins.forEach((w) => w.positions.forEach(([r, row]) => posSet.add(`${r}-${row}`)));
      res.jackpot && res.grid.forEach((col, r) => col.forEach((s, row) => s === 'jackpot' && posSet.add(`${r}-${row}`)));
      setWinPositions(posSet);
      setWinPaths(res.wins.flatMap((win) => win.paths?.length ? win.paths : [win.positions]));
      setWinPP(finalPP);
      if (finalPP > 0) {
        setShowWinToast(true);
      }
      const eligibleDoubleUp = res.pendingRiskStake !== null && res.pendingRiskStake >= 10;
      if (eligibleDoubleUp) {
        doubleUpResolvedRef.current = false;
        // The pending stake is already persisted by the server.
        setFeatureRevealPending(true);
        setTimeout(() => { setShowDoubleUp(true); setFeatureRevealPending(false); }, featureRevealDelay);
      }
      if (res.freeSpinsAwarded > 0) {
        setScatterRespinPending(true);
        toast('success', `${res.freeSpinsAwarded} Toxic Twists!`, 'Contamination scatter triggered ☢️');
      }
      if (res.jackpot) {
        setShowJackpot({ type: res.jackpot.type, amount: res.jackpot.amount });
        setTimeout(() => setShowJackpot(null), 3000);
      }
      const winSymbols = res.wins.length > 0
        ? [...new Set(res.wins.map((w) => w.symbols[0]))]
        : [];
      setSpinHistory((prev) => [{
        kind: 'spin',
        pp: finalPP,
        symbols: winSymbols,
        grid: res.grid.map((col) => [...col]),
        winCells: [...new Set(res.wins.flatMap((win) => win.positions.map(([reel, row]) => `${reel}-${row}`)))].map((key) => key.split('-').map(Number) as [number, number]),
        winPaths: res.wins.flatMap((win) => win.paths?.length ? win.paths : [win.positions]),
        multiplied: hadPotAccel || hadHotStreak,
        multiplier: hadPotAccel ? 'x2' : hadHotStreak ? 'x1.5' : null,
      }, ...prev].slice(0, MAX_HISTORY));
    }
  }, [spinning, featureLocked, state.spinsRemaining, freeSpinsLeft, stickyWildPositions, actions, toast, turbo]);

  const handleWheelPrepare = useCallback(async () => {
    // Reuse the same ID after a network timeout so a prepared server result can be recovered.
    const requestId = wheelRequestIdRef.current ?? crypto.randomUUID();
    wheelRequestIdRef.current = requestId;
    const { data, error } = await supabase.functions.invoke('reactor-reels-wheel', {
      body: { action: 'prepare', requestId },
    });
    if (error) {
      toast('error', 'RISK WHEEL UNAVAILABLE', 'Your pending stake has not been changed. Try again.');
      throw error;
    }
    if (!data || typeof data.outcome !== 'string' || !['double', 'half', 'lose', 'safe'].includes(data.outcome)) {
      throw new Error('The server returned an invalid Risk Wheel result.');
    }
    return { requestId, outcome: data.outcome as 'double' | 'half' | 'lose' | 'safe' };
  }, [toast]);

  const handleWheelResult = useCallback(async () => {
    if (doubleUpResolvedRef.current) return;
    const requestId = wheelRequestIdRef.current;
    if (!requestId) {
      toast('error', 'RISK WHEEL SESSION MISSING', 'Please refresh before claiming this result.');
      return;
    }
    doubleUpResolvedRef.current = true;
    const { data, error } = await supabase.functions.invoke('reactor-reels-wheel', {
      body: { action: 'claim', requestId },
    });
    if (error || !data) {
      doubleUpResolvedRef.current = false;
      toast('error', 'REWARD NOT SETTLED', 'Your result is still pending. Keep this page open and try again.');
      return;
    }
    wheelRequestIdRef.current = null;
    setRestoredWheelResult(null);
    setShowDoubleUp(false);
    actions.syncReactorWheelSettlement({
      lockedPotPP: Number(data.lockedPotPP),
      totalEarnedPP: Number(data.totalEarnedPP),
      ppEarnedToday: Number(data.ppEarnedToday),
    });
    const amount = Number(data.amount ?? 0);
    if (data.outcome === 'double') {
      toast('success', '☢️ DOUBLED!', `+${formatPP(amount)} Puke Points (x2 stake)`);
      setSpinHistory((prev) => [{ kind: 'double', pp: amount }, ...prev].slice(0, MAX_HISTORY));
    } else if (data.outcome === 'safe') {
      toast('success', '🛡️ SECURED', `+${formatPP(amount)} Puke Points (x1 stake)`);
      setSpinHistory((prev) => [{ kind: 'safe', pp: amount }, ...prev].slice(0, MAX_HISTORY));
    } else if (data.outcome === 'half') {
      toast('info', '⚠️ HALVED', `+${formatPP(amount)} Puke Points (0.5× stake)`);
      setSpinHistory((prev) => [{ kind: 'half', pp: amount }, ...prev].slice(0, MAX_HISTORY));
    } else if (data.outcome === 'lose') {
      setWinPP(0);
      toast('error', '☠️ SPILLED!', 'Stake lost — nothing returned');
      setSpinHistory((prev) => [{ kind: 'lose', pp: 0 }, ...prev].slice(0, MAX_HISTORY));
    }
  }, [actions, toast]);

  const handleForfeit = useCallback(async () => {
    if (doubleUpResolvedRef.current) return;
    doubleUpResolvedRef.current = true;
    const { data, error } = await supabase.functions.invoke('reactor-reels-wheel', {
      body: { action: 'forfeit' },
    });
    if (error || data?.forfeited !== true) {
      doubleUpResolvedRef.current = false;
      toast('error', 'FORFEIT NOT COMPLETED', 'Your Risk Wheel stake is still pending. Try again.');
      return;
    }
    wheelRequestIdRef.current = null;
    setRestoredWheelResult(null);
    setShowDoubleUp(false);
    actions.syncReactorWheelSettlement(null);
    toast('info', '☣️ FORFEITED', 'Stake lost — nothing returned');
    setSpinHistory((prev) => [{ kind: 'forfeit', pp: 0 }, ...prev].slice(0, MAX_HISTORY));
  }, [actions, toast]);

  const canSpin = state.spinsRemaining > 0 || freeSpinsLeft > 0;

  const toggleAutoSpin = useCallback(() => {
    setAutoSpin((prev) => {
      const next = !prev;
      autoSpinRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    if (!scatterRespinPending || spinning || featureLocked || freeSpinsLeft <= 0) return;
    const timer = setTimeout(() => {
      setScatterRespinPending(false);
      doSpin();
    }, 2450);
    return () => clearTimeout(timer);
  }, [scatterRespinPending, spinning, featureLocked, freeSpinsLeft, doSpin]);

  useEffect(() => {
    if (!autoSpin) return;
    if (spinning || featureLocked || showJackpot || adModal) return;
    if (state.spinsRemaining <= 0 && freeSpinsLeft <= 0) {
      setAutoSpin(false);
      autoSpinRef.current = false;
      toast('info', 'OUT OF GOOPS', 'Auto-contamination halted — get more Twists to continue');
      return;
    }
    const t = setTimeout(() => {
      if (autoSpinRef.current) doSpin();
    }, 600);
    return () => clearTimeout(t);
  }, [autoSpin, spinning, featureLocked, showJackpot, adModal, state.spinsRemaining, freeSpinsLeft, doSpin, toast]);

  const handleDailyReward = async () => {
    if (state.freeSpinsClaimed) {
      toast('info', 'Already Claimed', 'Your daily spin reward resets tomorrow');
      return;
    }
    try {
      const granted = await actions.claimDailyBonusSpins();
      toast('success', 'Daily Spin Reward', `+${granted} Toxic Twists added`);
    } catch (error) {
      console.error('Daily Toxic Twists claim failed:', error);
      toast('error', 'REWARD NOT CLAIMED', error instanceof Error ? error.message : 'Try again in a moment.');
    }
  };

  const handleWatchAd = () => {
    if (spinning) return;
    if (state.spinsRemaining > 0 || freeSpinsLeft > 0) {
      toast('info', 'TWISTS STILL AVAILABLE', 'Watch Ad is available when your Toxic Twists are empty');
      return;
    }
    setAdModal({
      title: 'Mystery Goop Vat',
      subtitle: 'Absorb radiation to crack open a random sludge barrel',
      reward: '+15 to +25 Toxic Twists',
      onComplete: async () => {
        const requestId = mysteryRewardRequestIdRef.current ?? crypto.randomUUID();
        mysteryRewardRequestIdRef.current = requestId;
        try {
          const { data, error } = await supabase.functions.invoke('reactor-reels-spin', {
            body: { action: 'claim_mystery_spins', requestId },
          });
          if (error) throw error;
          const grantedSpins = Number(data?.grantedSpins);
          const spinsRemaining = Number(data?.spinsRemaining);
          if (!Number.isInteger(grantedSpins) || grantedSpins < 15 || grantedSpins > 25 || !Number.isInteger(spinsRemaining)) {
            throw new Error('The server returned an invalid spin reward.');
          }
          actions.syncReactorSpinReward(spinsRemaining);
          actions.watchAd();
          mysteryRewardRequestIdRef.current = null;
          toast('success', 'BARREL OPENED!', `+${grantedSpins} Toxic Twists contaminated!`);
        } catch (error) {
          console.error('Mystery Goop Vat reward failed:', error);
          toast('error', 'REWARD NOT CLAIMED', error instanceof Error ? error.message : 'Try again in a moment.');
        }
      },
    });
  };

  const handleUseFreeSpin = () => {
    if (!canSpin) {
      toast('info', 'No Spins Available', 'Claim your daily spin reward or return when more spins are available');
      return;
    }
    doSpin();
  };

  const handleRadiationSweepBank = async (rewards: { pp: number; spins: number; xp: number }) => {
    const requestId = sweepBankRequestIdRef.current ?? crypto.randomUUID();
    sweepBankRequestIdRef.current = requestId;
    try {
      const banked = await actions.bankRadiationSweep(rewards, requestId);
      sweepBankRequestIdRef.current = null;
      toast('success', 'RADIATION SWEEP LOOT BANKED', `+${banked.pp} PP · +${banked.spins} spins · +${banked.xp} XP`);
    } catch (error) {
      console.error('Radiation Sweep reward banking failed:', error);
      toast('error', 'LOOT NOT BANKED', error instanceof Error ? error.message : 'Your loot could not be saved. Try again.');
    }
  };

  return (
    <div className="w-full">
      <div
        className="relative w-full mx-auto overflow-hidden"
        style={{ maxWidth: '560px', aspectRatio: '919 / 1536' }}
      >
        <img
          src="/reels-screen-art.png"
          alt="Cash Lab Slots"
          className="absolute inset-0 w-full h-full object-contain"
          draggable={false}
        />

        <style>{`
          .pt-hazard-reveal { animation: ptHazardFlip .42s ease-in-out infinite alternate; filter: drop-shadow(0 0 9px #ffb52e); }
          @keyframes ptHazardFlip { from { transform: perspective(300px) rotateY(-12deg); } to { transform: perspective(300px) rotateY(12deg); } }
          .pt-sticky-wild { animation: ptWildPulse 1.05s ease-in-out infinite alternate; }
          .pt-expanded-wild { }
          @keyframes ptWildPulse { from { filter: brightness(1); } to { filter: brightness(1.45); } }
          .pt-reel-overlay { position:absolute; inset:0; display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:1.15%; padding:.65%; border-radius:10px; background:#03080512; pointer-events:none; }
          .pt-reel-col { position:relative; min-width:0; display:grid; grid-template-rows:repeat(3,minmax(0,1fr)); gap:3.5%; padding:2%; border:1px solid #a6ff3b88; border-radius:7px; background:linear-gradient(90deg,#071006d9,#071006ad,#071006d9); box-shadow:inset 0 0 13px #8cff2633,0 0 7px #8cff2620; overflow:hidden; }
          .pt-reel-cell { display:flex; align-items:center; justify-content:center; min-height:0; overflow:hidden; border-radius:5px; border:1px solid #b6ff4350; background:linear-gradient(145deg,#14220d 0%,#020603 60%,#101d08 100%); isolation:isolate; }
          .pt-reel-cell img { display:block; width:100%; height:106.09137%; object-fit:contain; pointer-events:none; user-select:none; }
          .reel-strip-track { position:absolute; top:0; left:0; right:0; height:400%; display:grid; grid-template-rows:repeat(12,minmax(0,1fr)); gap:1.15%; padding:2%; will-change:transform; transform:translate3d(0,0,0); backface-visibility:hidden; animation:ptReelStripRoll var(--reel-speed,.34s) linear infinite; }
          .reel-strip-track > .pt-reel-cell { min-height:0; height:100%; }
          .reel-strip-moving { animation:ptReelStripRoll var(--reel-speed,.34s) linear infinite; }
          .reel-strip-landed { animation:none !important; transform:translate3d(0,-75%,0); transition:transform 360ms cubic-bezier(.16,.72,.22,1); }
          .pt-reel-col.reel-spinning { padding:0; gap:0; border-color:#a6ff3bcc; box-shadow:inset 0 0 18px #8cff2655,0 0 10px #8cff2638; }
          
          .pt-win-trace { position:absolute; inset:0; width:100%; height:100%; z-index:8; pointer-events:none; overflow:visible; }
          .pt-win-trace path { fill:none; stroke:#c8ff45; stroke-width:5; stroke-linecap:round; stroke-linejoin:round; stroke-dasharray:1200; stroke-dashoffset:1200; animation:ptTraceWin 1.05s ease-out forwards; filter:drop-shadow(0 0 5px #baff32) drop-shadow(0 0 12px #74ff24); }
          @keyframes ptTraceWin { to { stroke-dashoffset:0; } }
          .pt-reel-cell.pt-win-symbol { border-color:#f5ff68; box-shadow:inset 0 0 16px #91ff4b,0 0 14px #d7ff37; animation:ptWinPulse .55s ease-in-out 2 alternate both; }
          @keyframes ptWinPulse { from{filter:brightness(1)} to{filter:brightness(1.8)} }
          .pt-sticky-wild { animation:ptWildHold 1.05s ease-in-out infinite alternate; }
          .pt-expanded-wild { animation:ptWildColumnPop .82s cubic-bezier(.15,.85,.25,1) both; }
          @keyframes ptWildHold { from{filter:brightness(1)} to{filter:brightness(1.45)} }
          @keyframes ptWildColumnPop { 0%{opacity:.35;transform:scale(.55) rotate(-12deg);filter:brightness(1)} 55%{opacity:1;transform:scale(1.2) rotate(4deg);filter:brightness(2.1)} 100%{opacity:1;transform:scale(1) rotate(0);filter:brightness(1.25)} }
          @media(prefers-reduced-motion:reduce){.pt-win-trace path,.pt-win-symbol,.pt-expanded-wild,.pt-sticky-wild{animation:none!important;stroke-dashoffset:0!important}}
          @keyframes ptReelStripRoll {
            from { transform: translateY(0); }
            to { transform: translate3d(0,-75%,0); }
          }
        `}</style>
        {/* Live five-reel game overlay */}
        <div
          className="absolute z-10"
          style={{ top: '39.31574%', left: '10.2%', width: '79.7%', height: '21.00609%' }}
        >
          <div ref={reelsRef} className="pt-reel-overlay h-full">
            {grid.map((reel, ri) => {
              const phase = reelPhases[ri];
              const renderSymbol = (symId: SymbolId, row: number, animateWin = false) => {
                const sym = SYMBOLS[symId];
                const isWin = animateWin && winPositions.has(`${ri}-${row}`);
                const isStickyWild = symId === 'wild' && !!lastResult?.stickyWildPositions.some(([c, r]) => c === ri && r === row);
                const isExpandedWild = symId === 'wild' && !!lastResult?.expandedWildColumns.includes(ri);
                const isHazardRevealing = symId === 'hazard' && hazardRevealPositions.some(([c, r]) => c === ri && r === row);
                return (
                  <div key={row} data-reel-cell={`${ri}-${row}`} className={`pt-reel-cell ${isWin ? 'pt-win-symbol' : ''}`}>
                    <span
                      className={`${isStickyWild ? 'pt-sticky-wild' : ''} ${isExpandedWild ? 'pt-expanded-wild' : ''} ${isHazardRevealing ? 'pt-hazard-reveal' : ''}`}
                      style={{ filter: 'none', display: 'block', width: '100%', height: '100%', animationDelay: isExpandedWild ? `${row * 110}ms` : undefined }}
                    >
                      {sym.image ? (
                        <img src={sym.image} alt={sym.label} className="w-full h-full object-contain" style={{ background: 'transparent', display: 'block' }} />
                      ) : <span className="text-xl">{sym.emoji}</span>}
                    </span>
                  </div>
                );
              };
              return (
                <div
                  key={ri}
                  className={`pt-reel-col ${phase === 'spinning' ? 'reel-spinning' : ''} ${phase === 'stopped' ? 'reel-stopped' : ''}`}
                >
                  {phase !== 'idle' ? (
                    <div
                      className={`reel-strip-track ${phase === 'stopped' ? 'reel-strip-landed' : 'reel-strip-moving'}`}
                      style={{ animationDuration: `${0.29 + ri * 0.035}s` }}
                    >
                      {(spinStrips[ri] ?? reel).map((symId, row) => renderSymbol(symId, row))}
                    </div>
                  ) : reel.map((symId, row) => renderSymbol(symId, row, true))}
                </div>
              );
            })}
          </div>
          {winPaths.length > 0 && !spinning && (
            <svg className="pt-win-trace" viewBox="0 0 500 300" preserveAspectRatio="none" aria-hidden="true">
              {winTraceDs.map((d, index) => <path key={index} d={d} style={{ animationDelay: `${index * 420}ms` }} />)}
            </svg>
          )}
        </div>

        {showWinToast && winPP > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="absolute z-40 left-1/2 -translate-x-1/2 flex items-center justify-center rounded-full border border-lime-300/80 bg-black/90 px-4 py-2 font-display font-black text-lime-300 shadow-[0_0_18px_rgba(57,255,20,.65)] whitespace-nowrap animate-pop"
            style={{ top: '30.5%', maxWidth: '90%', fontSize: 'clamp(14px, 3.8vw, 22px)', textShadow: '0 0 8px rgba(57,255,20,.9)' }}
          >
            +{formatPP(winPP)} PP WIN!
          </div>
        )}

        {/* Watch-ad control: remains visible, but does not fake a completed ad */}
        <button
          type="button"
          onClick={handleWatchAd}
          disabled={state.spinsRemaining + freeSpinsLeft > 0 || spinning}
          aria-label="Watch an advert to receive 15 to 25 spins"
          className="absolute z-20 disabled:opacity-50"
          style={{ top: '68.2%', left: '5.5%', width: '27%', height: '8.9%' }}
        />

        {/* Live available-spin count over the Free Spins artwork panel */}
        <div
          className="absolute z-20 flex items-center justify-center pointer-events-none"
          aria-live="polite"
          aria-label={`${state.spinsRemaining + freeSpinsLeft} spins available`}
          style={{
            left: '59.5%',
            top: '82.0%',
            width: '17.5%',
            height: '5.8%',
          }}
        >
          <span
            className="font-display font-black tabular-nums"
            style={{
              color: '#d8ff55',
              fontSize: 'clamp(19px, 5.1vw, 31px)',
              lineHeight: 1,
              textShadow: '0 0 5px #39ff14, 0 0 12px #39ff14, 2px 2px 2px #061000',
              WebkitTextStroke: '0.6px #172500',
            }}
          >
            {state.spinsRemaining + freeSpinsLeft}
          </span>
        </div>

        {/* Dedicated Spin artwork overlay */}
        <button
          type="button"
          onClick={doSpin}
          onPointerDown={() => setSpinButtonPressed(true)}
          onPointerUp={() => setSpinButtonPressed(false)}
          onPointerCancel={() => setSpinButtonPressed(false)}
          onPointerLeave={() => setSpinButtonPressed(false)}
          onBlur={() => setSpinButtonPressed(false)}
          disabled={!canSpin || spinning || featureLocked}
          aria-label={featureLocked ? 'Complete the active feature before spinning' : spinning ? 'Reels spinning' : 'Spin reels'}
          className="absolute z-30 disabled:opacity-60"
          style={{ top: '62.33756%', left: '36%', width: '28%', height: '11.45787%' }}
        >
          <img
            src="/reels-button.png"
            alt=""
            draggable={false}
            className="absolute pointer-events-none object-contain"
            style={{
              left: '2.36%',
              top: '-26.9%',
              width: '95.3%',
              aspectRatio: '1 / 1',
              transform: spinButtonPressed ? 'translateY(7px) scale(.985)' : 'translateY(0) scale(1)',
              filter: spinButtonPressed ? 'brightness(.88)' : 'none',
              transformOrigin: '50% 50%',
              transition: 'transform 100ms cubic-bezier(.2,.75,.25,1), filter 100ms ease',
            }}
          />
          <span className="sr-only">{spinning ? 'Spinning' : 'Spin'}</span>
        </button>

        {/* Auto-spin panel: dimensions and button styling matched to the source HTML */}
        <div
          className="absolute z-20 flex items-center justify-center box-border"
          style={{
            left: '66%',
            top: '62.92107%',
            width: '28.1%',
            height: '8.38122%',
            padding: '4px',
            background: '#020503',
            border: '1px solid rgba(88,255,30,.18)',
            borderRadius: '8px',
            boxShadow: 'inset 0 0 8px rgba(0,0,0,.85)',
          }}
        >
          <button
            type="button"
            onClick={toggleAutoSpin}
            aria-label={autoSpin ? 'Stop auto spin' : 'Start auto spin'}
            aria-pressed={autoSpin}
            className="box-border cursor-pointer"
            style={{
              width: '100%',
              height: '106.09137%',
              border: '1px solid #8bff2d',
              borderRadius: '7px',
              background: 'linear-gradient(135deg,#102500,#2b6500 55%,#0a1900)',
              color: '#eaffcf',
              fontWeight: 900,
              fontSize: 'clamp(10px,2.2vw,17px)',
              lineHeight: 1.15,
              textShadow: '0 0 7px rgba(164,255,63,.7)',
              boxShadow: 'inset 0 0 10px rgba(120,255,0,.28),0 0 8px rgba(120,255,0,.22)',
            }}
          >
            AUTO SPIN: {autoSpin ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Bottom artwork panels are transparent interactive hit areas */}
        <button
          type="button"
          onClick={() => setShowHistory((open) => !open)}
          aria-expanded={showHistory}
          aria-label="View spin history"
          className="absolute z-20"
          style={{ top: '76.1%', left: '4.5%', width: '20.5%', height: '21.2%' }}
        />
        <button
          type="button"
          onClick={handleDailyReward}
          disabled={state.freeSpinsClaimed}
          aria-label={state.freeSpinsClaimed ? 'Daily spin reward already claimed' : 'Claim daily spin reward'}
          className="absolute z-20 disabled:opacity-60"
          style={{ top: '76.1%', left: '25.5%', width: '30.5%', height: '21.2%' }}
        />
        <button
          type="button"
          onClick={handleUseFreeSpin}
          aria-label={`Use a spin. ${state.spinsRemaining + freeSpinsLeft} spins available`}
          className="absolute z-20"
          style={{ top: '76.1%', left: '56.5%', width: '20%', height: '21.2%' }}
        />
        <button
          type="button"
          onClick={() => setShowPaytable((open) => !open)}
          aria-expanded={showPaytable}
          aria-label="View toxic pay table"
          className="absolute z-20"
          style={{ top: '76.1%', left: '77%', width: '19%', height: '21.2%' }}
        />


        {/* Feature popups occupy the baked artwork above the reel window; the reels remain unobstructed. */}
        {showDoubleUp && state.doubleUpPending && (
          <SpinWheelModal
            stake={state.doubleUpPending}
            onPrepareSpin={handleWheelPrepare}
            restoredResult={restoredWheelResult}
            onWatchAd={(completeClaim) => setAdModal({ title: 'Absorb Radiation', subtitle: 'Watch the five-second simulated rewarded ad to claim your Risk Wheel reward', reward: 'Claim Puke Points', onComplete: completeClaim })}
            onClaim={handleWheelResult}
            onLose={handleWheelResult}
            onForfeit={handleForfeit}
          />
        )}
        {showRadiationSweep && (
          <RadiationSweepScreen
            onClose={() => setShowRadiationSweep(false)}
            onBank={handleRadiationSweepBank}
          />
        )}
      </div>

      <div className="max-w-[560px] mx-auto mt-3 space-y-3">
        {(isHotStreakActive(state) || isPotAccelActive(state) || freeSpinsLeft > 0) && (
          <div className="flex flex-wrap justify-center gap-2">
            {freeSpinsLeft > 0 && <span className="px-2 py-1 rounded-full bg-toxic-500/15 border border-toxic-600/40 text-toxic-300 text-[10px] font-display font-bold">{freeSpinsLeft} FREE SPINS</span>}
            {isHotStreakActive(state) && <span className="px-2 py-1 rounded-full bg-hazard-amber/15 border border-hazard-amber/40 text-hazard-amber text-[10px] font-display font-bold"><Flame size={10} className="inline" /> FEVER PITCH x1.5</span>}
            {isPotAccelActive(state) && potAccelCountdown && <span className="px-2 py-1 rounded-full bg-radioactive-500/15 border border-radioactive-600/30 text-radioactive-400 text-[10px] font-display font-bold"><Timer size={10} className="inline" /> VAT FLOW x2 • {potAccelCountdown}</span>}
          </div>
        )}


        {showHistory && <SpinHistory entries={spinHistory} onClose={() => setShowHistory(false)} />}
        {showPaytable && <PaytableModal onClose={() => setShowPaytable(false)} />}
      </div>

      {showJackpot && (
        <div className="fixed inset-0 z-[1240] flex items-center justify-center bg-black/75 p-5" role="dialog" aria-modal="true" aria-label="Toxic Jackpot">
          <div className="w-full max-w-sm rounded-2xl border-2 border-yellow-300 bg-[#15100b] p-6 text-center shadow-[0_0_35px_#facc15aa]">
            <div className="text-xs font-black tracking-[0.25em] text-yellow-200">TOXIC JACKPOT</div>
            <div className="my-3 text-4xl font-black uppercase text-yellow-300">{showJackpot.type}</div>
            <div className="text-2xl font-black text-white">+{formatPP(showJackpot.amount)} PP</div>
            <div className="mt-2 text-xs text-yellow-100/70">Added to your Contagion Vault</div>
            <button onClick={() => setShowJackpot(null)} className="mt-5 rounded-lg border border-yellow-300/70 bg-yellow-400/15 px-6 py-2 text-sm font-bold text-yellow-100">CONTINUE</button>
          </div>
        </div>
      )}

      <AdModal
        open={!!adModal}
        onClose={() => setAdModal(null)}
        onComplete={() => { adModal?.onComplete(); setAdModal(null); }}
        title={adModal?.title ?? ''}
        subtitle={adModal?.subtitle}
        reward={adModal?.reward ?? ''}
      />
    </div>
  );
}

const SOURCE_MODAL_STYLES = `
.pt-source-modal-shade{position:fixed;z-index:1300;inset:0;background:#000d;display:flex;align-items:center;justify-content:center;padding:18px;overflow-y:auto}
.pt-source-modal{width:min(92vw,400px);max-height:90dvh;overflow-y:auto;overscroll-behavior:contain;padding:20px;border:2px solid #a9ff35;border-radius:13px;background:linear-gradient(145deg,#17270d,#030603 70%);box-shadow:0 0 35px #75ff3855;line-height:1.4;text-align:center;color:#e7f4d8}
.pt-source-modal h2{margin:0 0 10px;color:#dfff4c;font-size:22px;text-shadow:0 0 10px #8cff37}
.pt-source-modal p{font-size:13px;color:#e7f4d8}
.pt-source-modal button{border:1px solid #c8ff54;border-radius:7px;padding:10px 22px;background:#a5ff35;color:#091401;font-weight:1000}
.pt-source-paytable-list{display:grid;gap:7px;margin:12px 0}
.pt-source-pay-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;gap:8px;align-items:center;padding:7px 8px;border:1px solid #31521c;border-radius:8px;background:#091006;font-size:11px;color:#eaffd8;text-align:left}
.pt-source-pay-symbol{display:flex;align-items:center;gap:7px;min-width:0;font-weight:800}
.pt-source-pay-symbol img{width:34px;height:34px;object-fit:contain}
.pt-source-pay-row b{color:#b7ff58}
.pt-source-specials{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:14px 0;text-align:left}
.pt-source-special{display:flex;align-items:center;gap:8px;padding:7px;border:1px solid #4b285c;border-radius:8px;background:#10091a;font-size:11px}
.pt-source-special img{width:38px;height:38px;object-fit:contain;flex:none}
.pt-source-special small{display:block;color:#b9b0c2;font-size:9px;line-height:1.35;margin-top:2px}
.pt-source-history-list{display:grid;gap:10px;text-align:left}
.pt-source-history-entry{padding:9px;border:1px solid #31521c;border-radius:9px;background:#091006}
.pt-source-history-meta{display:flex;justify-content:space-between;align-items:center;font-size:11px;margin-bottom:7px;color:#dfffbd}
.pt-source-history-meta strong{color:#b7ff58}
.pt-source-history-grid{position:relative;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:3px}
.pt-source-history-trace{position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none;overflow:visible}
.pt-source-history-trace path{fill:none;stroke:#c8ff45;stroke-width:5;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 3px #baff32) drop-shadow(0 0 7px #74ff24)}
.pt-source-history-col{display:grid;grid-template-rows:repeat(3,1fr);gap:3px}
.pt-source-history-col img{width:100%;aspect-ratio:1;object-fit:contain;background:#10170d;border-radius:4px}
.pt-source-history-col img.is-win{outline:2px solid #f5ff68;outline-offset:-2px;background:linear-gradient(145deg,#536b08,#d7ff37 48%,#314800);box-shadow:inset 0 0 12px #efff69,0 0 9px #d7ff37;filter:brightness(1.28) drop-shadow(0 0 4px #d7ff37)}
@media(max-width:450px){.pt-source-modal{padding:16px}.pt-source-pay-row{gap:5px;font-size:10px}.pt-source-pay-symbol img{width:30px;height:30px}}
`;

function SourceModalFrame({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="pt-source-modal-shade" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{SOURCE_MODAL_STYLES}</style>
      <section className="pt-source-modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
        <button type="button" onClick={onClose}>CONTINUE</button>
      </section>
    </div>
  );
}

function PaytableModal({ onClose }: { onClose: () => void }) {
  const regular = Object.values(SYMBOLS).filter((sym) => !sym.isSpecial).sort((a, b) => b.pays[2] - a.pays[2] || b.pays[1] - a.pays[1] || b.pays[0] - a.pays[0]);
  const specialDescriptions: Record<string, string> = {
    wild: 'Substitutes for regular symbols and sticks for one spin',
    scatter: '3+ award 6/10/15 free spins',
    bonus: '3+ on separate reels trigger a bonus',
    hazard: 'Reveals a regular symbol',
    radiationSweep: '3 matching symbols unlock Radiation Sweep',
    jackpot: '3+ award a demo jackpot',
  };
  const specials = Object.values(SYMBOLS).filter((sym) => sym.isSpecial);
  return (
    <SourceModalFrame title="TOXIC PAYTABLE" onClose={onClose}>
      <p>Three, four or five matching regular symbols from the left award the listed fixed Puke Points. Puke Wilds substitute for regular symbols and stick in place for the next spin.</p>
      <div className="pt-source-paytable-list">
        {regular.map((sym) => (
          <div className="pt-source-pay-row" key={sym.id}>
            <div className="pt-source-pay-symbol"><img src={sym.image} alt={sym.label} /><span>{sym.label}</span></div>
            <span>3: {sym.pays[0]} PP</span><span>4: {sym.pays[1]} PP</span><b>5: {sym.pays[2]} PP</b>
          </div>
        ))}
      </div>
      <div className="pt-source-specials">
        {specials.map((sym) => (
          <div className="pt-source-special" key={sym.id}>
            <img src={sym.image} alt={sym.label} />
            <span><b>{sym.label}</b><small>{specialDescriptions[sym.id] ?? ''}</small></span>
          </div>
        ))}
      </div>
      <p>Local visual demo only.</p>
    </SourceModalFrame>
  );
}

function SpinHistory({ entries, onClose }: { entries: SpinHistoryEntry[]; onClose: () => void }) {
  return (
    <SourceModalFrame title="SPIN HISTORY" onClose={onClose}>
      {entries.length ? (
        <div className="pt-source-history-list">
          {entries.map((entry, i) => entry.kind === 'spin' ? (
            <article className="pt-source-history-entry" key={i}>
              <div className="pt-source-history-meta">
                <b>#{entries.filter((item) => item.kind === 'spin').length - entries.slice(0, i).filter((item) => item.kind === 'spin').length}</b>
                <strong>{entry.pp > 0 ? '+' + formatPP(entry.pp) + ' points' : 'NO WIN'}</strong>
              </div>
              {entry.grid?.length ? (
                <div className="pt-source-history-grid">
                  {entry.grid.map((col, colIndex) => (
                    <div className="pt-source-history-col" key={colIndex}>
                      {col.map((symId, rowIndex) => {
                        const sym = SYMBOLS[symId];
                        const isWin = entry.winCells.some(([wc, wr]) => wc === colIndex && wr === rowIndex);
                        return <img key={rowIndex} className={isWin ? 'is-win' : ''} src={sym.image} alt={sym.label + (isWin ? ' — winning symbol' : '')} title={sym.label + (isWin ? ' — winning symbol' : '')} />;
                      })}
                    </div>
                  ))}
                  {entry.winPaths.length > 0 && (
                    <svg className="pt-source-history-trace" viewBox="0 0 500 300" preserveAspectRatio="none">
                      {entry.winPaths.map((path, pathIndex) => (
                        <path key={pathIndex} d={path.map(([col, row], j) => (j ? 'L' : 'M') + (col * 100 + 50) + ' ' + (row * 100 + 50)).join(' ')} />
                      ))}
                    </svg>
                  )}
                </div>
              ) : <p>Spin result unavailable.</p>}
            </article>
          ) : (
            <article className="pt-source-history-entry" key={i}>
              <div className="pt-source-history-meta"><b>{entry.kind.toUpperCase()}</b><strong>{entry.pp > 0 ? '+' + formatPP(entry.pp) + ' points' : 'NO WIN'}</strong></div>
            </article>
          ))}
        </div>
      ) : <p>No spins recorded yet. Press SPIN to begin.</p>}
    </SourceModalFrame>
  );
}
