import { createContext, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, TEAM_DOMAIN } from './supabase';

type Auth = { session: Session | null; loading: boolean; name: string; email: string; isTeam: boolean; signOut: () => Promise<void> };
const Ctx = createContext<Auth>({ session: null, loading: true, name: '', email: '', isTeam: false, signOut: async () => {} });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  const email = session?.user.email ?? '';
  const name = (session?.user.user_metadata?.full_name as string) || email.split('@')[0] || '';
  const isTeam = email.toLowerCase().endsWith('@' + TEAM_DOMAIN);
  return <Ctx.Provider value={{ session, loading, name, email, isTeam, signOut: async () => { await supabase.auth.signOut(); } }}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);
