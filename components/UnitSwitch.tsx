import React from 'react';

interface UnitSwitchProps {
  small: boolean;
  onToggle: () => void;
}

/** Toggle: OFF = normal amounts, ON = amounts divided by 100 (1000 -> 10). */
const UnitSwitch: React.FC<UnitSwitchProps> = ({ small, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={small}
    onClick={onToggle}
    title={small ? 'Unit ÷100 is ON (1000 shows as 10)' : 'Unit ÷100 is OFF (normal amounts)'}
    className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm select-none active:scale-95 transition-all"
  >
    <span className="text-[10px] font-black uppercase text-slate-500">÷100</span>
    <span className={`relative inline-block w-10 h-6 rounded-full transition-colors ${small ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'}`}>
      <span className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${small ? 'translate-x-4' : ''}`}></span>
    </span>
  </button>
);

export default UnitSwitch;
