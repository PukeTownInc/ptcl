import { useEffect, useRef, useState } from 'react';
import {
  User, Target, Trophy, Gamepad2, Box, Zap, Wallet, Settings,
  ChevronDown, ChevronRight, Users,
} from 'lucide-react';
import type { Screen } from '../types';

type MenuItem = { id: Screen; label: string; icon: typeof User };
type MenuCategory = {
  id: string;
  label: string;
  icon: typeof User;
  items: MenuItem[];
};

const CATEGORIES: MenuCategory[] = [
  {
    id: 'allies',
    label: 'TOXIC ALLIES',
    icon: Users,
    items: [{ id: 'profile', label: 'Radiation Profile', icon: User }],
  },
  {
    id: 'infection',
    label: 'INFECTION & RANKS',
    icon: Trophy,
    items: [
      { id: 'missions', label: 'Daily Contamination', icon: Target },
      { id: 'leaderboards', label: 'Infection Ranks', icon: Trophy },
    ],
  },
  {
    id: 'gaming',
    label: 'INFECTIOUS GAMING',
    icon: Gamepad2,
    items: [
      { id: 'slots', label: 'Reactor Reels', icon: Gamepad2 },
      { id: 'contagioncache', label: 'Contagion Cache', icon: Box },
      { id: 'plinko', label: 'Radioactive Plinko', icon: Gamepad2 },
    ],
  },
  {
    id: 'ecosystem',
    label: 'ECOSYSTEM OPTIONS',
    icon: Settings,
    items: [
      { id: 'roadmap', label: 'Fallout Forecast', icon: Zap },
      { id: 'withdraw', label: 'Waste Withdrawal', icon: Wallet },
      { id: 'settings', label: 'Lab Controls', icon: Settings },
    ],
  },
];

export function NavDropdown({ active, onChange, artworkTrigger = false }: { active: Screen; onChange: (s: Screen, target?: string) => void; artworkTrigger?: boolean }) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    allies: false,
    infection: false,
    gaming: false,
    ecosystem: false,
  });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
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
            backgroundImage: 'url(/nav-dropdown.png)',
            backgroundSize: '100% 100%',
            backgroundRepeat: 'no-repeat',
          }}
          role="menu"
          aria-label="Puke Town navigation"
        >
          {/* The PNG supplies the approved frame and decorations. The menu itself is live HTML. */}
          <div
            className="absolute flex flex-col gap-2 overflow-y-auto"
            style={{
              left: '12%',
              right: '12%',
              top: '27%',
              bottom: '19%',
              padding: '3px 2px 5px',
              background: 'rgba(0, 5, 2, 0.97)',
              scrollbarWidth: 'thin',
              scrollbarColor: '#72ff00 #071007',
            }}
          >
            {CATEGORIES.map(category => {
              const CategoryIcon = category.icon;
              const isExpanded = expanded[category.id];
              const categoryActive = category.items.some(item => item.id === active);

              return (
                <section key={category.id} className="shrink-0">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={`nav-submenu-${category.id}`}
                    onClick={() => setExpanded(current => ({ ...current, [category.id]: !current[category.id] }))}
                    className="w-full flex items-center gap-2 rounded-full border-2 px-2 py-2 text-left font-black tracking-wide text-[clamp(10px,2.7vw,17px)] text-yellow-300"
                    style={{
                      minHeight: '42px',
                      borderColor: '#d4ff39',
                      background: 'linear-gradient(180deg,#45494a 0%,#101514 48%,#030504 100%)',
                      boxShadow: 'inset 0 1px 4px #ffffff70, 0 0 8px #63ff00a8, 0 0 3px #df38ff',
                    }}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-yellow-300 bg-black text-yellow-300">
                      <CategoryIcon size={18} />
                    </span>
                    <span className="min-w-0 flex-1 leading-tight">{category.label}</span>
                    {isExpanded ? <ChevronDown size={22} className="shrink-0" /> : <ChevronRight size={22} className="shrink-0" />}
                    {categoryActive && <span className="sr-only">Contains current page</span>}
                  </button>

                  {isExpanded && (
                    <div id={`nav-submenu-${category.id}`} className="mt-1 overflow-hidden rounded-xl border border-lime-500/80">
                      {category.items.map(item => {
                        const ItemIcon = item.icon;
                        const selected = active === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="menuitem"
                            aria-current={selected ? 'page' : undefined}
                            onClick={() => handleSelect(item.id)}
                            className="w-full flex items-center gap-3 border-b border-green-900/80 px-3 py-2 text-left text-[clamp(11px,2.9vw,17px)] font-semibold last:border-b-0"
                            style={{
                              color: selected ? '#d9ff77' : '#f4eaff',
                              background: selected
                                ? 'linear-gradient(90deg,#285d0b,#071008)'
                                : 'linear-gradient(90deg,#061508,#020603)',
                              boxShadow: selected ? 'inset 0 0 12px #78ff3670' : 'none',
                            }}
                          >
                            <ItemIcon size={18} className="shrink-0 text-yellow-300" />
                            <span className="flex-1">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
