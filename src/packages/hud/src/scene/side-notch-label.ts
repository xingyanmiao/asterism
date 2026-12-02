// Text-width estimate for side-notch labels; zero DOM imports.
/** Pure text-width fallback for Node tests when no Canvas context exists. */
export function estimateLabelWidth(text: string, font: number): number {
  let sum = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x2e80) sum += font;
    else if (/[.,:;\-\s]/.test(char)) sum += font * 0.35;
    else sum += font * 0.65;
  }

  return Math.ceil(sum);
}
