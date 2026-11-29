import { useEffect, useState } from 'react';
import type { Screen } from '../types';
import { NavDropdown } from './NavDropdown';
import { formatPP, ppToUsd, MIN_UNLOCK_PP } from '../constants';
import { useAuth } from '../lib/auth';

interface HeaderProps {
  active: Screen;
  onChange: (s: Screen, target?: string) => void;
  children?: React.ReactNode;
  lockedPP: number;
  withdrawablePP: number;
  xp: number;
}

const XP_PER_LEVEL = 1000;

export function Header({
  active,
  onChange,
  children,
  lockedPP,
  withdrawablePP,
  xp,
}: HeaderProps) {
  const { signOut } = useAuth();
  const [time, setTime] = useState('');
  const [artLoaded, setArtLoaded] = useState(true);

  useEffect(() => {
    const tick = () => setTime(new Date().toISOString().slice(11, 16) + ' UTC');
    tick();
    const interval = setInterval(tick, 30000);
    return () => clearInterval(interval);
  }, []);

  const lockedProgress = Math.min(100, (lockedPP / MIN_UNLOCK_PP) * 100);
  const currentLevel = Math.floor(xp / XP_PER_LEVEL) + 1;
  const xpIntoLevel = xp % XP_PER_LEVEL;
  const xpProgress = (xpIntoLevel / XP_PER_LEVEL) * 100;

  return (
    <header className="sticky top-0 z-40 safe-top bg-black">
      <div className={artLoaded ? "relative w-full overflow-visible" : "hidden"}>
        <img
          src="/header-art.png"
          alt="Puke Town Cash Lab"
          className="block h-auto w-full select-none"
          draggable={false}
          onLoad={() => setArtLoaded(true)}
          onError={() => setArtLoaded(false)}
        />

        {/* Existing navigation menu, aligned over the artwork's menu button */}
        <div className="absolute z-50" style={{ left: '1.4%', top: '12.5%', width: '8.4%', height: '22.5%' }}>
          <NavDropdown active={active} onChange={onChange} artworkTrigger />
        </div>

        <button
          type="button"
          aria-label="Go to home"
          onClick={() => onChange('home')}
          className="absolute z-40 rounded-xl bg-transparent"
          style={{ left: '10.2%', top: '12.5%', width: '8.2%', height: '22.5%' }}
        />

        <button
          type="button"
          aria-label="Open profile"
          onClick={() => onChange('profile')}
          className="absolute z-40 rounded-xl bg-transparent"
          style={{ left: '85.2%', top: '12.5%', width: '8.2%', height: '22.5%' }}
        />

        {/* Locked vault: fill and live balance sit inside the artwork's empty bar */}
        <div
          className="absolute overflow-hidden rounded-full"
          style={{ left: '16.1%', top: '57.4%', width: '18.5%', height: '4.1%' }}
          aria-label={`Locked vault ${formatPP(lockedPP)} of ${formatPP(MIN_UNLOCK_PP)} PP`}
        >
          <div
            className="h-full rounded-full transition-[width] duration-500"
            style={{
              width: `${lockedProgress}%`,
              background: 'linear-gradient(90deg, rgba(57,255,20,.38), rgba(57,255,20,.9))',
              boxShadow: '0 0 9px rgba(57,255,20,.85)',
            }}
          />
        </div>
        <div
          className="absolute flex items-center justify-center whitespace-nowrap font-mono font-bold text-white"
          style={{ left: '16.1%', top: '57.2%', width: '18.5%', height: '4.5%', fontSize: 'clamp(6px, 1.55vw, 13px)', textShadow: '0 1px 3px #000, 0 0 5px #000' }}
        >
          {formatPP(lockedPP)} / 50,000 PP · {Math.round(lockedProgress)}%
        </div>

        {/* Withdrawable balance is rendered inside the green-edged display window */}
        <div
          className="absolute flex items-center justify-center whitespace-nowrap font-mono font-black text-lime-300"
          style={{ left: '83.9%', top: '48.8%', width: '8.3%', height: '7.1%', fontSize: 'clamp(7px, 1.8vw, 15px)', textShadow: '0 0 5px #39ff14' }}
        >
          {formatPP(withdrawablePP)}
        </div>

        {/* XP level and progress, using the existing 1,000 XP level system */}
        <div
          className="absolute flex items-center font-black italic text-white"
          style={{ left: '21.2%', top: '73.1%', width: '7.2%', height: '11%', fontSize: 'clamp(12px, 3.2vw, 27px)', textShadow: '0 2px 4px #000' }}
        >
          {currentLevel}
        </div>
        <div
          className="absolute overflow-hidden rounded-full"
          style={{ left: '30.0%', top: '77.3%', width: '36.3%', height: '4.6%' }}
          aria-label={`Level ${currentLevel}, ${xpIntoLevel} of ${XP_PER_LEVEL} XP`}
        >
          <div
            className="h-full rounded-full transition-[width] duration-500"
            style={{
              width: `${xpProgress}%`,
              background: 'linear-gradient(90deg, rgba(57,255,20,.35), rgba(57,255,20,.95))',
              boxShadow: '0 0 10px rgba(57,255,20,.9)',
            }}
          />
        </div>
        <div
          className="absolute flex items-center justify-center whitespace-nowrap font-mono font-bold text-white"
          style={{ left: '30.0%', top: '77.2%', width: '36.3%', height: '4.8%', fontSize: 'clamp(6px, 1.5vw, 12px)', textShadow: '0 1px 3px #000, 0 0 4px #000' }}
        >
          {xpIntoLevel.toLocaleString()} / {XP_PER_LEVEL.toLocaleString()} XP
        </div>
        <div
          className="absolute flex items-center justify-center whitespace-nowrap font-mono font-bold text-lime-300"
          style={{ left: '76.4%', top: '78.1%', width: '17.5%', height: '5.4%', fontSize: 'clamp(7px, 1.65vw, 14px)', textShadow: '0 0 5px #39ff14' }}
        >
          {xp.toLocaleString()} XP
        </div>
      </div>

      {!artLoaded && (
        <div className="border-b border-toxic-900/40 bg-ink-900/90 px-3 py-3">
          <div className="mb-3 flex items-center justify-between">
            <NavDropdown active={active} onChange={onChange} />
            <button onClick={() => onChange('profile')} className="text-xs text-toxic-300">Profile</button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-[9px] uppercase text-toxic-400/70">Locked Contagion Vault</div>
              <div className="font-mono text-sm font-bold text-toxic-300">{formatPP(lockedPP)} / 50,000 PP ({Math.round(lockedProgress)}%)</div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-black"><div className="h-full bg-toxic-400" style={{ width: `${lockedProgress}%` }} /></div>
            </div>
            <div className="text-right">
              <div className="text-[9px] uppercase text-radioactive-400/70">Withdrawable PP</div>
              <div className="font-mono text-sm font-bold text-radioactive-300">{formatPP(withdrawablePP)} PP</div>
              <div className="text-xs text-radioactive-300/70">${ppToUsd(withdrawablePP).toFixed(2)}</div>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 border-t border-toxic-900/30 pt-2 text-xs">
            <span className="font-bold text-radioactive-300">LVL {currentLevel}</span>
            <span className="font-mono text-toxic-300">{xpIntoLevel}/{XP_PER_LEVEL} XP</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-black"><div className="h-full bg-toxic-400" style={{ width: `${xpProgress}%` }} /></div>
          </div>
        </div>
      )}

      {/* Keep the existing UTC clock, install-related children and sign-out action */}
      <div className="flex items-center justify-between border-b border-toxic-900/40 bg-ink-900/90 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">{children}</div>
        <div className="flex items-center gap-3">
          <div className="text-right font-mono">
            <div className="text-[10px] text-toxic-100/60">{time}</div>
            <div className="text-[8px] text-toxic-100/35">Resets 00:00 UTC</div>
          </div>
          <button
            onClick={() => signOut()}
            className="text-[10px] text-gray-400 transition-colors hover:text-red-400"
          >
            Logout
          </button>
        </div>
      </div>
    </header>
  );
}
