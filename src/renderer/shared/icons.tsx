import type { ReactNode } from 'react';

const Icon = ({ children, size = 20 }: { children: ReactNode; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

/** A resting eyelid that is also a wave. */
export const LucidMark = () => (
  <svg width="26" height="16" viewBox="0 0 26 16" fill="none" strokeLinecap="round" aria-hidden="true">
    <path d="M2 5.5c4 6.6 18 6.6 22 0" stroke="#BEE7E8" strokeWidth="1.7" />
    <path d="M4.6 10.6c4.4 4.4 12.4 4.4 16.8 0" stroke="#B4B9FF" strokeWidth="1.4" opacity="0.65" />
  </svg>
);
export const PlayIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
    <path d="M3 2.1c0-.8.9-1.3 1.6-.9l7.3 4.5c.7.4.7 1.3 0 1.7l-7.3 4.5c-.7.4-1.6 0-1.6-.9z" transform="translate(0 .45)" />
  </svg>
);
export const PauseIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
    <rect x="2.6" y="1.6" width="3" height="10.8" rx="1.2" />
    <rect x="8.4" y="1.6" width="3" height="10.8" rx="1.2" />
  </svg>
);
export const HistoryIcon = () => (
  <Icon>
    <path d="M4 12a8 8 0 1 0 2.6-5.9" />
    <path d="M4 4.5V8h3.5" />
    <path d="M12 8v4.3l2.8 1.7" />
  </Icon>
);
export const SettingsIcon = () => (
  <Icon>
    <path d="M4 7.5h9M17.5 7.5H20M4 16.5h2.5M11 16.5h9" />
    <circle cx="15.2" cy="7.5" r="2.2" />
    <circle cx="8.8" cy="16.5" r="2.2" />
  </Icon>
);
export const CameraIcon = ({ off = false }: { off?: boolean }) => (
  <Icon size={18}>
    <rect x="3" y="6.5" width="12.5" height="11" rx="2.6" />
    <path d="m15.5 10.6 4-2.4c.6-.4 1.3 0 1.3.7v6.2c0 .7-.7 1.1-1.3.7l-4-2.4" />
    {off && <path d="m4 4 16 16" />}
  </Icon>
);
export const CloseIcon = () => (
  <Icon>
    <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />
  </Icon>
);
export const BackIcon = () => (
  <Icon>
    <path d="M14.5 6 8.5 12l6 6" />
  </Icon>
);
export const MoreIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
    <circle cx="4" cy="9" r="1.3" />
    <circle cx="9" cy="9" r="1.3" />
    <circle cx="14" cy="9" r="1.3" />
  </svg>
);
export const TrashIcon = () => (
  <Icon size={18}>
    <path d="M5 7.5h14M10 4.5h4M7 7.5l.8 11c.1.8.7 1.5 1.5 1.5h5.4c.8 0 1.4-.7 1.5-1.5l.8-11" />
  </Icon>
);
export const PenIcon = () => (
  <Icon size={18}>
    <path d="M5 19l1-4L16.2 4.8a1.7 1.7 0 0 1 2.4 0l.6.6a1.7 1.7 0 0 1 0 2.4L9 18z" />
  </Icon>
);
