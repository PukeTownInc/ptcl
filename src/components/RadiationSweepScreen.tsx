import { useState } from 'react';

type RewardType = 'pp' | 'spins' | 'xp';
type Tile = { type: 'trap' } | { type: RewardType };

const REWARDS: Record<RewardType, number> = { pp: 100, spins: 1, xp: 100 };
const REWARD_ART: Record<RewardType | 'trap', string> = {
  pp: '/symbols/radiation-sweep-pp.png',
  spins: '/symbols/radiation-sweep-free-spins.png',
  xp: '/symbols/radiation-sweep-xp.png',
  trap: '/symbols/radiation-sweep-toxic-trap.png',
};

interface Props {
  onClose: () => void;
  onBank: (rewards: { pp: number; spins: number; xp: number }) => void;
}

function shuffledTiles(): Tile[] {
  const tiles: Tile[] = [
    { type: 'trap' }, { type: 'trap' }, { type: 'trap' },
    { type: 'pp' }, { type: 'pp' },
    { type: 'spins' }, { type: 'spins' },
    { type: 'xp' }, { type: 'xp' },
  ];
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  return tiles;
}

export function RadiationSweepScreen({ onClose, onBank }: Props) {
  const [tiles, setTiles] = useState<Tile[]>(shuffledTiles);
  const [revealed, setRevealed] = useState<number[]>([]);
  const [pending, setPending] = useState({ pp: 0, spins: 0, xp: 0 });
  const [finished, setFinished] = useState(false);
  const [lost, setLost] = useState(false);
  const [banked, setBanked] = useState(false);
  const [awaitingChoice, setAwaitingChoice] = useState(false);
  const [bankedRewards, setBankedRewards] = useState({ pp: 0, spins: 0, xp: 0 });

  const safeCount = revealed.filter((index) => tiles[index].type !== 'trap').length;

  function bankLoot() {
    if (finished || pending.pp + pending.spins + pending.xp === 0) return;
    onBank(pending);
    setBankedRewards(pending);
    setPending({ pp: 0, spins: 0, xp: 0 });
    setFinished(true);
    setBanked(true);
  }

  function reveal(index: number) {
    if (finished || revealed.includes(index)) return;
    if (awaitingChoice) return;
    const tile = tiles[index];
    setRevealed((prev) => [...prev, index]);
    setAwaitingChoice(false);
    if (tile.type === 'trap') {
      setPending({ pp: 0, spins: 0, xp: 0 });
      setFinished(true);
      setLost(true);
      return;
    }
    const amount = REWARDS[tile.type];
    setPending((prev) => ({ ...prev, [tile.type]: prev[tile.type] + amount }));
    setAwaitingChoice(true);
    if (safeCount + 1 === 6) {
      // All six safe tiles are collected: secure them automatically.
      onBank({
        pp: pending.pp + (tile.type === 'pp' ? amount : 0),
        spins: pending.spins + (tile.type === 'spins' ? amount : 0),
        xp: pending.xp + (tile.type === 'xp' ? amount : 0),
      });
      setPending({ pp: 0, spins: 0, xp: 0 });
      setFinished(true);
      setBanked(true);
      setBankedRewards({ pp: pending.pp + (tile.type === 'pp' ? amount : 0), spins: pending.spins + (tile.type === 'spins' ? amount : 0), xp: pending.xp + (tile.type === 'xp' ? amount : 0) });
    }
  }

  function close() {
    if (pending.pp + pending.spins + pending.xp > 0 && !finished) bankLoot();
    onClose();
  }

  return (
    <div className="absolute left-0 right-0 top-0 z-[70] flex h-[39.1%] items-start justify-center overflow-hidden px-1 pt-1 pointer-events-none" role="dialog" aria-modal="true" aria-label="Radiation Sweep">
      <section className="pointer-events-auto relative h-full max-h-full w-auto max-w-full aspect-[3/2] min-h-0 overflow-hidden rounded-xl bg-transparent text-white shadow-[0_0_35px_#9a35ef88]">
        <img src="/radiation-sweep.png" alt="Radiation Sweep game board artwork" className="absolute inset-0 h-full w-full object-fill pointer-events-none opacity-75" />
        <button onClick={close} aria-label="Close Radiation Sweep" className="absolute right-[1.1%] top-[1.2%] z-30 w-[4%] min-w-7 aspect-square rounded-lg border-2 border-purple-200 bg-[#230c35dd] text-xl font-black">×</button>
        <div className="absolute left-[24.2%] top-[15.1%] z-10 grid h-[66.2%] w-[52.5%] grid-cols-3 grid-rows-3 gap-x-[1.35%] gap-y-[1.8%]">
          {tiles.map((tile, index) => {
            const isRevealed = revealed.includes(index);
            const isTrap = isRevealed && tile.type === 'trap';
            const type = tile.type;
            return (
              <button key={index} type="button" disabled={isRevealed || finished || awaitingChoice} onClick={() => reveal(index)} aria-label={isRevealed ? (isTrap ? 'Toxic trap' : `${type} reward`) : `Covered tile ${index + 1}`} className={`min-h-0 min-w-0 overflow-hidden rounded-[14%] transition active:scale-95 ${isRevealed ? 'border-2 border-lime-300 shadow-[0_0_15px_#aaff35]' : 'border-0 bg-transparent'} ${isTrap ? 'animate-pulse bg-red-950' : ''}`}>
                {isRevealed ? (
                  <span className={`flex h-full w-full flex-col items-center justify-center gap-1 bg-[#020802] p-1 text-[clamp(10px,1.45vw,18px)] font-black leading-tight text-lime-100 ${isTrap ? 'text-red-100' : ''}`}>
                    <img src={REWARD_ART[type]} alt="" className="h-[70%] w-[72%] object-contain" />
                    {isTrap ? 'TOXIC TRAP' : `+${REWARDS[type as RewardType].toLocaleString()} ${type.toUpperCase()}`}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="pointer-events-none absolute inset-0 z-20 text-center font-black text-white [text-shadow:0_0_7px_#000,0_0_10px_#000]">
          <span className="absolute left-[92.3%] top-[30%] w-[8.4%] -translate-x-1/2 -translate-y-1/2 text-[clamp(15px,2.4vw,29px)]">{pending.pp || ''}</span>
          <span className="absolute left-[92.3%] top-[41.7%] w-[8.4%] -translate-x-1/2 -translate-y-1/2 text-[clamp(15px,2.4vw,29px)]">{pending.spins || ''}</span>
          <span className="absolute left-[92.3%] top-[53.4%] w-[8.4%] -translate-x-1/2 -translate-y-1/2 text-[clamp(15px,2.4vw,29px)]">{pending.xp || ''}</span>
        </div>
        {awaitingChoice && (
          <div className="pointer-events-none absolute inset-0 z-30">
            <button aria-label="Pick again" onClick={() => setAwaitingChoice(false)} className="pointer-events-auto absolute left-[24%] top-[81%] h-[17%] w-[25%] bg-transparent" />
            <button aria-label="Take loot" onClick={bankLoot} className="pointer-events-auto absolute left-[50.8%] top-[81%] h-[17%] w-[25.2%] bg-transparent" />
          </div>
        )}
        {(lost || banked) && (
          <div className="absolute left-1/2 top-[2%] z-40 w-[min(78%,420px)] -translate-x-1/2 rounded-lg border-2 border-lime-300 bg-[#100c18f5] p-2 text-center text-xs font-black shadow-xl">
            {lost ? <>TOXIC WASTE TRAP — GAME OVER<small className="block font-medium">All unbanked loot lost. Banked balances are safe.</small></> : <>LOOT BANKED<small className="block font-medium">+{bankedRewards.pp} PP · +{bankedRewards.spins} spins · +{bankedRewards.xp} XP</small></>}
            <button onClick={onClose} className="mt-2 rounded-md border border-lime-300 bg-[#365d00] px-4 py-1">RETURN TO REELS</button>
          </div>
        )}
      </section>
    </div>
  );
}
