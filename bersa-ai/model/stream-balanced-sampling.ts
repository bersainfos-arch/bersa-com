/**
 * Deterministic, bounded-memory interleaving for BERSA training streams.
 *
 * Each source is a re-iterable factory for one dossier/language group. The
 * scheduler emits at most one item from each active group per round, preserving
 * every record exactly once and avoiding whole-corpus materialization.
 */
export type BersaAsyncExampleSource<T> = () => AsyncIterable<T>;

/**
 * Interleave finite group streams in stable key order. Smaller groups are not
 * repeated or fabricated; after a group is exhausted, remaining groups continue.
 */
export async function* streamBersaBalancedExamples<T>(
  sources: Readonly<Record<string, BersaAsyncExampleSource<T>>>,
): AsyncGenerator<T, void, undefined> {
  const groupIds = Object.keys(sources).sort();
  if (groupIds.length === 0) {
    throw new Error("At least one BERSA balanced training source is required.");
  }
  for (const groupId of groupIds) {
    if (!groupId.trim() || typeof sources[groupId] !== "function") {
      throw new Error("BERSA balanced training source groups must have names and iterable factories.");
    }
  }

  const iterators = groupIds.map((groupId) => ({
    groupId,
    iterator: sources[groupId]!()[Symbol.asyncIterator](),
    done: false,
  }));

  try {
    let active = iterators.length;
    while (active > 0) {
      for (const entry of iterators) {
        if (entry.done) continue;
        const next = await entry.iterator.next();
        if (next.done) {
          entry.done = true;
          active -= 1;
        } else {
          yield next.value;
        }
      }
    }
  } finally {
    await Promise.all(iterators.filter((entry) => !entry.done).map(async (entry) => {
      if (entry.iterator.return) await entry.iterator.return();
    }));
  }
}
