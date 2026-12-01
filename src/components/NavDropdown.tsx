import { useEffect, useRef, useState } from 'react';
import type { Screen } from '../types';

const MENU_ITEMS: { id: Screen; label: string; top: string; height: string }[] = [
  { id: 'profile', label: 'Radiation Profile', top: '15.4%', height: '5.1%' },
  { id: 'missions', label: 'Daily Contamination', top: '28.8%', height: '4.7%' },
  { id: 'leaderboards', label: 'Infection Ranks', top: '33.5%', height: '4.7%' },
  { id: 'slots', label: 'Reactor Reels', top: '45.8%', height: '4.7%' },
  { id: 'contagioncache', label: 'Contagion Cache', top: '50.5%', height: '4.7%' },
  { id: 'plinko', label: 'Radioactive Plinko', top: '55.2%', height: '4.7%' },
  { id: 'roadmap', label: 'Fallout Forecast', top: '66.6%', height: '4.7%' },
  { id: 'withdraw', label: 'Waste Withdrawal', top: '71.3%', height: '4.7%' },
  { id: 'settings', label: 'Lab Controls', top: '76.0%', height: '4.7%' },
];

export function NavDropdown({ active, onChange, artworkTrigger = false }: { active: Screen; onChange: (s: Screen, target?: string) => void; artworkTrigger?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handleSelect = (screen: Screen) => {
    onChange(screen);
    setOpen(false);
  };

  return (
    <div ref={ref} className={artworkTrigger ? 'relative h-full w-full' : 'relative'}>
      <button
        onClick={() => setOpen(value => !value)}
        className={artworkTrigger ? 'h-full w-full rounded-none bg-transparent' : 'flex items-center gap-2 active:scale-[0.97] transition-transform'}
        aria-label="Toggle navigation menu"
        aria-expanded={open}
        aria-haspopup="true"
      >
        {artworkTrigger ? <span className="sr-only">Toggle navigation menu</span> : (
          <>
            <div className="relative">
              <div className="w-9 h-9 rounded-lg bg-gradient-to-b from-toxic-400 to-toxic-700 flex items-center justify-center animate-glow-pulse">
                <img src="/logo-192.png" alt="Menu" style={{ height: '28px', width: '28px', objectFit: 'contain', display: 'block' }} />
              </div>
              <div className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-radioactive-400 animate-pulse" />
            </div>
            <div className="text-left">
              <h1 className="font-display font-black text-sm text-toxic-400 neon-text leading-none tracking-wide">PUKE TOWN</h1>
              <p className="text-[8px] font-mono text-radioactive-400/70 leading-none mt-0.5">CASH LAB</p>
            </div>
          </>
        )}
      </button>

      {open && (
        <div
          className={`absolute ${artworkTrigger ? 'top-full left-0' : 'top-[50px] left-0'} z-[999]`}
          style={{
            width: 'min(88vw, 560px, 51.65vh)',
            aspectRatio: '628 / 924',
          }}
          role="menu"
          aria-label="Puke Town navigation"
        >
          <img
            src="/nav-dropdown.png"
            alt="Puke Town navigation menu with Toxic Allies, Infection and Ranks, Infectious Gaming, and Ecosystem Options"
            draggable={false}
            className="block h-full w-full select-none"
          />
          {MENU_ITEMS.map(item => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              aria-label={item.label}
              aria-current={active === item.id ? 'page' : undefined}
              title={item.label}
              onClick={() => handleSelect(item.id)}
              className="absolute block cursor-pointer rounded-sm bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white"
              style={{
                left: '11.5%',
                width: '82%',
                top: item.top,
                height: item.height,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
