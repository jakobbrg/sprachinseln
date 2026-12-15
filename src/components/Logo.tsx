export default function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className="logo">
      <rect width="512" height="512" rx="112" fill="var(--sea-deep)" />
      <path d="M0 330 C90 300 170 360 256 330 S420 300 512 330 V512 H0Z" fill="var(--sea-deeper)" />
      <ellipse cx="256" cy="318" rx="150" ry="34" fill="var(--sand)" />
      <path d="M250 312 C246 250 252 200 268 160" stroke="#6b4a2b" strokeWidth="16" fill="none" strokeLinecap="round" />
      <path
        d="M268 160 C230 140 190 150 165 180 C205 168 238 170 268 160Z M268 160 C300 130 345 132 372 158 C335 152 300 155 268 160Z M268 160 C262 120 280 95 310 84 C292 110 282 132 268 160Z M268 160 C240 125 210 118 180 128 C215 130 245 142 268 160Z"
        fill="var(--palm)"
      />
    </svg>
  );
}
