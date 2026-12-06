export type WallpaperStyle =
  | 'aurora'
  | 'ridges'
  | 'waves'
  | 'orbital'
  | 'dunes'
  | 'sakura'
  | 'minimal';

export interface CuratedTheme {
  id: string;
  name: string;
  badge: string;
  tagline: string;
  bgHex: string;
  bgElevatedHex: string;
  borderHex: string;
  fgHex: string;
  accentHex: string;
  secondaryHex: string;
  accentFgHex: string;
  wallpaperStyle: WallpaperStyle;
}

export const CURATED_THEMES: ReadonlyArray<CuratedTheme> = [
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    badge: 'MIDNIGHT',
    tagline: 'Deep midnight navy · cobalt silk aurora & crisp cyan',
    bgHex: '#12131B',
    bgElevatedHex: '#1A1B26',
    borderHex: '#292E42',
    fgHex: '#C0CAF5',
    accentHex: '#7AA2F7',
    secondaryHex: '#7DCFFF',
    accentFgHex: '#10121A',
    wallpaperStyle: 'aurora',
  },
  {
    id: 'gruvbox-matte',
    name: 'Gruvbox Matte',
    badge: 'RETRO',
    tagline: 'Warm roasted charcoal · ochre sunset ridges & sage',
    bgHex: '#181A1B',
    bgElevatedHex: '#242525',
    borderHex: '#3C3836',
    fgHex: '#EBDBB2',
    accentHex: '#FABD2F',
    secondaryHex: '#98971A',
    accentFgHex: '#161717',
    wallpaperStyle: 'ridges',
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    badge: 'PASTEL',
    tagline: 'Warm espresso dark · mauve accent & soft orbital bloom',
    bgHex: '#14141F',
    bgElevatedHex: '#1E1E2E',
    borderHex: '#313244',
    fgHex: '#CDD6F4',
    accentHex: '#CBA6F7',
    secondaryHex: '#89B4FA',
    accentFgHex: '#11111B',
    wallpaperStyle: 'orbital',
  },
  {
    id: 'everforest-deep',
    name: 'Everforest Deep',
    badge: 'FOREST',
    tagline: 'Misty pine slate · soft moss green & warm parchment',
    bgHex: '#191E21',
    bgElevatedHex: '#232A2E',
    borderHex: '#384B55',
    fgHex: '#D3C6AA',
    accentHex: '#A7C080',
    secondaryHex: '#83C092',
    accentFgHex: '#161B1D',
    wallpaperStyle: 'ridges',
  },
  {
    id: 'kanagawa-wave',
    name: 'Kanagawa Wave',
    badge: 'UKIYO-E',
    tagline: 'Sumi ink night · crystal ocean waves & carp gold rim',
    bgHex: '#14141B',
    bgElevatedHex: '#1F1F28',
    borderHex: '#363646',
    fgHex: '#DCD7BA',
    accentHex: '#7E9CD8',
    secondaryHex: '#E6C384',
    accentFgHex: '#14141B',
    wallpaperStyle: 'waves',
  },
  {
    id: 'rose-pine',
    name: 'Rosé Pine Moon',
    badge: 'BLOOM',
    tagline: 'Velvet plum dusk · rose-gold crescent & iris mist',
    bgHex: '#161420',
    bgElevatedHex: '#232136',
    borderHex: '#393552',
    fgHex: '#E0DEF4',
    accentHex: '#EA9A97',
    secondaryHex: '#C4A7E7',
    accentFgHex: '#161420',
    wallpaperStyle: 'aurora',
  },
  {
    id: 'nord-polar',
    name: 'Nord Polar',
    badge: 'ARCTIC',
    tagline: 'Calm polar slate · frost aurora & Nordic fjord peaks',
    bgHex: '#1E222B',
    bgElevatedHex: '#2E3440',
    borderHex: '#3B4252',
    fgHex: '#ECEFF4',
    accentHex: '#88C0D0',
    secondaryHex: '#81A1C1',
    accentFgHex: '#1B2028',
    wallpaperStyle: 'ridges',
  },
  {
    id: 'dracula-nocturne',
    name: 'Dracula Nocturne',
    badge: 'NEON',
    tagline: 'Obsidian violet · orchid plasma ribbons & crisp white',
    bgHex: '#191A24',
    bgElevatedHex: '#242634',
    borderHex: '#44475A',
    fgHex: '#F8F8F2',
    accentHex: '#BD93F9',
    secondaryHex: '#FF79C6',
    accentFgHex: '#171822',
    wallpaperStyle: 'aurora',
  },
  {
    id: 'solarized-dune',
    name: 'Solarized Dune',
    badge: 'DESERT',
    tagline: 'Deep oasis teal · starlit desert dunes & amber gold',
    bgHex: '#00222B',
    bgElevatedHex: '#073642',
    borderHex: '#184E5C',
    fgHex: '#EEE8D5',
    accentHex: '#2AA198',
    secondaryHex: '#B58900',
    accentFgHex: '#001E26',
    wallpaperStyle: 'dunes',
  },
  {
    id: 'sakura-ink',
    name: 'Sakura Ink',
    badge: 'ZEN',
    tagline: 'Dark sumi plum · cherry blossom mist & drifting petals',
    bgHex: '#141118',
    bgElevatedHex: '#211B27',
    borderHex: '#382D42',
    fgHex: '#F4EAF0',
    accentHex: '#F29CB8',
    secondaryHex: '#F5C2E7',
    accentFgHex: '#141118',
    wallpaperStyle: 'sakura',
  },
];

