import { afterEach, describe, expect, it, vi } from "vitest";

describe("writer-local-store IndexedDB recovery", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("retente l'ouverture après une première ouverture bloquée", async () => {
    vi.resetModules();
    const blockedRequest: Record<string, unknown> = {};
    const successfulRequest: Record<string, unknown> = {};
    const getRequest: Record<string, unknown> = { result: "document restauré" };
    const open = vi.fn()
      .mockReturnValueOnce(blockedRequest)
      .mockReturnValueOnce(successfulRequest);
    vi.stubGlobal("indexedDB", { open });

    const { readWriterLocalDraft } = await import("./writer-local-store");
    const firstRead = readWriterLocalDraft("draft-1");
    queueMicrotask(() => {
      (blockedRequest["onblocked"] as ((event: Event) => void) | null)?.(new Event("blocked"));
    });
    await expect(firstRead).resolves.toBeNull();

    const database = {
      transaction: () => ({
        objectStore: () => ({
          get: () => {
            queueMicrotask(() => {
              (getRequest["onsuccess"] as ((event: Event) => void) | null)?.(new Event("success"));
            });
            return getRequest;
          },
        }),
      }),
    };
    successfulRequest["result"] = database;
    const secondRead = readWriterLocalDraft("draft-1");
    queueMicrotask(() => {
      // IndexedDB callbacks read request.result; Event.target is read-only.
      (successfulRequest["onsuccess"] as ((event: Event) => void) | null)?.(new Event("success"));
    });

    await expect(secondRead).resolves.toBe("document restauré");
    expect(open).toHaveBeenCalledTimes(2);
  });
});
