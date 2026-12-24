/** Unfolds one part of the workout card, brings it into view and moves focus to it. */
export function revealPart(el: HTMLDetailsElement | undefined): void {
  if (!el) return;
  el.open = true;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
  el.querySelector('summary')?.focus({ preventScroll: true });
}
