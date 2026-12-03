import { useCallback, useState } from 'react';

const STORAGE_KEY = 'amountUnitSmall';

/** Amounts shown in "small unit" mode are divided by 100 (1000 -> 10, 50000 -> 500). */
export const SMALL_UNIT_DIVISOR = 100;

/** Divide by 100 (when small) and drop useless decimals: 1150 -> 11.5, 1000 -> 10. */
export const toUnit = (value: number, small: boolean): number =>
  small ? Number((value / SMALL_UNIT_DIVISOR).toFixed(2)) : value;

/** Plain digits, no comma / no space: used inside number boxes like 000=1000. */
export const formatPlain = (value: number, small: boolean): string =>
  String(toUnit(value, small));

/** With thousands separators: used for totals. */
export const formatTotal = (value: number, small: boolean): string =>
  toUnit(value, small).toLocaleString();

/** On/off state remembered in the browser, so it stays after reload and across pages. */
export const useSmallUnit = (): [boolean, () => void] => {
  const [small, setSmall] = useState<boolean>(() => localStorage.getItem(STORAGE_KEY) === '1');
  const toggle = useCallback(() => {
    setSmall(prev => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      return next;
    });
  }, []);
  return [small, toggle];
};
