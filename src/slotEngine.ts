import type { SlotSymbol, SpinResult, SymbolId, WinLine } from './types';
import { REEL_COUNT, ROW_COUNT, SYMBOLS } from './constants';

const REGULAR_IDS: SymbolId[] = [
  'cashlab', 'beetle', 'wastepit', 'toxiccloud', 'puke', 'slime', 'sneeze', 'tp', 'pill', 'germ',
  'beaker', 'vomit', 'toxic', 'barrel', 'warn', 'rich',
];
const SPECIAL_IDS: SymbolId[] = ['wild', 'scatter', 'bonus', 'hazard', 'radiationSweep', 'jackpot'];

const ALL_IDS = [...REGULAR_IDS, ...SPECIAL_IDS];
const TOTAL_WEIGHT = ALL_IDS.reduce((s, id) => s + SYMBOLS[id].weight, 0);

function weightedPick(): SymbolId {
  let r = Math.random() * TOTAL_WEIGHT;
  for (const id of ALL_IDS) {
    r -= SYMBOLS[id].weight;
    if (r <= 0) return id;
  }
  return 'puke';
}

/** 243 ways = any matching symbol on 3+ consecutive reels from reel 0, in any row. Wilds substitute. */
function evaluateWays(grid: SymbolId[][]): WinLine[] {
  const wins: WinLine[] = [];
  const symbolCounts = new Map<SymbolId, { count: number; positions: [number, number][] }>();

  for (const symId of REGULAR_IDS) {
    const positions: [number, number][] = [];
    let count = 0;
    let broken = false;
    for (let reel = 0; reel < REEL_COUNT && !broken; reel++) {
      const reelSyms = grid[reel];
      const matched = reelSyms.some(
        (s) => s === symId || s === 'wild'
      );
      if (matched) {
        count++;
        // collect all matching positions on this reel
        for (let row = 0; row < ROW_COUNT; row++) {
          if (reelSyms[row] === symId || reelSyms[row] === 'wild') {
            positions.push([reel, row]);
          }
        }
      } else {
        broken = true;
      }
    }
    if (count >= 3) {
      symbolCounts.set(symId, { count, positions });
    }
  }

  for (const [symId, { count, positions }] of symbolCounts) {
    const sym = SYMBOLS[symId];
    const payIdx = count - 3;
    const basePay = sym.pays[Math.min(payIdx, 2)];
    if (basePay > 0) {
      wins.push({
        symbols: [symId],
        pp: basePay,
        count,
        positions,
      });
    }
  }
  return wins;
}

function countScatters(grid: SymbolId[][]): number {
  let c = 0;
  for (let r = 0; r < REEL_COUNT; r++) for (let row = 0; row < ROW_COUNT; row++) if (grid[r][row] === 'scatter') c++;
  return c;
}

function pickJackpot(): { type: 'mini' | 'minor' | 'major' | 'grand'; amount: number } {
  const amount = 30 + Math.floor(Math.random() * 271);
  const type = amount < 90 ? 'mini' : amount < 170 ? 'minor' : amount < 240 ? 'major' : 'grand';
  return { type, amount };
}

export function spin(stickyPositions: [number, number][] = []): SpinResult {
  const grid: SymbolId[][] = [];
  for (let reel = 0; reel < REEL_COUNT; reel++) {
    const col: SymbolId[] = [];
    for (let row = 0; row < ROW_COUNT; row++) {
      col.push(weightedPick());
    }
    grid.push(col);
  }

  // Sticky Puke Wilds are fixed in their previous reel positions for this spin only.
  for (const [reel, row] of stickyPositions) {
    if (grid[reel] && row >= 0 && row < ROW_COUNT) grid[reel][row] = 'wild';
  }

  const initialGrid = grid.map((reel) => [...reel]);

  // Each reel containing a Wild independently has a 50% chance to expand.
  const wildColumns = grid
    .map((reel, index) => reel.includes('wild') ? index : -1)
    .filter((index) => index >= 0);
  const expandedWildColumns = wildColumns.filter(() => Math.random() < 0.5);
  for (const reel of expandedWildColumns) {
    for (let row = 0; row < ROW_COUNT; row++) grid[reel][row] = 'wild';
  }

  const wins = evaluateWays(grid);
  const scatterCount = countScatters(grid);

  let totalPP = wins.reduce((s, w) => s + w.pp, 0);
  let freeSpinsAwarded = 0;
  let bonusAwarded: number | null = null;
  let jackpot: SpinResult['jackpot'] = null;

  // Scatter free spins: 3=6, 4=10, 5=15
  if (scatterCount >= 3) {
    freeSpinsAwarded = scatterCount >= 5 ? 15 : scatterCount >= 4 ? 10 : 6;
  }

  // Toxic Bonus is a feature trigger only in the source HTML.
  // It does not grant an additional PP, spins, or multiplier.

  // Hazard mystery symbol: all hazard symbols on grid reveal same random regular symbol
  let hazardPositions: [number, number][] = [];
  const hazardReveals: { position: [number, number]; symbol: SymbolId }[] = [];
  for (let r = 0; r < REEL_COUNT; r++) for (let row = 0; row < ROW_COUNT; row++) if (grid[r][row] === 'hazard') hazardPositions.push([r, row]);
  if (hazardPositions.length > 0) {
    for (const [r, row] of hazardPositions) {
      const reveal = REGULAR_IDS[Math.floor(Math.random() * REGULAR_IDS.length)];
      hazardReveals.push({ position: [r, row], symbol: reveal });
      grid[r][row] = reveal;
    }
    // re-evaluate after reveal, replacing the original wins
    const revealedWins = evaluateWays(grid);
    wins.length = 0;
    wins.push(...revealedWins);
    totalPP = wins.reduce((s, w) => s + w.pp, 0);
  }

  // Jackpot symbol: 3+ on grid triggers jackpot
  let jackpotCount = 0;
  for (let r = 0; r < REEL_COUNT; r++) for (let row = 0; row < ROW_COUNT; row++) if (grid[r][row] === 'jackpot') jackpotCount++;
  if (jackpotCount >= 3) {
    const jp = pickJackpot()!;
    jackpot = jp;
    totalPP += jp.amount;
  }

  // No consolation prize — losing spins pay 0 PP
  const xpGained = 1;

  return {
    grid,
    initialGrid,
    hazardReveals,
    wins,
    totalPP,
    xpGained,
    jackpot,
    freeSpinsAwarded,
    bonusAwarded,
    scatterCount,
    radiationSweepCount: grid.flat().filter((id) => id === 'radiationSweep').length,
    bonusReelCount: grid.filter((reel) => reel.includes('bonus')).length,
    hazardPositions,
    stickyWildPositions: grid.flatMap((reel, reelIndex) => reel
      .map((id, rowIndex) => id === 'wild' && !stickyPositions.some(([c, r]) => c === reelIndex && r === rowIndex) ? [reelIndex, rowIndex] as [number, number] : null)
      .filter((position): position is [number, number] => position !== null)),
    expandedWildColumns,
    potFull: false,
  };
}

export function doubleUpGamble(): boolean {
  return Math.random() < 0.5;
}

export function getSymbol(id: SymbolId): SlotSymbol {
  return SYMBOLS[id];
}

/** Random spin for visual reel blur (not evaluated) */
export function randomReelStrip(length: number): SymbolId[] {
  const arr: SymbolId[] = [];
  for (let i = 0; i < length; i++) arr.push(weightedPick());
  return arr;
}
