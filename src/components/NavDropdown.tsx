import { useEffect, useRef, useState } from 'react';
import {
  Home, Gamepad2, Target, Trophy, Wallet, Settings, User, Check, Zap,
  ChevronDown, ChevronRight, Users, Box, Radiation,
} from 'lucide-react';
import type { Screen } from '../types';

// Keep the real PWA destinations and their existing category groupings.
const SUBMENU_ALLIES_LABEL = 'TOXIC ALLIES';
const SUBMENU_ALLIES_ITEMS: { id: Screen; label: string; icon: typeof Home }[] = [
  { id: 'profile', label: 'Radiation Profile', icon: User },
];

const SUBMENU_INFECTION_LABEL = 'INFECTION & RANKS';
const SUBMENU_INFECTION_ITEMS: { id: Screen; label: string; icon: typeof Home }[] = [
  { id: 'missions', label: 'Daily Contamination', icon: Target },
  { id: 'leaderboards', label: 'Infection Ranks', icon: Trophy },
];

const SUBMENU_GAMING_LABEL = 'INFECTIOUS GAMING';
const SUBMENU_GAMING_ITEMS: { id: Screen; label: string; icon: typeof Home }[] = [
  { id: 'slots', label: 'Reactor Reels', icon: Gamepad2 },
  { id: 'contagioncache', label: 'Contagion Cache', icon: Box },
  { id: 'plinko', label: 'Radioactive Plinko', icon: Gamepad2 },
];

const SUBMENU_ECOSYSTEM_LABEL = 'ECOSYSTEM OPTIONS';
const SUBMENU_ECOSYSTEM_ITEMS: { id: Screen; label: string; icon: typeof Home }[] = [
  { id: 'roadmap', label: 'Fallout Forecast', icon: Zap },
  { id: 'withdraw', label: 'Waste Withdrawal', icon: Wallet },
  { id: 'settings', label: 'Lab Controls', icon: Settings },
];

const panelStyle = {
  width: 'min(88vw, 560px)',
  maxHeight: 'min(76vh, 760px)',
  overflowY: 'auto' as const,
  background: 'linear-gradient(145deg, #090b0a 0%, #111711 48%, #050706 100%)',
  border: '3px solid #a020e0',
  borderRadius: '18px',
  boxShadow: '0 0 0 2px #39ff14, 0 0 18px rgba(57,255,20,.55), 0 0 28px rgba(190,40,255,.35)',
};

const categoryStyle = {
  background: 'linear-gradient(180deg, #343638 0%, #111313 48%, #050606 100%)',
  border: '2px solid #b8ff18',
  borderRadius: '999px',
  boxShadow: 'inset 0 1px 3px rgba(255,255,255,.35), 0 0 7px rgba(57,255,20,.55), 0 0 3px #e040ff',
};

