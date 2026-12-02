import type { Metadata } from 'next';
import { ActionForm } from '../../../components/action-form.tsx';
import { dateTime } from '../../../lib/format.ts';
import {
  SETTING_GROUPS,
  fetchAlertContacts,
  fetchSettings,
  fetchSettingsHistory,
  phoneForForm,
  toFormValue,
  unitWord,
} from '../../../lib/settings.ts';
import { requireAdmin } from '../../../lib/session.ts';
import { saveContactsAction, saveSettingsAction } from './actions.ts';

export const metadata: Metadata = { title: 'Settings' };

/**
 * Who is texted about an SOS (D82), the platform's rules with their limits,
 * and every change made to them (D88).
 */
export default async function SettingsPage() {
  const { client } = await requireAdmin();
  const [settings, contacts, history] = await Promise.all([fetchSettings(client), fetchAlertContacts(client), fetchSettingsHistory(client)]);

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Settings</h1>
          <p className="sub">The rules apply to new bookings and trips from the moment they are saved. Every change is kept below.</p>
        </div>
      </div>

      <section id="on-call" className="settings-block" aria-labelledby="oncall-heading">
        <div className="settings-intro">
          <h2 id="oncall-heading">SOS text alerts</h2>
          <p className="muted">
            A new SOS texts the on-call number at once. If nobody taps “I’m on it” within {settings.sosBackupAfterMinutes} min, the backup is texted too. Agree who carries
            each phone, and at what hours.
          </p>
          {contacts.oncallPhone === null && <p className="notice">No on-call number is set, so an SOS texts nobody.</p>}
        </div>
        <ActionForm action={saveContactsAction} submit="Save contacts" tone="primary">
          <div className="form-row">
            <label className="field grow">
              <span>On call: name</span>
              <input name="oncallName" className="input" maxLength={80} defaultValue={contacts.oncallName ?? ''} autoComplete="off" />
            </label>
            <label className="field grow">
              <span>On call: mobile</span>
              <input name="oncallPhone" className="input num" inputMode="tel" defaultValue={phoneForForm(contacts.oncallPhone)} placeholder="98765 43210" autoComplete="off" />
            </label>
          </div>
          <div className="form-row">
            <label className="field grow">
              <span>Backup: name</span>
              <input name="backupName" className="input" maxLength={80} defaultValue={contacts.backupName ?? ''} autoComplete="off" />
            </label>
            <label className="field grow">
              <span>Backup: mobile</span>
              <input name="backupPhone" className="input num" inputMode="tel" defaultValue={phoneForForm(contacts.backupPhone)} placeholder="98765 43210" autoComplete="off" />
            </label>
          </div>
          <p className="muted">Texts go out only once an SMS provider is set up; until then the SOS page says each one was not sent.</p>
        </ActionForm>
      </section>

      <section className="settings-block" aria-labelledby="rules-heading">
        <div className="settings-intro">
          <h2 id="rules-heading">Rules</h2>
          <p className="muted">The limits beside each value are the database’s own; it refuses anything outside them.</p>
        </div>
        <ActionForm action={saveSettingsAction} submit="Save rules" tone="primary">
          {SETTING_GROUPS.map((group) => (
            <fieldset key={group.title} className="setting-group">
              <legend>{group.title}</legend>
              {group.fields.map((field) => {
                const value = settings[field.key];
                const limits = field.unit === 'yesno' ? null : field.max === null ? `${field.min} or more` : `${field.min} to ${field.max}`;
                return (
                  <div className="setting" key={field.key}>
                    <label htmlFor={field.key}>
                      <span className="setting-label">{field.label}</span>
                      <span className="muted">{field.help}</span>
                    </label>
                    <div className="setting-input">
                      {field.unit === 'yesno' ? (
                        <select id={field.key} name={field.key} className="input" defaultValue={toFormValue(field, value)}>
                          <option value="no">No</option>
                          <option value="yes">Yes</option>
                        </select>
                      ) : (
                        <>
                          <span className="prefix" aria-hidden="true">{field.unit === 'rupees' ? '₹' : ''}</span>
                          <input id={field.key} name={field.key} className="input num" inputMode="decimal" required defaultValue={toFormValue(field, value)} />
                          <span className="unit">{field.unit === 'rupees' ? '' : unitWord(field.unit)}</span>
                        </>
                      )}
                      <span className="limits muted num">{limits ?? ''}</span>
                    </div>
                  </div>
                );
              })}
            </fieldset>
          ))}
        </ActionForm>
      </section>

      <section className="settings-block" aria-labelledby="history-heading">
        <div className="settings-intro">
          <h2 id="history-heading">Changes</h2>
          <p className="muted">The last 30, newest first.</p>
        </div>
        {history.length === 0 ? (
          <p className="empty-frame">No rule has been changed yet.</p>
        ) : (
          <ol className="steps">
            {history.map((h, i) => (
              <li className="list-row" key={`${h.at}-${i}`}>
                <div>
                  {h.changes.map((c) => (
                    <div key={c.label}>
                      {c.label}: {c.from} <span aria-hidden="true">→</span>
                      <span className="visually-hidden"> to </span> <strong>{c.to}</strong>
                    </div>
                  ))}
                </div>
                <div className="muted num" style={{ textAlign: 'right' }}>
                  <div>{dateTime(h.at)}</div>
                  <div>{h.who}</div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
