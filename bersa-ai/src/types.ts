/** Shared contracts for the independent BERSA AI subsystem. */
export type BersaRole = "system" | "user" | "assistant";

export interface BersaMessage {
  role: BersaRole;
  content: string;
}

export interface BersaGenerationRequest {
  messages: BersaMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface BersaModelInfo {
  id: string;
  provider: "self-hosted";
}

export interface BersaProvider {
  readonly kind: "self-hosted";
  generate(request: BersaGenerationRequest): Promise<string>;
  stream(request: BersaGenerationRequest): AsyncGenerator<string, void, unknown>;
  health(): Promise<boolean>;
}

export interface BersaProviderConfig {
  /** Private server-side URL of an OpenAI-compatible inference service. */
  baseUrl: string;
  /** Model identifier configured on the inference server. */
  model: string;
  /** Optional private server credential; never expose it to browser code. */
  internalToken?: string;
  requestTimeoutMs?: number;
}

export class BersaAIError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "BersaAIError";
  }
}
