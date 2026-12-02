import { useEffect, useState } from 'react';
import type { Check, Flight } from '../lib/types';
import { waitForDeliveries, type Delivery, type FlightSession, type ReviewBatch } from '../lib/api';
import { Icon, Star } from './ui';
import { StateChip } from './Integrations';

/** The brief handed to Claude to apply a finished review to the linked Figma design. */
export function claudeApplyPrompt(flight: Flight, checks: Check[], reviewer: string, note?: string | null): string {
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const lines = checks.map(c => {
    const where = [c.device ?? 'Desktop', c.page_path ?? '/', c.selector].filter(Boolean).join(' · ');
    return `#${c.number} (${where}) by ${c.author_name}: ${c.body ?? ''}${c.transcript ? `\n   Voice transcript: "${c.transcript}"` : ''}${c.attachment_url ? `\n   Attachment: ${c.attachment_url}` : ''}\n   Preflight: ${location.origin}/flights/${c.flight_id}?check=${c.id}`;
  }).join('\n');
  return `Apply this finished Preflight review to our Figma design, using the Figma connector.

Flight: ${flight.title}${flight.url ? `\nLive page reviewed: ${flight.url}` : ''}
Figma desktop frame: ${flight.figma_url ?? '(not linked)'}${flight.figma_url_mobile ? `\nFigma mobile frame: ${flight.figma_url_mobile}` : ''}
Reviewer: ${reviewer} · ${checks.length} change${checks.length === 1 ? '' : 's'}${note ? `\nReviewer's note: ${note}` : ''}

How to work:
1. Create a branch of the Figma file named "Preflight · ${flight.title} · ${date}" and make every change on that branch only. Never edit the main file.
2. Apply copy, colour, spacing, image-swap, visibility and link changes directly, using the file's existing components, styles and variables.
3. For layout or structural changes that need a design decision, don't guess. Add a sticky note beside the frame explaining the options.
4. Each change is already pinned as a "Preflight #n" comment on the frame. Reply to it with what you changed, or why it needs a designer.
5. Take a screenshot of each changed frame, then finish with a table: #, change, done / needs designer.

Changes:
${lines}`;
}

export function openInClaude(prompt: string) {
  navigator.clipboard?.writeText(prompt).catch(() => {});
  const url = 'https://claude.ai/new?q=' + encodeURIComponent(prompt);
  window.open(url.length < 7500 ? url : 'https://claude.ai/new', '_blank', 'noopener');
}

type Step = 'review' | 'sending' | 'done';
const DEST: Record<string, string> = { clickup: 'ClickUp task', slack: 'Slack channel', figma: 'Figma comments' };

export default function FinishReview({ session, flight, unsent, team, onClose, onFinished, initialBatch, allChecks }:
  { session: FlightSession; flight: Flight; unsent: Check[]; team: boolean; onClose: () => void; onFinished: () => void; initialBatch?: ReviewBatch | null; allChecks: Check[] }) {
  const [step, setStep] = useState<Step>(initialBatch ? 'done' : 'review');
  const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null);
  const [batch, setBatch] = useState<ReviewBatch | null>(initialBatch ?? null);
  const [deliveries, setDeliveries] = useState<Delivery[] | null>(null);
  const sentChecks = batch ? allChecks.filter(c => batch.check_ids.includes(c.id)) : unsent;
  const demo = flight.id === 'demo';

  useEffect(() => {
    if (!batch || !team || demo) return;
    let live = true;
    waitForDeliveries(flight.id, d => d.batch_id === batch.id, 20000).then(d => { if (live) setDeliveries(d); }).catch(() => { if (live) setDeliveries([]); });
    return () => { live = false; };
  }, [batch, team, flight.id, demo]);

  async function send() {
    setStep('sending'); setErr(null);
    try { const b = await session.finishReview(note); setBatch(b); setStep('done'); onFinished(); }
    catch (e: any) { setErr(e.message); setStep('review'); }
  }

  const grouped = (deliveries ?? []).reduce<Record<string, Delivery[]>>((a, d) => { (a[d.kind] ||= []).push(d); return a; }, {});
  const reviewer = batch?.reviewer_name ?? session.me;

  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && step !== 'sending' && onClose()}>
      <div className="modal" style={{ width: 560 }} data-no-dust>
        <div className="row"><div className="col grow" style={{ gap: 6 }}><span className="eyebrow">{step === 'done' ? 'Review sent' : 'Finish review'}</span>
          <h2>{step === 'done' ? <>Sent for <span className="italic">launch prep</span>.</> : <>{sentChecks.length} check{sentChecks.length === 1 ? '' : 's'} ready to send.</>}</h2></div>
          {step !== 'sending' && <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>}</div>

        <div className="col finish-list">
          {sentChecks.map(c => <div key={c.id} className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
            <span className={`mini-pin ${c.voice_url ? 'voice' : ''}`}>{c.voice_url ? <Icon name="mic" size={12} /> : c.number}</span>
            <div className="col grow" style={{ gap: 2, minWidth: 0 }}><span className="small" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.body || c.transcript || 'Voice note'}</span>
              <span className="caption muted">{c.device ?? 'Desktop'} · {c.page_path ?? '/'}</span></div></div>)}
        </div>

        {step !== 'done' && <>
          <div className="field"><label>Note for the team (optional)</label><input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Mostly copy tweaks, the hero image is the big one" /></div>
          <span className="caption muted">{team ? 'This posts a summary to the linked ClickUp task and Slack channel, and pins each check as a comment on the Figma frame.' : 'This sends your checks to the Enchant team in one go. You can keep adding checks afterwards.'}</span>
          {err && <span className="small" style={{ color: '#C2385A' }}>{err}</span>}
          <div className="row" style={{ gap: 12 }}><span className="spacer" /><button className="btn ghost" onClick={onClose} disabled={step === 'sending'}>Keep reviewing</button>
            <button className="btn primary" onClick={send} disabled={step === 'sending' || !sentChecks.length}><Star size={16} color="#fff" />{step === 'sending' ? 'Sending…' : 'Finish & send'}</button></div>
        </>}

        {step === 'done' && <>
          {team && !demo && <div className="col" style={{ gap: 8 }}>
            {deliveries === null && <span className="caption muted">Delivering to ClickUp, Slack and Figma…</span>}
            {deliveries && !deliveries.length && <span className="caption muted">No integrations are connected for this flight yet. Connect them in Share → Integrations.</span>}
            {Object.entries(grouped).map(([k, ds]) => {
              const bad = ds.filter(d => d.state === 'error'); const pend = ds.some(d => d.state === 'pending');
              const s = bad.length ? bad[0] : pend ? ds.find(d => d.state === 'pending')! : ds[0];
              return <div key={k} className="row note" style={{ gap: 10 }}><span className="small medium grow">{DEST[k] ?? k}{k === 'figma' ? ` · ${ds.length - bad.length}/${ds.length}` : ''}</span><StateChip d={s} />
                {s.state === 'error' && s.detail && <span className="caption muted" style={{ maxWidth: 220 }}>{s.detail.slice(0, 90)}</span>}</div>;
            })}
          </div>}
          {!team && <div className="note"><Icon name="check" size={18} /><span className="small">Thanks {reviewer.split(' ')[0]}. The Enchant team has your {sentChecks.length} check{sentChecks.length === 1 ? '' : 's'}.</span></div>}
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}><span className="spacer" />
            {team && flight.figma_url && <button className="btn secondary" onClick={() => openInClaude(claudeApplyPrompt(flight, sentChecks, reviewer, batch?.note))} title="Opens Claude with the full brief (also copied to your clipboard)">
              <Star size={16} />Apply in Figma with Claude</button>}
            <button className="btn primary" onClick={onClose}>Done</button></div>
          {team && flight.figma_url && <span className="caption muted">Claude works on a Figma branch, replies to each Preflight comment, and flags anything that needs a designer. The brief is also copied to your clipboard.</span>}
        </>}
      </div>
    </div>
  );
}
