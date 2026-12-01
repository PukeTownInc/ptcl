import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Screen } from '../types';

type MenuItem = { id: Screen; label: string };
type MenuCategory = {
  id: string;
  label: string;
  artwork: { x: number; y: number; width: number; height: number };
  items: Array<MenuItem & { artwork: { x: number; y: number; width: number; height: number } }>;
};

// Artwork coordinates are crops from the single approved public/nav-dropdown.png master.
// To add a destination, add its Screen id, label and matching approved artwork crop here.
const CATEGORIES: MenuCategory[] = [
  {
    id: 'allies',
    label: 'Toxic Allies',
    artwork: { x: 56, y: 77, width: 550, height: 68 },
    items: [
      { id: 'profile', label: 'Radiation Profile', artwork: { x: 74, y: 141, width: 512, height: 53 } },
    ],
  },
  {
    id: 'infection',
    label: 'Infection & Ranks',
    artwork: { x: 56, y: 200, width: 550, height: 69 },
    items: [
      { id: 'missions', label: 'Daily Contamination', artwork: { x: 74, y: 265, width: 512, height: 45 } },
      { id: 'leaderboards', label: 'Infection Ranks', artwork: { x: 74, y: 308, width: 512, height: 45 } },
    ],
  },
  {
    id: 'gaming',
    label: 'Infectious Gaming',
    artwork: { x: 56, y: 359, width: 550, height: 66 },
    items: [
      { id: 'slots', label: 'Reactor Reels', artwork: { x: 74, y: 422, width: 512, height: 45 } },
      { id: 'contagioncache', label: 'Contagion Cache', artwork: { x: 74, y: 465, width: 512, height: 45 } },
      { id: 'plinko', label: 'Radioactive Plinko', artwork: { x: 74, y: 508, width: 512, height: 37 } },
    ],
  },
  {
    id: 'ecosystem',
    label: 'Ecosystem Options',
    artwork: { x: 56, y: 552, width: 550, height: 66 },
    items: [
      { id: 'roadmap', label: 'Fallout Forecast', artwork: { x: 74, y: 615, width: 512, height: 44 } },
      { id: 'withdraw', label: 'Waste Withdrawal', artwork: { x: 74, y: 657, width: 512, height: 44 } },
      { id: 'settings', label: 'Lab Controls', artwork: { x: 74, y: 699, width: 512, height: 41 } },
    ],
  },
];

const MASTER_WIDTH = 628;
const MASTER_HEIGHT = 924;

function artworkSliceStyle({ x, y, width, height }: MenuCategory['artwork']): CSSProperties {
  return {
    aspectRatio: `${width} / ${height}`,
    backgroundImage: 'url(/nav-dropdown.png)',
    backgroundRepeat: 'no-repeat',
    backgroundSize: `${(MASTER_WIDTH / width) * 100}% ${(MASTER_HEIGHT / height) * 100}%`,
    backgroundPosition: `${width === MASTER_WIDTH ? 0 : (x / (MASTER_WIDTH - width)) * 100}% ${height === MASTER_HEIGHT ? 0 : (y / (MASTER_HEIGHT - height)) * 100}%`,
  };
}

const TOP_ART = { x: 0, y: 0, width: 628, height: 77 };
const LEFT_RAIL = { x: 0, y: 77, width: 56, height: 667 };
const RIGHT_RAIL = { x: 606, y: 77, width: 22, height: 667 };
const BOTTOM_ART = { x: 0, y: 740, width: 628, height: 184 };

// The side rails must stretch to the live menu height. Keeping their original
// 56x667 / 22x667 aspect ratios creates a 667px minimum-height black gap
// whenever the categories are collapsed.
function railStyle(slice: { x: number; width: number }): CSSProperties {
  return {
    backgroundImage: 'url(/nav-dropdown.png)',
    backgroundRepeat: 'no-repeat',
    // Stretch only the rail crop to the content-driven row height.
    backgroundSize: `${(MASTER_WIDTH / slice.width) * 100}% 100%`,
    backgroundPosition: `${(slice.x / (MASTER_WIDTH - slice.width)) * 100}% 0%`,
  };
}

