import type { HistoryEntry } from '../lib/kyc-review.ts';
import { dateTime } from '../lib/format.ts';

/** What has happened so far, newest first, so a second reviewer sees the first one's notes. */
export function History({ entries }: { entries: HistoryEntry[] }) {
  return (
    <section aria-labelledby="history-heading">
      <h2 id="history-heading">History</h2>
      {entries.length === 0 ? (
        <p className="empty-frame">Nothing has been reviewed yet.</p>
      ) : (
        <ol style={{ listStyle: 'none', padding: 0 }}>
          {entries.map((e, i) => (
            <li className="list-row" key={`${e.at}-${i}`}>
              <div>
                <div>{e.what}</div>
                {e.note !== null && <div className="muted">“{e.note}”</div>}
              </div>
              <div className="muted num" style={{ textAlign: 'right' }}>
                <div>{dateTime(e.at)}</div>
                <div>{e.who}</div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
