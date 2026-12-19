/**
 * Chart colour roles. Categorical slots follow a CVD-validated order (blue, orange); status
 * colours are reserved for budget state and always ship with a text label.
 */
import { useTheme } from '@/contexts/ThemeContext';

const LIGHT = {
  surface: '#ffffff',
  ink: '#1b1b1f',
  ink2: '#666666',
  grid: '#ececea',
  series1: '#257de0', // income / primary series
  series2: '#f47230', // expenses
  neutralBar: '#5f6b7a',
  pace: '#8d8d94',
  good: '#1d8a5a',
  warning: '#c8701b',
  critical: '#cf3f3f',
};
const DARK: typeof LIGHT = {
  surface: '#18181b',
  ink: '#ececee',
  ink2: '#9c9c9c',
  grid: '#2a2a2f',
  series1: '#338ced',
  series2: '#e76624',
  neutralBar: '#9aa6b5',
  pace: '#75757c',
  good: '#3fbf86',
  warning: '#e8964a',
  critical: '#ec6a6a',
};

export function useChartColors() {
  const { resolved } = useTheme();
  return resolved === 'dark' ? DARK : LIGHT;
}

export type ChartColors = typeof LIGHT;
