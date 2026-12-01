import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Icon, Lockup, StarCluster } from '../components/ui';

export default function SignIn() {
  const { session, isTeam } = useAuth();
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in');
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  if (session && isTeam) return <Navigate to="/" replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setInfo(null);
    setBusy(true);
    try {
      if (mode === 'in') { const { error } = await supabase.auth.signInWithPassword({ email, password: pw }); if (error) throw error; }
      else if (mode === 'up') {
        const { data, error } = await supabase.auth.signUp({ email, password: pw, options: { data: { full_name: name }, emailRedirectTo: window.location.origin } });
        if (error) throw error;
        if (!data.session) setInfo('Nearly there. Check your inbox (and spam) for the confirmation email, then sign in.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
        if (error) throw error; setInfo('Password reset link sent. Check your inbox.');
      }
    } catch (e: any) { setErr(e.message ?? 'Something went wrong.'); } finally { setBusy(false); }
  }

  return (
    <div className="signin">
      <div className="gradient-rule" />
      <section className="brand" data-dark="true">
        <a href="https://enchant.digital" target="_blank" rel="noopener" aria-label="Enchant" style={{ position: 'relative', zIndex: 1, alignSelf: 'flex-start' }}><img src="/enchant-logo-white.svg" alt="Enchant" style={{ height: 44, display: 'block' }} /></a>
        <div className="col" style={{ gap: 28, marginTop: 'auto', marginBottom: 'auto', position: 'relative', zIndex: 1, maxWidth: 560 }}>
          <span className="eyebrow" style={{ color: 'var(--plum-300)' }}>Preflight by Enchant</span>
          <h1 className="display">Every launch starts with a <span className="italic" style={{ color: 'var(--dusty-pink)' }}>preflight check</span>.</h1>
          <p style={{ color: 'var(--dusty-pink)', maxWidth: 480, margin: 0 }}>Pin feedback to live sites, talk it through with voice notes and clear every page for launch with your team.</p>
          <div className="col" style={{ gap: 14 }}>
            {['Check any element on any page', 'Record voice notes on whole sections', 'Clear for launch in one click'].map(t =>
              <div key={t} className="check-li"><span className="b"><Icon name="check" size={14} /></span>{t}</div>)}
          </div>
        </div>
        <span className="caption" style={{ color: 'var(--plum-300)' }}>© 2026 Enchant. Piloting purpose-driven brands to infinity.</span>
        <StarCluster className="cluster" />
      </section>
      <section className="form-side">
        <form onSubmit={submit}>
          <Lockup />
          <div className="col" style={{ gap: 8 }}>
            <h1>{mode === 'in' ? 'Welcome back.' : mode === 'up' ? 'Join the crew.' : 'Reset password.'}</h1>
            <span className="muted">{mode === 'in' ? 'Sign in to your mission control.' : mode === 'up' ? 'Create your free account.' : 'We’ll email you a reset link.'}</span>
          </div>
          {mode === 'up' && <div className="field"><label>Full name</label><input value={name} onChange={e => setName(e.target.value)} required placeholder="Jack Nicholls" /></div>}
          <div className="field"><label>Email address</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="name@company.com" autoComplete="email" /></div>
          {mode !== 'reset' && <div className="field"><label>Password</label><input type="password" value={pw} onChange={e => setPw(e.target.value)} required minLength={8} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></div>}
          {err && <span className="small" style={{ color: 'var(--plum)' }}>{err}</span>}
          {info && <span className="small note">{info}</span>}
          <div className="row">
            {mode === 'in' && <button type="button" className="link small" onClick={() => setMode('reset')}>Forgot password?</button>}
            <span className="spacer" />
            <button type="button" className="link small" onClick={() => { setMode(mode === 'up' ? 'in' : 'up'); setErr(null); setInfo(null); }}>{mode === 'up' ? 'I have an account' : mode === 'in' ? 'Create an account' : 'Back to sign in'}</button>
          </div>
          <button className="btn primary block" disabled={busy}>{busy ? 'One moment…' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Send reset link'}</button>
          <div className="note"><Icon name="link" size={18} /><span className="muted">Client reviewer? Open the link in your invite email. No account needed.</span></div>
        </form>
      </section>
    </div>
  );
}
