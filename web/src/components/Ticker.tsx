import { Chip } from "../lib/ui";

export function Ticker({ items: raw, onSelect, label }: { items: { name: string; value: number }[]; onSelect: (name: string) => void; label: string }) {
  const items = [...raw].sort((a, b) => b.value - a.value);
  const row = (copy: number) =>
    items.map((c) => (
      <button key={`${copy}-${c.name}`} type="button" className="tick" onClick={() => onSelect(c.name)} tabIndex={copy ? -1 : 0} aria-hidden={copy ? true : undefined}>
        <span className="tick-city">{c.name}</span>
        <span className="tick-val">{Math.round(c.value)}</span>
        <Chip value={c.value} />
      </button>
    ));
  return (
    <div className="ticker" aria-label={label}>
      <span className="ticker-label">{label}</span>
      <div className="ticker-viewport">
        <div className="ticker-track">
          {row(0)}
          {row(1)}
        </div>
      </div>
    </div>
  );
}
