import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth },
}));

import { useAuth } from "@/hooks/use-auth";

describe("useAuth session restoration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.onAuthStateChange.mockImplementation(() => ({
      data: { subscription: { unsubscribe: auth.unsubscribe } },
    }));
  });

  it("does not let a late stored session overwrite a newer auth event", async () => {
    let resolveSession!: (value: unknown) => void;
    let notify!: (event: string, session: unknown) => void;

    auth.getSession.mockReturnValue(new Promise(resolve => { resolveSession = resolve; }));
    auth.onAuthStateChange.mockImplementation((callback: unknown) => {
      notify = callback as (event: string, session: unknown) => void;
      return { data: { subscription: { unsubscribe: auth.unsubscribe } } };
    });

    const { result, unmount } = renderHook(() => useAuth());
    const freshUser = { id: "fresh-user" };
    const staleUser = { id: "stale-user" };

    act(() => notify("SIGNED_IN", { user: freshUser }));
    expect(result.current).toEqual({ user: freshUser, loading: false });

    await act(async () => {
      resolveSession({ data: { session: { user: staleUser } } });
    });

    expect(result.current).toEqual({ user: freshUser, loading: false });
    unmount();
    expect(auth.unsubscribe).toHaveBeenCalledOnce();
  });

  it("releases the launch screen after a slow session read and accepts the late session", async () => {
    vi.useFakeTimers();
    let resolveSession!: (value: unknown) => void;
    auth.getSession.mockReturnValue(new Promise(resolve => { resolveSession = resolve; }));
    const { result, unmount } = renderHook(() => useAuth());

    expect(result.current.loading).toBe(true);
    await act(async () => { vi.advanceTimersByTime(1800); });
    expect(result.current).toEqual({ user: null, loading: false });

    const restoredUser = { id: "restored-user" };
    await act(async () => {
      resolveSession({ data: { session: { user: restoredUser } } });
    });
    expect(result.current).toEqual({ user: restoredUser, loading: false });
    unmount();
    vi.useRealTimers();
  });

  it("releases the loading state when the local session read fails", async () => {
    auth.getSession.mockRejectedValue(new Error("local session unavailable"));
    const { result } = renderHook(() => useAuth());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
  });
});
