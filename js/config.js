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
  { id: 'beri', name: 'Burgundy', subtitle: 'Anggun & berkelas', swatch: '#8B1E3F', darkSwatch: '#E06488' },
  { id: 'zamrud', name: 'Zamrud', subtitle: 'Hijau zamrud', swatch: '#0E7C5F', darkSwatch: '#2CC896' },
  { id: 'samudra', name: 'Safir', subtitle: 'Biru eksekutif', swatch: '#1D4F91', darkSwatch: '#5E9BFF' },
  { id: 'senja', name: 'Perunggu', subtitle: 'Terakota hangat', swatch: '#B84E24', darkSwatch: '#EE8558' },
];

export const HABIT_COLORS = [
  { id: 'emerald', hex: '#0F9D76', soft: 'rgba(15, 157, 118, 0.12)' },
  { id: 'sky',     hex: '#0284C7', soft: 'rgba(2, 132, 199, 0.12)' },
  { id: 'amber',   hex: '#D97706', soft: 'rgba(217, 119, 6, 0.13)' },
  { id: 'coral',   hex: '#EA580C', soft: 'rgba(234, 88, 12, 0.13)' },
  { id: 'rose',    hex: '#BE185D', soft: 'rgba(190, 24, 93, 0.12)' },
  { id: 'teal',    hex: '#0D9488', soft: 'rgba(13, 148, 136, 0.12)' },
  { id: 'cobalt',  hex: '#2563EB', soft: 'rgba(37, 99, 235, 0.12)' },
  { id: 'slate',   hex: '#475569', soft: 'rgba(71, 85, 105, 0.14)' },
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
