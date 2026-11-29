type P = { size?: number };
const svg = (size: number, children: React.ReactNode, fill = true) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={fill ? "currentColor" : "none"}
    stroke={fill ? "none" : "currentColor"}
    strokeWidth={fill ? 0 : 2.1}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    {children}
  </svg>
);

export const Play = ({ size = 24 }: P) => svg(size, <path d="M7 4.6v14.8a1 1 0 0 0 1.52.85l12-7.4a1 1 0 0 0 0-1.7l-12-7.4A1 1 0 0 0 7 4.6Z" />);
export const Pause = ({ size = 24 }: P) =>
  svg(
    size,
    <>
      <rect x="5.5" y="4" width="4.5" height="16" rx="1.4" />
      <rect x="14" y="4" width="4.5" height="16" rx="1.4" />
    </>,
  );
export const Next = ({ size = 24 }: P) =>
  svg(size, <path d="M3.5 6.3v11.4a1 1 0 0 0 1.55.83L12.5 13.5v4.2a1 1 0 0 0 1.55.83l7.9-5.7a1 1 0 0 0 0-1.66l-7.9-5.7a1 1 0 0 0-1.55.83v4.2L5.05 5.47A1 1 0 0 0 3.5 6.3Z" />);
export const Prev = ({ size = 24 }: P) =>
  svg(size, <path d="M20.5 6.3v11.4a1 1 0 0 1-1.55.83L11.5 13.5v4.2a1 1 0 0 1-1.55.83l-7.9-5.7a1 1 0 0 1 0-1.66l7.9-5.7a1 1 0 0 1 1.55.83v4.2l7.45-5.03a1 1 0 0 1 1.55.83Z" />);
export const Shuffle = ({ size = 22 }: P) => svg(size, <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />, false);
export const Repeat = ({ size = 22 }: P) =>
  svg(
    size,
    <>
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4" />
      <path d="M21 13v1a4 4 0 0 1-4 4H3" />
    </>,
    false,
  );
export const Heart = ({ size = 22, filled = false }: P & { filled?: boolean }) =>
  filled
    ? svg(size, <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.8 4.5 6.6 4.5c2.2 0 3.6 1.2 5.4 3.1 1.8-1.9 3.2-3.1 5.4-3.1 3.8 0 5.7 3.9 4.2 7.3C19.5 16.4 12 21 12 21Z" />)
    : svg(size, <path d="M12 20.3s-7-4.3-9-8.6C1.6 8.6 3.4 5 6.9 5c2 0 3.3 1.1 5.1 3 1.8-1.9 3.1-3 5.1-3 3.5 0 5.3 3.6 3.9 6.7-2 4.3-9 8.6-9 8.6Z" />, false);
export const Home = ({ size = 24 }: P) => svg(size, <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z" />, false);
export const Search = ({ size = 24 }: P) =>
  svg(
    size,
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>,
    false,
  );
export const Library = ({ size = 24 }: P) => svg(size, <path d="M5 4v16M10 4v16M15.5 4.5l4.5 15" />, false);
export const Down = ({ size = 26 }: P) => svg(size, <path d="m6 9 6 6 6-6" />, false);
export const Back = ({ size = 26 }: P) => svg(size, <path d="m15 5-7 7 7 7" />, false);
export const Chevron = ({ size = 18 }: P) => svg(size, <path d="m9 5 7 7-7 7" />, false);
export const Close = ({ size = 18 }: P) => svg(size, <path d="M6 6l12 12M18 6 6 18" />, false);
export const More = ({ size = 22 }: P) =>
  svg(
    size,
    <>
      <circle cx="5.5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="18.5" cy="12" r="1.8" />
    </>,
  );
export const Plus = ({ size = 22 }: P) => svg(size, <path d="M12 5v14M5 12h14" />, false);
export const ArrowUp = ({ size = 20 }: P) => svg(size, <path d="M12 19V5M6 11l6-6 6 6" />, false);
export const ArrowDown = ({ size = 20 }: P) => svg(size, <path d="M12 5v14M6 13l6 6 6-6" />, false);
export const Note = ({ size = 28 }: P) => svg(size, <path d="M9 18V6l11-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />, false);
export const Check = ({ size = 20 }: P) => svg(size, <path d="m5 12.5 4.5 4.5L19 7.5" />, false);
export const Edit = ({ size = 20 }: P) => svg(size, <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />, false);
export const Trash = ({ size = 20 }: P) => svg(size, <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />, false);
export const QueueNext = ({ size = 20 }: P) => svg(size, <path d="M4 6h11M4 12h11M4 18h7M17 15v6M14 18h6" />, false);
export const Disc = ({ size = 20 }: P) =>
  svg(
    size,
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2" />
    </>,
    false,
  );
export const Person = ({ size = 20 }: P) =>
  svg(
    size,
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.5-4 4.5-5.5 8-5.5s6.5 1.5 8 5.5" />
    </>,
    false,
  );
export const Share = ({ size = 20 }: P) => svg(size, <path d="M12 15V3M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />, false);
export const Ban = ({ size = 20 }: P) =>
  svg(
    size,
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m6 6 12 12" />
    </>,
    false,
  );
export const Clock = ({ size = 18 }: P) =>
  svg(
    size,
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>,
    false,
  );
