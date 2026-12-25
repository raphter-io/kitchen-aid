const PATHS = {
  kitchen: "M4 11l8-7 8 7v9H4zM10 20v-6h4v6",
  items: "M5 6h14M5 12h14M5 18h9",
  count: "M6 4h12v17H6zM9 12l2 2 4-4",
  zones: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  account: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-5 4-6 8-6s7 1 8 6",
  back: "M15 5l-7 7 7 7",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l5 5",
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