export function NavDropdown({ active, onChange, artworkTrigger = false }: { active: Screen; onChange: (s: Screen, target?: string) => void; artworkTrigger?: boolean }) {
  const [open, setOpen] = useState(false);
  const [subAlliesOpen, setSubAlliesOpen] = useState(false);
  const [subInfectionOpen, setSubInfectionOpen] = useState(false);
  const [subGamingOpen, setSubGamingOpen] = useState(false);
  const [subEcosystemOpen, setSubEcosystemOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setSubAlliesOpen(false);
      setSubInfectionOpen(false);
      setSubGamingOpen(false);
      setSubEcosystemOpen(false);
      return;
    }
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setSubAlliesOpen(false);
        setSubInfectionOpen(false);
        setSubGamingOpen(false);
        setSubEcosystemOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setSubAlliesOpen(false);
        setSubInfectionOpen(false);
        setSubGamingOpen(false);
        setSubEcosystemOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handleSelect = (s: Screen) => {
    onChange(s);
    setOpen(false);
    setSubAlliesOpen(false);
    setSubInfectionOpen(false);
    setSubGamingOpen(false);
    setSubEcosystemOpen(false);
  };

  const isAlliesActive = SUBMENU_ALLIES_ITEMS.some(item => item.id === active);
  const isInfectionActive = SUBMENU_INFECTION_ITEMS.some(item => item.id === active);
  const isGamingActive = SUBMENU_GAMING_ITEMS.some(item => item.id === active);
  const isEcosystemActive = SUBMENU_ECOSYSTEM_ITEMS.some(item => item.id === active);

  const renderSubmenu = (items: typeof SUBMENU_ALLIES_ITEMS) => (
    <div className="mx-3 mb-2 overflow-hidden rounded-b-xl border border-green-500/70 bg-black/90 shadow-[0_0_10px_rgba(57,255,20,.35)]">
      {items.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          onClick={() => handleSelect(id)}
          className={`w-full flex items-center gap-3 px-4 py-3 text-sm sm:text-base font-semibold transition-all border-b last:border-b-0 border-green-900/70 ${
            active === id
              ? 'bg-green-500/20 text-lime-300 border-l-4 border-l-lime-400'
              : 'text-purple-100 hover:bg-green-500/10 hover:text-lime-200'
          }`}
        >
          <Icon size={19} className="shrink-0 text-lime-300" />
          <span className="flex-1 text-left">{label}</span>
          {active === id && <Check size={16} className="text-lime-300" />}
        </button>
      ))}
    </div>
  );

  const renderCategory = (
    label: string,
    expanded: boolean,
    setExpanded: (value: (previous: boolean) => boolean) => void,
    activeInGroup: boolean,
    items: typeof SUBMENU_ALLIES_ITEMS,
    Icon: typeof Home,
  ) => (
    <div className="mb-3">
      <button
        onClick={() => setExpanded(value => !value)}
        aria-expanded={expanded}
        className={`w-full flex items-center gap-3 px-4 py-3 text-left font-black tracking-wide text-sm sm:text-base text-lime-300 transition-all ${
          activeInGroup || expanded ? 'brightness-125' : 'hover:brightness-125'
        }`}
        style={categoryStyle}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-lime-300 bg-black text-lime-300 shadow-[0_0_8px_rgba(57,255,20,.7)]">
          <Icon size={19} />
        </span>
        <span className="flex-1">{label}</span>
        {expanded ? <ChevronDown size={23} className="text-lime-300" /> : <ChevronRight size={23} className="text-lime-300" />}
      </button>
      {expanded && renderSubmenu(items)}
    </div>
  );

  return (
    <div ref={ref} className={artworkTrigger ? "relative h-full w-full" : "relative"}>
      <button
        onClick={() => setOpen((v) => !v)}
        className={artworkTrigger ? 'h-full w-full rounded-none bg-transparent' : 'flex items-center gap-2 active:scale-[0.97] transition-transform'}
        aria-label="Toggle navigation menu"
        aria-expanded={open}
      >
        {artworkTrigger ? <span className="sr-only">Toggle navigation menu</span> : <>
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
        </>}
      </button>

      {open && (
        <div
          className={`absolute ${artworkTrigger ? "top-full left-0" : "top-[50px] left-0"} z-[999] p-3 sm:p-4`}
          style={panelStyle}
        >
          <div
            className="mb-3 h-3 rounded-md"
            style={{
              background: 'repeating-linear-gradient(135deg, #f5e51b 0 13px, #111 13px 26px)',
              border: '1px solid #d7ff20',
              boxShadow: '0 0 9px rgba(57,255,20,.45)',
            }}
          />

          {/* This remains a direct Home link; mockup labels do not replace live routes. */}
          <button
            onClick={() => handleSelect('home')}
            className={`mb-3 w-full flex items-center gap-3 px-4 py-3 text-left font-black tracking-wide text-sm sm:text-base text-lime-300 transition-all ${
              active === 'home' ? 'brightness-125' : 'hover:brightness-125'
            }`}
            style={categoryStyle}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-lime-300 bg-black text-lime-300 shadow-[0_0_8px_rgba(57,255,20,.7)]">
              <Radiation size={19} />
            </span>
            <span className="flex-1">CONTAMINATION ZONE</span>
            {active === 'home' && <Check size={17} className="text-lime-300" />}
          </button>

          {renderCategory(SUBMENU_ALLIES_LABEL, subAlliesOpen, setSubAlliesOpen, isAlliesActive, SUBMENU_ALLIES_ITEMS, Users)}
          {renderCategory(SUBMENU_INFECTION_LABEL, subInfectionOpen, setSubInfectionOpen, isInfectionActive, SUBMENU_INFECTION_ITEMS, Trophy)}
          {renderCategory(SUBMENU_GAMING_LABEL, subGamingOpen, setSubGamingOpen, isGamingActive, SUBMENU_GAMING_ITEMS, Gamepad2)}
          {renderCategory(SUBMENU_ECOSYSTEM_LABEL, subEcosystemOpen, setSubEcosystemOpen, isEcosystemActive, SUBMENU_ECOSYSTEM_ITEMS, Settings)}

          <div className="mt-2 flex justify-center border-t border-purple-500/60 pt-3">
            <img
              src="/symbols/symbol-gas-mask.png"
              alt="Official Puke Town Reactor Reels gas mask"
              className="h-24 w-24 sm:h-28 sm:w-28 object-contain drop-shadow-[0_0_13px_rgba(57,255,20,0.65)]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
