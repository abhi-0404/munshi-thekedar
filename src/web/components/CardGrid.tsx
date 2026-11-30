import { useState, type CSSProperties } from 'react';
import { STATUS_LABEL, statusOfDays, type Card } from '../cards.ts';
import { formatRupee } from '../format.ts';
import { MANY, PAGE, countKey, exceptionsFirst, matches, type CountKey } from '../list.ts';
import { Icon } from './Icon.tsx';

const COUNT_LABEL: Record<CountKey, string> = { full: 'poora', half: 'aadha', dedh: 'dedh', absent: 'chhutti', unmarked: 'baaki' };

/** The day at a glance: a tick, a half, one and a half, two, a cross, or an empty ring. */
function Mark({ status }: { status: Card['status'] }) {
  const text: Partial<Record<Card['status'], string>> = { half: '½', dedh: '1½', double: '2' };
  return (
    <span className="card-mark" aria-hidden="true">
      {status === 'full' ? <Icon name="check" /> : status === 'absent' ? <Icon name="cross" /> : (text[status] ?? '')}
    </span>
  );
}

function WorkerCard({ card, index }: { card: Card; index: number }) {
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
    <li
      className={`card card-${card.status} ${card.pending ? 'card-pending' : ''}`}
      style={{ '--i': Math.min(index, 23) } as CSSProperties}
      aria-label={a11y}
      title={card.worker.name}
    >
      <span className="card-name">{card.worker.name}</span>
      <div className="card-status">
        <Mark status={card.status} />
        {correction && <s className="card-old">{STATUS_LABEL[statusOfDays(correction.from)].hi}</s>}
        <span className="card-now">{label.hi}</span>
      </div>
      {(card.advance > 0 || card.payment > 0) && (
        <div className="card-badges">
          {card.advance > 0 && <span className="badge badge-money">Advance {formatRupee(card.advance)}</span>}
          {card.payment > 0 && <span className="badge badge-money">Diya {formatRupee(card.payment)}</span>}
        </div>
      )}
    </li>
  );
}

/** `label` names the day the counts are about ("Aaj ka hisaab" by default, "Kal ka hisaab" for a past day). */
export function CardGrid({ cards, label = 'Aaj ka hisaab' }: { cards: Card[]; label?: string }) {
  const [picked, setPicked] = useState<CountKey | null>(null);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(MANY);

  const count = (k: CountKey) => cards.filter((c) => countKey(c.status) === k).length;
  const keys = (Object.keys(COUNT_LABEL) as CountKey[]).filter((k) => count(k) > 0);
  const many = cards.length > MANY;
  // A filter whose last worker has moved on would show an empty list: drop it.
  const filter = picked && count(picked) > 0 ? picked : null;

  const found = cards.filter((c) => (!filter || countKey(c.status) === filter) && (!many || matches(c.worker.name, c.worker.nameHi, query)));
  const list = many ? exceptionsFirst(found) : found;
  const visible = many ? list.slice(0, shown) : list;

  return (
    <>
      <div className="bar" aria-hidden="true">
        {keys.map((k) => (
          <span key={k} className={`bar-part bar-${k}`} style={{ flexGrow: count(k) }} />
        ))}
      </div>
      <ul className="counts" aria-label={label}>
        {keys.map((k) => (
          <li key={k} className={`count count-${k}`}>
            <button
              type="button"
              className="count-btn"
              aria-pressed={filter === k}
              onClick={() => {
                setPicked(filter === k ? null : k);
                setShown(MANY);
              }}
            >
              <b>{count(k)}</b> {COUNT_LABEL[k]}
            </button>
          </li>
        ))}
      </ul>

      {many && (
        <input
          type="search"
          className="search"
          aria-label="Naam khojein"
          placeholder="Naam khojein"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(MANY);
          }}
        />
      )}

      {visible.length === 0 && (
        <div className="none" role="status">
          <p>Is naam ka koi nahi mila</p>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              setQuery('');
              setPicked(null);
            }}
          >
            Sab dikhao
          </button>
        </div>
      )}

      <ul className="grid">
        {visible.map((c, i) => (
          <WorkerCard key={`${c.worker.id}-${c.status}-${c.pending}-${c.correction?.from ?? ''}`} card={c} index={i} />
        ))}
      </ul>

      {list.length > visible.length && (
        <button type="button" className="btn btn-quiet btn-more" onClick={() => setShown(shown + PAGE)}>
          {list.length - visible.length} aur dikhao
        </button>
      )}
    </>
  );
}
