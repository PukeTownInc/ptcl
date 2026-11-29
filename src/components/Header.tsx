import { useState } from 'react';
import type { Screen } from '../types';
import { NavDropdown } from './NavDropdown';
import { formatPP, ppToUsd, MIN_UNLOCK_PP } from '../constants';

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
  const [artLoaded, setArtLoaded] = useState(true);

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
          style={{ left: '15.4%', top: '61.0%', width: '21.8%', height: '3.5%' }}
          aria-label={`Locked vault ${formatPP(lockedPP)} of ${formatPP(MIN_UNLOCK_PP)} PP`}
        >
          <div
            className="h-full rounded-full transition-[width] duration-500"
            style={{
              width: `${lockedProgress}%`,
              minWidth: lockedProgress > 0 ? '2px' : '0',
              background: 'linear-gradient(90deg, #7928c8, #c77dff)',
              boxShadow: '0 0 5px rgba(180,90,255,.65)',
            }}
          />
        </div>
        <div
          className="absolute flex items-center justify-between whitespace-nowrap font-mono font-bold"
          style={{ left: '22.0%', top: '50.5%', width: '15.0%', height: '6.0%', paddingLeft: '0%', paddingRight: '0%', fontSize: 'clamp(7px, 1.2vw, 10px)', lineHeight: 1, color: '#e4c2ff', textShadow: '0 1px 3px #000, 0 0 5px #000' }}
          aria-label={`Locked vault balance ${formatPP(lockedPP)} PP, ${Math.round(lockedProgress)} percent full`}
        >
          <span>{formatPP(lockedPP)} PP</span>
          <span>{Math.round(lockedProgress)}%</span>
        </div>

        {/* PP balance occupies the open black area; USD value is centred in the green-edged box */}
        <div
          className="absolute flex items-center justify-center whitespace-nowrap font-mono font-black text-lime-300"
          style={{ left: '73.0%', top: '50.5%', width: '8.5%', height: '8.0%', fontSize: 'clamp(5px, 1.15vw, 10px)', color: '#a8ff72', textShadow: '0 0 4px #39ff14' }}
          aria-label={`Withdrawable balance ${formatPP(withdrawablePP)} PP`}
        >
          {formatPP(withdrawablePP)} PP
        </div>
        <div
          className="absolute flex items-center justify-center whitespace-nowrap font-mono font-black text-lime-300"
          style={{ left: '82.0%', top: '48.5%', width: '11.5%', height: '11.5%', fontSize: 'clamp(7px, 1.8vw, 15px)', textShadow: '0 0 5px #39ff14' }}
          aria-label={`Withdrawable value ${ppToUsd(withdrawablePP).toFixed(2)} US dollars`}
        >
          ${ppToUsd(withdrawablePP).toFixed(2)}
        </div>

        {/* XP level and progress, using the existing 1,000 XP level system */}
        <div
          className="absolute flex items-center font-black italic text-white"
          style={{ left: '22.8%', top: '79.0%', width: '4.8%', height: '6.0%', fontSize: 'clamp(12px, 2.8vw, 23px)', color: '#c77dff', textShadow: '0 1px 4px #000, 0 0 6px rgba(180,90,255,.75)' }}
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
          className="absolute flex items-center justify-between whitespace-nowrap font-mono font-bold text-lime-300"
          style={{ left: '49.0%', top: '78.1%', width: '42.5%', height: '5.4%', fontSize: 'clamp(7px, 1.65vw, 14px)', textShadow: '0 0 5px #39ff14' }}
          aria-label={`${xpIntoLevel.toLocaleString()} XP earned this level, ${Math.round(xpProgress)} percent complete`}
        >
          <span>{xpIntoLevel.toLocaleString()} XP</span>
          <span>{Math.round(xpProgress)}%</span>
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

      {/* Retain optional app actions, but remove the obsolete clock and logout strip */}
      {children && (
        <div className="flex items-center border-b border-toxic-900/40 bg-ink-900/90 px-3 py-1.5">
          {children}
        </div>
      )}
    </header>
  );
}
