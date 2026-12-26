const PATHS = {
  kitchen: "M4 11l8-7 8 7v9H4zM10 20v-6h4v6",
  items: "M5 6h14M5 12h14M5 18h9",
  count: "M6 4h12v17H6zM9 12l2 2 4-4",
  recipes: "M7 3v7a2 2 0 004 0V3M9 12v9M17 3c-2 1-3 4-3 7 0 2 1 3 3 3zM17 13v8",
  zones: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  purchases:
    "M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM17 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a1 1 0 01-1 1A15 15 0 014 5a1 1 0 011-1z",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  account: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-5 4-6 8-6s7 1 8 6",
  back: "M15 5l-7 7 7 7",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l5 5",
  frozen: "M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9",
  chilled: "M10 14V5a2 2 0 014 0v9a4 4 0 11-4 0z",
  dry: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
  cleaning: "M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z",
} as const;

export type IconName = keyof typeof PATHS;

/** Goes with a label, visible or not: it is never read aloud. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
