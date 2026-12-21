import { describe, expect, it } from "vitest";
import { fitBersaMessagesToContext } from "../../supabase/functions/bersa-micro-inference/shared/context-window";

type Message = { role: "system" | "user" | "assistant"; content: string };

const countCharacters = (messages: readonly Message[]) =>
  messages.reduce((total, message) => total + message.content.length, 0);

describe("BERSA Micro bounded conversation context", () => {
  it("keeps system instructions and the newest complete turns", () => {
    const messages: Message[] = [
      { role: "system", content: "system" },
      { role: "user", content: "old-question" },
      { role: "assistant", content: "old-answer" },
      { role: "user", content: "latest-question" },
    ];
    const fitted = fitBersaMessagesToContext(messages, 25, countCharacters);
    expect(fitted).toEqual([
      { role: "system", content: "system" },
      { role: "user", content: "latest-question" },
    ]);
  });

  it("retains all turns when the complete conversation fits", () => {
    const messages: Message[] = [
      { role: "system", content: "rules" },
      { role: "user", content: "question" },
      { role: "assistant", content: "answer" },
      { role: "user", content: "follow-up" },
    ];
    expect(fitBersaMessagesToContext(messages, 100, countCharacters)).toEqual(messages);
  });

  it("refuses to silently truncate a system prompt or the latest user message", () => {
    const messages: Message[] = [
      { role: "system", content: "long system" },
      { role: "user", content: "long latest question" },
    ];
    expect(fitBersaMessagesToContext(messages, 8, countCharacters)).toBeNull();
  });

  it("rejects invalid context limits", () => {
    expect(() => fitBersaMessagesToContext([], 0, countCharacters))
      .toThrow("positive integer");
  });
});
