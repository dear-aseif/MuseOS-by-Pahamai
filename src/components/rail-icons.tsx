// Ikon rail navigasi utama. Set final Owner 19 Des 2026: outline tenang,
// hover lingkaran latar + tooltip (di workspace-shell), detail dalam ikon
// hidup satu gerakan kecil. Bentuk mengacu keluarga Phosphor Icons
// (@phosphor-icons/react 2.1.10, MIT, lihat THIRD-PARTY-LICENSES.md);
// komponen SVG kustom karena animasi detail dalam butuh bagian terpisah.
// Animasi CSS-nya di globals.css (.rail-icon-*), reduced-motion dihormati.

type RailIconProps = {
  active?: boolean;
};

const baseProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  className: "rail-icon h-5 w-5 shrink-0 lg:h-6 lg:w-6",
  "aria-hidden": true,
} as const;

export function RailHomeIcon({ active = false }: RailIconProps) {
  return (
    <svg {...baseProps} data-rail-icon="home" data-active={active}>
      <path d="M4 11 12 4l8 7" />
      <path d="M6 9.5V20a1 1 0 0 0 1 1h3V14h4v7h3a1 1 0 0 0 1-1V9.5" />
      <path className="rail-icon-door" d="M10 21v-7h4v7" />
    </svg>
  );
}

export function RailChatIcon({ active = false }: RailIconProps) {
  return (
    <svg {...baseProps} data-rail-icon="chat" data-active={active}>
      <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z" />
      <g className="rail-icon-dots">
        <circle cx="8" cy="11.5" r="1.3" />
        <circle cx="12" cy="11.5" r="1.3" />
        <circle cx="16" cy="11.5" r="1.3" />
      </g>
    </svg>
  );
}

export function RailAgentIcon({ active = false }: RailIconProps) {
  return (
    <svg {...baseProps} data-rail-icon="agents" data-active={active}>
      <path className="rail-icon-antenna" d="M12 7V4" />
      <circle cx="12" cy="3" r="1" />
      <rect x="5" y="7" width="14" height="11" rx="3" />
      <circle className="rail-icon-eye" cx="9.5" cy="12" r="1.3" />
      <circle className="rail-icon-eye" cx="14.5" cy="12" r="1.3" />
      <path d="M9.5 15.5h5" />
    </svg>
  );
}

export function RailSearchIcon({ active = false }: RailIconProps) {
  return (
    <svg {...baseProps} data-rail-icon="search" data-active={active}>
      <circle className="rail-icon-lens" cx="11" cy="11" r="7" />
      <path d="m16.5 16.5 4.5 4.5" />
    </svg>
  );
}

export function RailActivityIcon({ active = false }: RailIconProps) {
  return (
    <svg {...baseProps} data-rail-icon="activity" data-active={active}>
      <rect x="4" y="4" width="16" height="16" rx="4.5" />
      <path className="rail-icon-tick" d="m8.5 12.5 2.5 2.5 5-6" />
    </svg>
  );
}
