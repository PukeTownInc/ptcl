import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Layers, Play, Flame, Square, History, Timer } from 'lucide-react';
import type { GameState, Screen, SpinResult, SymbolId, WinLine } from '../types';
import { MIN_UNLOCK_PP, SYMBOLS, formatPP } from '../constants';
import * as engine from '../slotEngine';
import type { GameActions } from '../useGameState';
import { isHotStreakActive, isPotAccelActive } from '../useGameState';
import { useToast } from '../components/Toast';
import { AdModal } from '../components/AdModal';
import { SpinWheelModal, type WheelResult } from '../components/SpinWheelModal';
import { RadiationSweepScreen } from '../components/RadiationSweepScreen';

const REEL_DISPLAY = 3;
type ReelPhase = 'idle' | 'spinning' | 'stopped';
type SpinHistoryEntry =
  | { kind: 'spin'; pp: number; symbols: string[]; multiplied?: boolean; multiplier?: string | null }
  | { kind: 'double'; pp: number }
  | { kind: 'half'; pp: number }
  | { kind: 'safe'; pp: number }
  | { kind: 'lose'; pp: number }
  | { kind: 'forfeit'; pp: number };

const MAX_HISTORY = 20;
const PAYTABLE = Object.values(SYMBOLS)
  .filter(s => !s.special)
  .sort((a, b) => b.pays[2] - a.pays[2]);

function SpecialIcon({ symId, label }: { symId: SymbolId; label: string }) {
  const sym = SYMBOLS[symId];
  return (
    <span className="inline-flex items-center gap-1.5">
      {sym.image ? (
        <img
          src={sym.image}
          alt={label}
          className="w-5 h-5 object-contain inline-block"
          style={{ background: 'transparent', boxShadow: 'none', border: 'none' }}
        />
      ) : (
        <span>{sym.emoji}</span>
      )}
      {label}
    </span>
  );
}

