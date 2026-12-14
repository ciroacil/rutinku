// RutinKu App Configuration & Constants
export const APP_CONFIG = {
  appName: 'RutinKu',
  storageKey: 'rutinku_state_v1',
  supabaseConfigKey: 'rutinku_supabase_cfg_v1',
  // Opsional: isi jika ingin menyematkan proyek Supabase default saat deploy
  defaultSupabaseUrl: '',
  defaultSupabaseAnonKey: '',
  undoDurationMs: 5000,
};

export const THEMES = [
  { id: 'zamrud', name: 'Zamrud', subtitle: 'Hijau segar', swatch: '#0F9D76', darkSwatch: '#22C58B' },
  { id: 'samudra', name: 'Samudra', subtitle: 'Biru tenang', swatch: '#1D6FE2', darkSwatch: '#4B96FF' },
  { id: 'senja', name: 'Senja', subtitle: 'Terakota hangat', swatch: '#D95B2B', darkSwatch: '#F07B4F' },
  { id: 'beri', name: 'Beri', subtitle: 'Mawar tegas', swatch: '#C82D5C', darkSwatch: '#EE5A87' },
];

export const HABIT_COLORS = [
  { id: 'emerald', hex: '#10B981', soft: 'rgba(16, 185, 129, 0.14)' },
  { id: 'sky',     hex: '#0EA5E9', soft: 'rgba(14, 165, 233, 0.14)' },
  { id: 'amber',   hex: '#F59E0B', soft: 'rgba(245, 158, 11, 0.15)' },
  { id: 'coral',   hex: '#F97316', soft: 'rgba(249, 115, 22, 0.15)' },
  { id: 'rose',    hex: '#F43F5E', soft: 'rgba(244, 63, 94, 0.14)' },
  { id: 'teal',    hex: '#14B8A6', soft: 'rgba(20, 184, 166, 0.14)' },
  { id: 'cobalt',  hex: '#3B82F6', soft: 'rgba(59, 130, 246, 0.14)' },
  { id: 'slate',   hex: '#64748B', soft: 'rgba(100, 116, 139, 0.16)' },
];

export const CATEGORIES = [
  'Kesehatan',
  'Produktivitas',
  'Belajar',
  'Ketenangan',
  'Ibadah',
  'Keuangan',
  'Lainnya',
];

export function getHabitColorStyle(hex) {
  const found = HABIT_COLORS.find((c) => c.hex.toLowerCase() === String(hex || '').toLowerCase());
  if (found) {
    return `--habit-color:${found.hex};--habit-bg:${found.soft};`;
  }
  const safeHex = hex || HABIT_COLORS[0].hex;
  return `--habit-color:${safeHex};--habit-bg:rgba(16, 185, 129, 0.14);`;
}
