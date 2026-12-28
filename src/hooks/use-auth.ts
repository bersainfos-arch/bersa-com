import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let authEventReceived = false;

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true;
      if (!active) return;
      setUser(session?.user ?? null);
      setLoading(false);
    });

    void supabase.auth.getSession().then(({ data: sessionData }) => {
      if (!active || authEventReceived) return;
      setUser(sessionData.session?.user ?? null);
      setLoading(false);
    }).catch(() => {
      // A local session read can fail (for example, blocked browser storage).
      // Keep the app usable and let later auth events restore the account.
      if (!active || authEventReceived) return;
      setUser(null);
      setLoading(false);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  return { user, loading };
}
