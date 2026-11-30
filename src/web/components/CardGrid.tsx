import { STATUS_LABEL, countStatuses, statusOfDays, type Card } from '../cards.ts';
import { formatDays, formatRupee } from '../format.ts';

function Counts({ cards, label }: { cards: Card[]; label: string }) {
  const c = countStatuses(cards);
  const parts: { cls: string; n: number; label: string }[] = [
    { cls: 'full', n: c.full, label: 'poora' },
    { cls: 'half', n: c.half, label: 'aadha' },
    { cls: 'dedh', n: c.extra, label: 'dedh/double' },
    { cls: 'absent', n: c.absent, label: 'chhutti' },
    { cls: 'unmarked', n: c.unmarked, label: 'baaki' },
  ];
  return (
    <ul className="counts" aria-label={label}>
      {parts
        .filter((p) => p.n > 0)
        .map((p) => (
          <li key={p.cls} className={`count count-${p.cls}`}>
            <b>{p.n}</b> {p.label}
          </li>
        ))}
    </ul>
  );
}

function WorkerCard({ card }: { card: Card }) {
  const label = STATUS_LABEL[card.status];
  const { correction } = card;
  const a11y = [
    card.worker.name,
    correction ? `pehle ${STATUS_LABEL[statusOfDays(correction.from)].hi}, ab ${label.hi}` : label.hi,
    card.advance ? `advance ${formatRupee(card.advance)}` : '',
    card.payment ? `bhugtaan ${formatRupee(card.payment)}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <li className={`card card-${card.status} ${card.pending ? 'card-pending' : ''}`} aria-label={a11y}>
      <div className="card-top">
        <span className="card-name">{card.worker.name}</span>
        {card.worker.role && <span className="card-role">{card.worker.role}</span>}
      </div>
      <div className="card-status">
        {correction && <s className="card-old">{STATUS_LABEL[statusOfDays(correction.from)].hi}</s>}
        <span className="card-now">{label.hi}</span>
      </div>
      <div className="card-sub">
        {label.en}
        {card.implicit && <span className="implicit"> · {card.days === 0 ? 'baaki sab chhutti' : 'sab aaye'}</span>}
      </div>
      {(card.advance > 0 || card.payment > 0 || card.days !== null) && (
        <div className="card-badges">
          {card.days !== null && card.days > 0 && <span className="badge badge-days">{formatDays(card.days)} din</span>}
          {card.advance > 0 && <span className="badge badge-money">Advance {formatRupee(card.advance)}</span>}
          {card.payment > 0 && <span className="badge badge-money">Diya {formatRupee(card.payment)}</span>}
        </div>
      )}
    </li>
  );
}

/** `label` names the day the counts are about ("Aaj ka hisaab" by default, "Kal ka hisaab" for a past day). */
export function CardGrid({ cards, label = 'Aaj ka hisaab' }: { cards: Card[]; label?: string }) {
  if (cards.length === 0) {
    return <p className="empty">Abhi koi mazdoor nahi hai. Crew tab mein jodiye.</p>;
  }
  return (
    <>
      <Counts cards={cards} label={label} />
      <ul className="grid">
        {cards.map((c) => (
          <WorkerCard key={`${c.worker.id}-${c.status}-${c.pending}-${c.correction?.from ?? ''}`} card={c} />
        ))}
      </ul>
    </>
  );
}