export function NavDropdown({
  active,
  onChange,
  artworkTrigger = false,
}: {
  active: Screen;
  onChange: (s: Screen, target?: string) => void;
  artworkTrigger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(CATEGORIES.map(category => [category.id, true])),
  );
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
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
        type="button"
        onClick={() => setOpen(value => !value)}
        className={artworkTrigger ? 'h-full w-full rounded-none bg-transparent' : 'flex items-center gap-2 active:scale-[0.97] transition-transform'}
        aria-label="Toggle navigation menu"
        aria-expanded={open}
        aria-haspopup="true"
      >
        {artworkTrigger ? <span className="sr-only">Toggle navigation menu</span> : (
          <div className="relative">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-b from-toxic-400 to-toxic-700 flex items-center justify-center animate-glow-pulse">
              <img src="/logo-192.png" alt="Menu" style={{ height: 28, width: 28, objectFit: 'contain', display: 'block' }} />
            </div>
            <div className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-radioactive-400 animate-pulse" />
          </div>
        )}
      </button>

      {open && (
        <div
          className={`absolute ${artworkTrigger ? 'top-full left-0' : 'top-[50px] left-0'} z-[999]`}
          style={{ width: 'min(88vw, 628px)', maxWidth: 'calc(100vw - 16px)' }}
          role="menu"
          aria-label="Puke Town navigation"
        >
          <div className="flex w-full flex-col" style={{ filter: 'drop-shadow(0 0 7px #67ff00a0)' }}>
            <div className="w-full shrink-0" style={artworkSliceStyle(TOP_ART)} aria-hidden="true" />
            <div className="flex w-full items-stretch bg-[#020503]">
              <div className="shrink-0 self-stretch" style={{ width: `${(56 / MASTER_WIDTH) * 100}%`, ...railStyle(LEFT_RAIL) }} aria-hidden="true" />
              <nav className="min-w-0 flex-1 overflow-hidden bg-[#020503]" aria-label="Navigation categories">
                {CATEGORIES.map(category => {
                  const isExpanded = expanded[category.id];
                  const categoryActive = category.items.some(item => item.id === active);
                  return (
                    <section key={category.id} className="w-full">
                      <button
                        type="button"
                        className="block w-full border-0 bg-transparent p-0 leading-none"
                        style={artworkSliceStyle(category.artwork)}
                        aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${category.label}`}
                        aria-expanded={isExpanded}
                        aria-controls={`nav-submenu-${category.id}`}
                        onClick={() => setExpanded(current => ({ ...current, [category.id]: !current[category.id] }))}
                      >
                        <span className="sr-only">{category.label}</span>
                        {categoryActive && <span className="sr-only">Contains current page</span>}
                      </button>
                      <div
                        id={`nav-submenu-${category.id}`}
                        className="flex flex-col items-center overflow-hidden transition-[max-height,opacity] duration-300 ease-in-out motion-reduce:transition-none"
                        style={{ maxHeight: isExpanded ? 220 : 0, opacity: isExpanded ? 1 : 0 }}
                        aria-hidden={!isExpanded}
                      >
                        {category.items.map(item => (
                          <button
                            key={item.id}
                            type="button"
                            role="menuitem"
                            aria-current={active === item.id ? 'page' : undefined}
                            tabIndex={isExpanded ? 0 : -1}
                            onClick={() => handleSelect(item.id)}
                            className="block w-[93.09%] shrink-0 border-0 bg-transparent p-0 leading-none"
                            style={artworkSliceStyle(item.artwork)}
                            aria-label={item.label}
                          >
                            <span className="sr-only">{item.label}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </nav>
              <div className="shrink-0 self-stretch" style={{ width: `${(22 / MASTER_WIDTH) * 100}%`, ...railStyle(RIGHT_RAIL) }} aria-hidden="true" />
            </div>
            <div className="w-full shrink-0" style={artworkSliceStyle(BOTTOM_ART)} aria-hidden="true" />
          </div>
        </div>
      )}
    </div>
  );
}