function HistorySymbolIcon({ symId }: { symId: SymbolId }) {
  const sym = SYMBOLS[symId];
  return (
    <span className="inline-flex items-center justify-center">
      {sym.image ? (
        <img
          src={sym.image}
          alt={symId}
          className="w-5 h-5 object-contain"
          style={{ background: 'transparent', boxShadow: 'none', border: 'none' }}
        />
      ) : (
        <span className="text-lg">{sym.emoji}</span>
      )}
    </span>
  );
}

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
  const [winPP, setWinPP] = useState(0);
  const [showJackpot, setShowJackpot] = useState<{ type: string; amount: number } | null>(null);
  const [showRadiationSweep, setShowRadiationSweep] = useState(false);
  const [showDoubleUp, setShowDoubleUp] = useState(false);
  const [adModal, setAdModal] = useState<null | { title: string; subtitle?: string; reward: string; onComplete: () => void }>(null);
  const [freeSpinsLeft, setFreeSpinsLeft] = useState(0);
  const [stickyWildPositions, setStickyWildPositions] = useState<[number, number][]>([]);
  const [hazardRevealPositions, setHazardRevealPositions] = useState<[number, number][]>([]);
  const [scatterRespinPending, setScatterRespinPending] = useState(false);
  const [activeWinIndex, setActiveWinIndex] = useState(0);
  const reelsRef = useRef<HTMLDivElement>(null);
  const [reelPhases, setReelPhases] = useState<ReelPhase[]>(['idle', 'idle', 'idle', 'idle', 'idle']);
  const [spinStrips, setSpinStrips] = useState<SymbolId[][]>([]);
  const stopTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [autoSpin, setAutoSpin] = useState(false);
  const [turbo, setTurbo] = useState(false);
  const autoSpinRef = useRef(false);
  const doubleUpResolvedRef = useRef(false);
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

  const doSpin = useCallback(() => {
    if (spinning) return;
    if (state.spinsRemaining <= 0 && freeSpinsLeft <= 0) {
      toast('error', 'No Toxic Twists Left', 'Absorb radiation or wait for daily dose');
      return;
    }
    setSpinning(true);
    setWinPositions(new Set());
    setWinPP(0);
    setLastResult(null);
    setReelPhases(['spinning', 'spinning', 'spinning', 'spinning', 'spinning']);
    const result = engine.spin(stickyWildPositions);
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
    function finishSpin(res: SpinResult) {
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
      if (res.radiationSweepCount >= 3) setShowRadiationSweep(true);
      let finalPP = res.totalPP;
      const hadPotAccel = isPotAccelActive(state);
      const hadHotStreak = isHotStreakActive(state);
      if (hadPotAccel) finalPP *= 2;
      if (hadHotStreak) finalPP = Math.floor(finalPP * 1.5);
      const posSet = new Set<string>();
      res.wins.forEach((w) => w.positions.forEach(([r, row]) => posSet.add(`${r}-${row}`)));
      res.jackpot && res.grid.forEach((col, r) => col.forEach((s, row) => s === 'jackpot' && posSet.add(`${r}-${row}`)));
      setWinPositions(posSet);
      setWinPP(finalPP);
      const eligibleDoubleUp = finalPP >= 10;
      if (finalPP > 0) {
        if (eligibleDoubleUp) {
          doubleUpResolvedRef.current = false;
          actions.setDoubleUpPending(finalPP);
          setShowDoubleUp(true);
        } else {
          actions.addPP(finalPP);
        }
      }
      const usedBonusSpin = freeSpinsLeft > 0;
      actions.recordSpin(!usedBonusSpin);
      if (usedBonusSpin) {
        setFreeSpinsLeft((n) => n - 1);
      }
      if (res.freeSpinsAwarded > 0) {
        setFreeSpinsLeft((n) => n + res.freeSpinsAwarded);
        setScatterRespinPending(true);
        toast('success', `${res.freeSpinsAwarded} Toxic Twists!`, 'Contamination scatter triggered ☢️');
      }
      if (res.jackpot) {
        setShowJackpot({ type: res.jackpot.type, amount: res.jackpot.amount });
        actions.recordJackpot();
        setTimeout(() => setShowJackpot(null), 3000);
      }
      const winSymbols = res.wins.length > 0
        ? [...new Set(res.wins.map((w) => w.symbols[0]))]
        : [];
      setSpinHistory((prev) => [{
        kind: 'spin',
        pp: finalPP,
        symbols: winSymbols,
        multiplied: hadPotAccel || hadHotStreak,
        multiplier: hadPotAccel ? 'x2' : hadHotStreak ? 'x1.5' : null,
      }, ...prev].slice(0, MAX_HISTORY));
    }
  }, [spinning, state.spinsRemaining, freeSpinsLeft, stickyWildPositions, actions, toast, turbo]);

  const handleWheelResult = useCallback((result: WheelResult) => {
    if (doubleUpResolvedRef.current) return;
    doubleUpResolvedRef.current = true;
    setShowDoubleUp(false);
    actions.useDoubleUp();
    if (result.outcome === 'double') {
      actions.addPP(result.amount);
      toast('success', '☢️ DOUBLED!', `+${formatPP(result.amount)} Puke Points (x2 stake)`);
      setSpinHistory((prev) => [{ kind: 'double', pp: result.amount }, ...prev].slice(0, MAX_HISTORY));
    }
    else if (result.outcome === 'safe') {
      actions.addPP(result.amount);
      toast('success', '🛡️ SECURED', `+${formatPP(result.amount)} Puke Points (x1 stake)`);
      setSpinHistory((prev) => [{ kind: 'safe', pp: result.amount }, ...prev].slice(0, MAX_HISTORY));
    }
    else if (result.outcome === 'half') {
      actions.addPP(result.amount);
      toast('info', '⚠️ HALVED', `+${formatPP(result.amount)} Puke Points (0.5× stake)`);
      setSpinHistory((prev) => [{ kind: 'half', pp: result.amount }, ...prev].slice(0, MAX_HISTORY));
    }
    else if (result.outcome === 'lose') {
      setWinPP(0);
      toast('error', '☠️ SPILLED!', 'Stake lost — nothing returned');
      setSpinHistory((prev) => [{ kind: 'lose', pp: 0 }, ...prev].slice(0, MAX_HISTORY));
    }
  }, [actions, toast]);

  const handleForfeit = useCallback(() => {
    if (doubleUpResolvedRef.current) return;
    doubleUpResolvedRef.current = true;
    setShowDoubleUp(false);
    actions.useDoubleUp();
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
    if (!scatterRespinPending || spinning || showDoubleUp || freeSpinsLeft <= 0) return;
    const timer = setTimeout(() => {
      setScatterRespinPending(false);
      doSpin();
    }, 2450);
    return () => clearTimeout(timer);
  }, [scatterRespinPending, spinning, showDoubleUp, freeSpinsLeft, doSpin]);

  useEffect(() => {
    if (!autoSpin) return;
    if (spinning || showDoubleUp || showJackpot || adModal) return;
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
  }, [autoSpin, spinning, showDoubleUp, showJackpot, adModal, state.spinsRemaining, freeSpinsLeft, doSpin, toast]);

  const handleDailyReward = () => {
    if (state.freeSpinsClaimed) {
      toast('info', 'Already Claimed', 'Your daily spin reward resets tomorrow');
      return;
    }
    actions.claimDailyBonusSpins();
    toast('success', 'Daily Spin Reward', '+5 Toxic Twists added');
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
      onComplete: () => {
        const got = actions.openMysteryPack();
        actions.watchAd();
        toast('success', 'BARREL OPENED!', `+${got} Toxic Twists contaminated!`);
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

  const handleRadiationSweepBank = (rewards: { pp: number; spins: number; xp: number }) => {
    if (rewards.pp > 0) actions.addPP(rewards.pp);
    if (rewards.spins > 0) actions.addSpins(rewards.spins);
    if (rewards.xp > 0) actions.addXP(rewards.xp, false);
    toast('success', 'RADIATION SWEEP LOOT BANKED', `+${rewards.pp} PP · +${rewards.spins} spins · +${rewards.xp} XP`);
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
          .pt-sticky-wild { outline: 2px solid #d8ff55; border-radius: 6px; box-shadow: inset 0 0 12px #9dff4b99, 0 0 10px #aaff36aa; animation: ptWildPulse 1.05s ease-in-out infinite alternate; }
          .pt-expanded-wild { outline: 2px solid #eaff70; border-radius: 6px; box-shadow: inset 0 0 18px #baff35, 0 0 16px #aaff36; }
          @keyframes ptWildPulse { from { filter: brightness(1); } to { filter: brightness(1.45); } }
          .reel-strip-track {
            display: flex;
            flex-direction: column;
            height: 400%;
            flex: 0 0 400%;
            animation-name: ptReelStripRoll;
            animation-timing-function: linear;
            animation-iteration-count: infinite;
            will-change: transform;
          }
          .reel-strip-track > div { flex: 1 1 0; min-height: 0; }
          @keyframes ptReelStripRoll {
            from { transform: translateY(0); }
            to { transform: translateY(-75%); }
          }
        `}</style>
        {/* Live five-reel game overlay */}
        <div
          className="absolute z-10"
          style={{ top: '39.2%', left: '9.5%', width: '81%', height: '22.1%' }}
        >
          <div ref={reelsRef} className="grid grid-cols-5 gap-0 h-full">
            {grid.map((reel, ri) => {
              const phase = reelPhases[ri];
              const renderSymbol = (symId: SymbolId, row: number, animateWin = false) => {
                const sym = SYMBOLS[symId];
                const isWin = animateWin && winPositions.has(`${ri}-${row}`);
                const isStickyWild = symId === 'wild' && !!lastResult?.stickyWildPositions.some(([c, r]) => c === ri && r === row);
                const isExpandedWild = symId === 'wild' && !!lastResult?.expandedWildColumns.includes(ri);
                const isHazardRevealing = symId === 'hazard' && hazardRevealPositions.some(([c, r]) => c === ri && r === row);
                return (
                  <div key={row} className="flex-1 min-h-0 flex items-center justify-center p-[3%]">
                    <span
                      className={`${isWin ? 'win-symbol-pop' : ''} ${isStickyWild ? 'pt-sticky-wild' : ''} ${isExpandedWild ? 'pt-expanded-wild' : ''} ${isHazardRevealing ? 'pt-hazard-reveal' : ''}`}
                      style={{ filter: isWin ? 'drop-shadow(0 0 8px #39ff14)' : (isStickyWild || isExpandedWild) ? 'drop-shadow(0 0 7px #caff38)' : 'none', display: 'block', width: '100%', height: '100%' }}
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
                  className={`relative flex flex-col overflow-hidden ${phase === 'spinning' ? 'reel-spinning' : ''} ${phase === 'stopped' ? 'reel-stopped' : ''}`}
                >
                  {phase !== 'idle' ? (
                    <div
                      className={`reel-strip-track ${phase === 'stopped' ? 'reel-strip-landed' : 'reel-strip-moving'}`}
                      style={{ animationDuration: `${0.29 + ri * 0.035}s` }}
                    >
                      {(spinStrips[ri] ?? [...engine.randomReelStrip(9), ...reel]).map((symId, row) => renderSymbol(symId, row))}
                    </div>
                  ) : reel.map((symId, row) => renderSymbol(symId, row, true))}
                </div>
              );
            })}
          </div>
        </div>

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
          disabled={!canSpin || spinning}
          aria-label={spinning ? 'Reels spinning' : 'Spin reels'}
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

        <div className="absolute z-40 left-1/2 -translate-x-1/2 bottom-[1.5%] rounded-full bg-black/75 border border-lime-400/50 px-3 py-1 text-[10px] sm:text-xs font-display text-lime-200 whitespace-nowrap">
          {spinning ? 'SPINNING' : `${state.spinsRemaining + freeSpinsLeft} SPINS AVAILABLE`}
          {winPP > 0 ? ` • +${formatPP(winPP)} PP` : ''}
        </div>
      </div>

      <div className="max-w-[560px] mx-auto mt-3 space-y-3">
        {(isHotStreakActive(state) || isPotAccelActive(state) || freeSpinsLeft > 0) && (
          <div className="flex flex-wrap justify-center gap-2">
            {freeSpinsLeft > 0 && <span className="px-2 py-1 rounded-full bg-toxic-500/15 border border-toxic-600/40 text-toxic-300 text-[10px] font-display font-bold">{freeSpinsLeft} FREE SPINS</span>}
            {isHotStreakActive(state) && <span className="px-2 py-1 rounded-full bg-hazard-amber/15 border border-hazard-amber/40 text-hazard-amber text-[10px] font-display font-bold"><Flame size={10} className="inline" /> FEVER PITCH x1.5</span>}
            {isPotAccelActive(state) && potAccelCountdown && <span className="px-2 py-1 rounded-full bg-radioactive-500/15 border border-radioactive-600/30 text-radioactive-400 text-[10px] font-display font-bold"><Timer size={10} className="inline" /> VAT FLOW x2 • {potAccelCountdown}</span>}
          </div>
        )}

        <div className="min-h-[52px] flex items-center justify-center text-center">
          {spinning ? (
            <div><RefreshCw size={22} className="text-toxic-400/70 animate-spin mx-auto" /><div className="font-display text-xs text-toxic-300/70 mt-1 tracking-[0.2em]">REELS SPINNING</div></div>
          ) : winPP > 0 ? (
            <div className="animate-pop">
              <div className="font-display font-black text-2xl text-toxic-400 neon-text">+{formatPP(winPP)} Puke Points</div>
              {lastResult && lastResult.wins.length > 0 && <div className="text-[10px] text-toxic-100/50 font-mono mt-1">{lastResult.wins.length} ways • {lastResult.wins.map((w) => SYMBOLS[w.symbols[0]].label).join(', ')}</div>}
            </div>
          ) : (
            <div className="text-toxic-100/50">
              <div className="font-display text-sm">Cash Lab Slots</div>
              <div className="text-[10px] font-mono">243 ways • Match 3+ • +1 XP per spin</div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setTurbo((value) => !value)}
            aria-pressed={turbo}
            disabled={spinning}
            className={`w-full py-2.5 rounded-lg border font-display text-xs font-bold tracking-wider transition-colors ${turbo ? 'bg-hazard-amber/20 border-hazard-amber text-hazard-amber' : 'bg-ink-800 border-toxic-900/60 text-toxic-300'}`}
          >
            TURBO: {turbo ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={toggleAutoSpin}
            aria-pressed={autoSpin}
            className={`w-full py-2.5 rounded-lg border font-display text-xs font-bold tracking-wider ${autoSpin ? 'bg-toxic-500/20 border-toxic-400 text-toxic-300' : 'bg-ink-800 border-toxic-900/60 text-toxic-300'}`}
          >
            {autoSpin ? 'STOP AUTO SPIN' : 'AUTO SPIN: OFF'}
          </button>
        </div>

        {showHistory && <SpinHistory entries={spinHistory} />}
        {showPaytable && (
          <div className="grunge-panel overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between">
              <span className="font-display font-bold text-sm text-toxic-300 flex items-center gap-2"><Layers size={16} /> TOXIC PAY TABLE</span>
              <button onClick={() => setShowPaytable(false)} className="text-toxic-100/50 text-xs">Close</button>
            </div>
            <div className="px-3 pb-3 space-y-2 animate-slide-up">
              <div className="grid grid-cols-12 gap-2 text-[10px] font-mono text-toxic-100/50 border-b border-toxic-900/40 pb-2">
                <span className="col-span-5">SYMBOL</span><span className="col-span-2 text-center">MATCH 3</span><span className="col-span-2 text-center">MATCH 4</span><span className="col-span-3 text-center">MATCH 5</span>
              </div>
              {PAYTABLE.map((sym, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-center px-1 py-1.5 rounded bg-ink-700/30">
                  <span className="col-span-5 font-mono text-sm flex items-center gap-2">
                    {sym.image ? <img src={sym.image} alt={sym.label} className="w-6 h-6 object-contain" /> : sym.emoji}{sym.label}
                  </span>
                  <span className="col-span-2 text-center font-mono text-toxic-200 text-sm">{sym.pays[0]}</span>
                  <span className="col-span-2 text-center font-mono text-toxic-300 text-sm">{sym.pays[1]}</span>
                  <span className="col-span-3 text-center font-mono text-toxic-400 font-bold text-sm">{sym.pays[2]}</span>
                </div>
              ))}
              <div className="mt-3 pt-3 border-t border-toxic-900/40 text-[10px] font-mono text-toxic-100/50 space-y-1.5 px-1">
                <div><SpecialIcon symId="wild" label="= substitutes for any symbol" /></div>
                <div><SpecialIcon symId="scatter" label="= Free Toxic Twists" /></div>
                <div><SpecialIcon symId="hazard" label="= Mystery Goop" /></div>
                <div><SpecialIcon symId="jackpot" label="= Instant Puke Points!" /></div>
              </div>
            </div>
          </div>
        )}
      </div>

      {showDoubleUp && state.doubleUpPending && (
        <SpinWheelModal
          stake={state.doubleUpPending}
          onWatchAd={() => setAdModal({ title: 'Absorb Radiation', subtitle: 'Watch ad to claim your Risk Wheel reward', reward: 'Claim Puke Points', onComplete: () => setAdModal(null) })}
          onClaim={handleWheelResult}
          onLose={() => { setShowDoubleUp(false); handleWheelResult({ outcome: 'lose', amount: 0 }); }}
          onForfeit={handleForfeit}
        />
      )}

      {showRadiationSweep && (
        <RadiationSweepScreen
          onClose={() => setShowRadiationSweep(false)}
          onBank={handleRadiationSweepBank}
        />
      )}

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

      {showRadiationSweep && (
        <RadiationSweepScreen
          onClose={() => setShowRadiationSweep(false)}
          onBank={handleRadiationSweepBank}
        />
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

function SpinHistory({ entries }: { entries: any[] }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="grunge-panel overflow-hidden">
      <button onClick={() => setOpen((o) => !o)} className="w-full px-4 py-3 flex items-center justify-between hover:bg-toxic-500/5">
        <span className="font-display font-bold text-sm text-toxic-300 flex items-center gap-2"><History size={16} /> Contamination Log</span>
        <span className="text-toxic-100/40 text-xs">{open ? 'Hide' : 'Reveal'}</span>
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-1 max-h-64 overflow-y-auto">
          {entries.length === 0 ? (
            <p className="text-[11px] text-toxic-100/30 font-mono text-center py-4">No contamination yet — start the infection!</p>
          ) : (
            entries.map((entry, i) => {
              if (entry.kind === 'spin') {
                return (
                  <div key={i} className={`flex items-center justify-between px-2 py-1.5 rounded ${entry.multiplied ? 'bg-radioactive-500/10 border border-radioactive-600/30' : 'bg-ink-700/40'}`}>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[10px] font-mono text-toxic-100/30 shrink-0">#{entries.length - i}</span>
                      {entry.pp > 0 && entry.symbols.length > 0 ? (
                        <span className="flex items-center gap-1">
                          {entry.symbols.map((symId: string, idx: number) => (
                            <HistorySymbolIcon key={idx} symId={symId as SymbolId} />
                          ))}
                          {entry.multiplied && entry.multiplier && (
                            <span className="text-radioactive-400 text-[10px] font-bold font-mono px-1 py-0.5 rounded bg-radioactive-500/15 border border-radioactive-600/30">
                              ☢️ {entry.multiplier}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-[11px] font-mono text-toxic-100/30">No contamination</span>
                      )}
                    </div>
                    <span className={`font-mono text-sm tabular-nums ${entry.multiplied ? 'text-radioactive-400 font-bold' : 'text-toxic-300'}`}>+{formatPP(entry.pp)}</span>
                  </div>
                );
              } else if (entry.kind === 'double') {
                return (
                  <div key={i} className="flex items-center justify-between px-2 py-1.5 rounded bg-toxic-500/10 border border-toxic-500/30">
                    <span className="text-sm font-mono text-toxic-400">☢️ DOUBLED!</span>
                    <span className="font-mono text-sm text-toxic-400 font-bold tabular-nums">+{formatPP(entry.pp)}</span>
                  </div>
                );
              } else if (entry.kind === 'half') {
                return (
                  <div key={i} className="flex items-center justify-between px-2 py-1.5 rounded bg-hazard-amber/10 border border-hazard-amber/30">
                    <span className="text-sm font-mono text-hazard-amber">⚠️ HALVED</span>
                    <span className="font-mono text-sm text-hazard-amber tabular-nums">+{formatPP(entry.pp)}</span>
                  </div>
                );
              } else if (entry.kind === 'safe') {
                return (
                  <div key={i} className="flex items-center justify-between px-2 py-1.5 rounded bg-radioactive-500/10 border border-radioactive-600/30">
                    <span className="text-sm font-mono text-radioactive-400">☣️ SECURED</span>
                    <span className="font-mono text-sm text-radioactive-400 tabular-nums">+{formatPP(entry.pp)}</span>
                  </div>
                );
              } else if (entry.kind === 'forfeit') {
                return (
                  <div key={i} className="flex items-center justify-between px-2 py-1.5 rounded bg-red-900/20 border border-red-800/30">
                    <span className="text-sm font-mono text-red-400">☣️ FORFEITED</span>
                    <span className="font-mono text-sm text-red-400">— 0 —</span>
                  </div>
                );
              } else {
                return (
                  <div key={i} className="flex items-center justify-between px-2 py-1.5 rounded bg-red-900/20 border border-red-800/30">
                    <span className="text-sm font-mono text-red-400">☠️ SPILLED</span>
                    <span className="font-mono text-sm text-red-400">— 0 —</span>
                  </div>
                );
              }
            })
          )}
        </div>
      )}
    </div>
  );
}
