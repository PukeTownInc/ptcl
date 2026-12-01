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

  for (const symId of REGULAR_IDS) {
    const columns: [number, number][][] = [];
    for (let reel = 0; reel < REEL_COUNT; reel++) {
      const matches: [number, number][] = [];
      for (let row = 0; row < ROW_COUNT; row++) {
        const landed = grid[reel][row];
        if (landed === symId || landed === 'wild') matches.push([reel, row]);
      }
      if (matches.length === 0) break;
      columns.push(matches);
    }

    const count = columns.length;
    if (count < 3) continue;
    const prize = SYMBOLS[symId].pays[Math.min(count - 3, 2)];
    if (prize <= 0) continue;

    // The source game pays once per qualifying symbol, while retaining every
    // distinct left-to-right row combination for its win-path animation.
    const paths: [number, number][][] = [];
    const buildPaths = (columnIndex: number, path: [number, number][]) => {
      if (columnIndex === columns.length) {
        paths.push(path.slice());
        return;
      }
      for (const position of columns[columnIndex]) {
        buildPaths(columnIndex + 1, [...path, position]);
      }
    };
    buildPaths(0, []);

    const positions = [...new Map(
      paths.flat().map((position) => [position.join(':'), position])
    ).values()];
    wins.push({ symbols: [symId], pp: prize, xp: 0, count, positions, paths });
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

  // Trigger counts are based on the landed symbols, before Hazard mutations.
  const landedScatterCount = countScatters(grid);
  const landedBonusReelCount = grid.filter((reel) => reel.includes('bonus')).length;
  const landedJackpotCount = grid.flat().filter((id) => id === 'jackpot').length;
  const landedRadiationSweepCount = grid.flat().filter((id) => id === 'radiationSweep').length;

  // Resolve each Hazard independently, matching the source game's reveal phase.
  const hazardPositions: [number, number][] = [];
  const hazardReveals: { position: [number, number]; symbol: SymbolId }[] = [];
  for (let reel = 0; reel < REEL_COUNT; reel++) {
    for (let row = 0; row < ROW_COUNT; row++) {
      if (grid[reel][row] !== 'hazard') continue;
      const position: [number, number] = [reel, row];
      hazardPositions.push(position);
      const symbol = REGULAR_IDS[Math.floor(Math.random() * REGULAR_IDS.length)];
      hazardReveals.push({ position, symbol });
      grid[reel][row] = symbol;
    }
  }
  const hazardResolvedGrid = grid.map((reel) => [...reel]);

  // Wild expansion happens only after the Hazard reveal has completed.
  const wildColumns = grid
    .map((reel, index) => reel.includes('wild') ? index : -1)
    .filter((index) => index >= 0);
  const expandedWildColumns = wildColumns.filter(() => Math.random() < 0.5);
  for (const reel of expandedWildColumns) {
    for (let row = 0; row < ROW_COUNT; row++) grid[reel][row] = 'wild';
  }

  const wins = evaluateWays(grid);
  const scatterCount = landedScatterCount;
  let totalPP = wins.reduce((sum, win) => sum + win.pp, 0);
  let freeSpinsAwarded = 0;
  let bonusAwarded: number | null = null;
  let jackpot: SpinResult['jackpot'] = null;

  if (scatterCount >= 3) {
    freeSpinsAwarded = scatterCount >= 5 ? 15 : scatterCount >= 4 ? 10 : 6;
  }

  // Toxic Bonus remains a feature trigger only; it grants no invented reward.
  if (landedJackpotCount >= 3) {
    const jp = pickJackpot();
    jackpot = jp;
    totalPP += jp.amount;
  }


  // No consolation prize — losing spins pay 0 PP
  const xpGained = 1;

  return {
    grid,
    initialGrid,
    hazardReveals,
    hazardResolvedGrid,
    wins,
    totalPP,
    xpGained,
    jackpot,
    freeSpinsAwarded,
    bonusAwarded,
    scatterCount,
    radiationSweepCount: landedRadiationSweepCount,
    bonusReelCount: landedBonusReelCount,
    hazardPositions,
    // Only newly landed Wilds outside columns that contained a Wild this spin
    // become sticky; the source game excludes every Wild column from freshWilds.
    stickyWildPositions: grid.flatMap((reel, reelIndex) => reel
      .map((id, rowIndex) => id === 'wild'
        && !wildColumns.includes(reelIndex)
        && !stickyPositions.some(([column, row]) => column === reelIndex && row === rowIndex)
        ? [reelIndex, rowIndex] as [number, number]
        : null)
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
