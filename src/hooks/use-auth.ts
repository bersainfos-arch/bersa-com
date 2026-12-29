import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

const SESSION_RESTORE_FALLBACK_MS = 1800;

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let authEventReceived = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

    const clearFallback = () => {
      if (fallbackTimer !== undefined) {
        clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
    };

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true;
      clearFallback();
      if (!active) return;
      setUser(session?.user ?? null);
      setLoading(false);
    });

    // A slow storage/session restoration must not leave the launch screen spinning forever.
    // The pending read is deliberately allowed to finish and restore a valid session later.
    fallbackTimer = setTimeout(() => {
      if (!active || authEventReceived) return;
      setUser(null);
      setLoading(false);
    }, SESSION_RESTORE_FALLBACK_MS);

    void supabase.auth.getSession().then(({ data: sessionData }) => {
      clearFallback();
      if (!active || authEventReceived) return;
      setUser(sessionData.session?.user ?? null);
      setLoading(false);
    }).catch(() => {
      clearFallback();
      // A local session read can fail (for example, blocked browser storage).
      // Keep the app usable and let later auth events restore the account.
      if (!active || authEventReceived) return;
      setUser(null);
      setLoading(false);
    });

    return () => {
      active = false;
      clearFallback();
      data.subscription.unsubscribe();
    };
  }, []);

  return { user, loading };
}
