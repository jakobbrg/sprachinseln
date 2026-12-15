/** Logo: Insel als feine Linie auf schwarzem bzw. weißem Grund (folgt dem Farbschema) */
export default function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo">
      <rect width="64" height="64" rx="14" fill="var(--invert)" />
      <g fill="none" stroke="var(--on-invert)" strokeWidth="1.8" strokeLinecap="round">
        <line x1="10" y1="42" x2="54" y2="42" />
        <path d="M18 42 C24 36 38 35 46 42" />
        <path d="M30 39 C30 33 32 27 35 23" />
        <path d="M35 23 C31 20 26 21 23 25 M35 23 C33 18 36 14 40 13 M35 23 C39 20 44 21 46 25" />
      </g>
    </svg>
  );
}
