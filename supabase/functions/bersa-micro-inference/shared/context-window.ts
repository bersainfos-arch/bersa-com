export interface BersaContextMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

/**
 * Keep the system instructions and the newest conversation turns that fit.
 * Never silently truncate the current user message; return null if even the
 * mandatory messages exceed the model's context window.
 */
export function fitBersaMessagesToContext<T extends BersaContextMessage>(
  messages: readonly T[],
  maximumSequenceLength: number,
  countPromptTokens: (candidate: readonly T[]) => number,
): T[] | null {
  if (!Number.isSafeInteger(maximumSequenceLength) || maximumSequenceLength < 1) {
    throw new Error("BERSA context length must be a positive integer.");
  }
  const systemMessages = messages.filter((message) => message.role === "system");
  const conversation = messages.filter((message) => message.role !== "system");
  const mandatory = conversation.length > 0
    ? [...systemMessages, conversation[conversation.length - 1]!]
    : [...systemMessages];
  if (mandatory.length === 0 || countPromptTokens(mandatory) > maximumSequenceLength) return null;

  let selected = mandatory;
  for (let keep = 2; keep <= conversation.length; keep += 1) {
    const candidate = [...systemMessages, ...conversation.slice(-keep)];
    if (countPromptTokens(candidate) > maximumSequenceLength) break;
    selected = candidate;
  }
  return selected;
}
