/** Orquestra mark in the Norte v2 language: a slanted geometric "O" in orange. */
export function BrandMark({ className = "brand-mark" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 36" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="M9 1h30l-8 34H1Zm6.5 9-3.6 16h11.6l3.6-16Z" />
    </svg>
  );
}