function hexToRgba(hex: string, alpha: number): string {
  const c = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(c)) return `rgba(122, 162, 247, ${alpha})`;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildWallpaperBackdrop(
  bgHex: string,
  accentHex: string,
  secondaryHex: string,
  style: WallpaperStyle
): string {
  const a1 = hexToRgba(accentHex, 0.52);
  const a2 = hexToRgba(accentHex, 0.24);
  const s1 = hexToRgba(secondaryHex || accentHex, 0.44);
  const s2 = hexToRgba(secondaryHex || accentHex, 0.2);

  switch (style) {
    case 'ridges':
      return [
        `radial-gradient(56% 52% at 52% 38%, ${a1} 0%, transparent 72%)`,
        `linear-gradient(171deg, transparent 52%, ${s2} 53%, rgba(0,0,0,0.44) 68%)`,
        `linear-gradient(187deg, transparent 66%, ${a2} 67%, rgba(0,0,0,0.68) 86%)`,
        bgHex,
      ].join(', ');
    case 'waves':
      return [
        `radial-gradient(24% 34% at 72% 28%, ${s1} 0%, transparent 72%)`,
        `radial-gradient(96% 42% at 28% 82%, ${a1} 0%, transparent 66%)`,
        `linear-gradient(175deg, transparent 58%, ${a2} 60%, rgba(0,0,0,0.62) 88%)`,
        bgHex,
      ].join(', ');
    case 'orbital':
      return [
        `radial-gradient(54% 58% at 28% 36%, ${a1} 0%, transparent 70%)`,
        `radial-gradient(54% 58% at 74% 66%, ${s1} 0%, transparent 70%)`,
        `repeating-radial-gradient(circle at 50% 50%, transparent 0 36px, ${hexToRgba(accentHex, 0.16)} 36px 37px)`,
        bgHex,
      ].join(', ');
    case 'dunes':
      return [
        `radial-gradient(58% 46% at 52% 30%, ${a2} 0%, transparent 72%)`,
        `linear-gradient(173deg, transparent 53%, ${s1} 54%, rgba(0,0,0,0.38) 68%)`,
        `linear-gradient(185deg, transparent 70%, ${a2} 71%, rgba(0,0,0,0.64) 92%)`,
        bgHex,
      ].join(', ');
    case 'sakura':
      return [
        `radial-gradient(30% 38% at 50% 40%, ${a1} 0%, ${s2} 42%, transparent 74%)`,
        `radial-gradient(8% 12% at 24% 30%, ${s1} 0%, transparent 80%)`,
        `radial-gradient(8% 12% at 78% 42%, ${a1} 0%, transparent 80%)`,
        `linear-gradient(180deg, transparent 68%, rgba(0,0,0,0.56) 100%)`,
        bgHex,
      ].join(', ');
    case 'minimal':
      return [
        `radial-gradient(66% 52% at 50% 24%, ${a2} 0%, transparent 74%)`,
        `linear-gradient(168deg, transparent 48%, ${a2} 54%, transparent 62%)`,
        bgHex,
      ].join(', ');
    default:
      return [
        `radial-gradient(76% 42% at 30% 34%, ${a1} 0%, transparent 72%)`,
        `radial-gradient(72% 44% at 72% 64%, ${s1} 0%, transparent 72%)`,
        `linear-gradient(180deg, transparent 72%, rgba(0,0,0,0.52) 100%)`,
        bgHex,
      ].join(', ');
  }
}
