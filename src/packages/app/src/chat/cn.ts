/** Tiny className joiner — no clsx / tailwind-merge dependency. */
export function cn(
  ...parts: Array<string | false | null | undefined | 0>
): string {
  return parts.filter(Boolean).join(" ");
}
