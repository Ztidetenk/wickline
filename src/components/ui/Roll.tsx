/** Text whose characters roll over as they change. Only the ones that changed move. */
export function Roll({ text }: { text: string }) {
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-block overflow-clip whitespace-pre align-bottom">{[...text].map((c, i) => <span key={`${i}${c}`} className="roll">{c}</span>)}</span>
    </>
  );
}
