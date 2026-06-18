// Provider abstraction so the rest of the system never imports a vendor SDK
// directly. Swapping Anthropic for OpenAI/local means writing one new adapter.

export interface ExtractionRequest {
  /** The single user message we are extracting from. */
  message: string;
  /** A little surrounding context (recent turns) to disambiguate references. */
  windowContext: string;
}

export interface AssistantRequest {
  /** Approved memories selected by retrieval, already ranked. */
  memories: Array<{ id: string; category: string; canonical_text: string }>;
  /** Conversation so far (role-tagged), oldest first. */
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** The latest user message to respond to. */
  userMessage: string;
}

export interface LLMProvider {
  readonly name: string;
  /**
   * Returns the RAW parsed JSON object from the model. It is intentionally
   * typed `unknown` — callers MUST validate with Zod before use.
   */
  extract(req: ExtractionRequest): Promise<unknown>;
  generate(req: AssistantRequest): Promise<string>;
}
