import Anthropic from '@anthropic-ai/sdk';
import type { AssistantRequest, ExtractionRequest, LLMProvider } from './provider.js';
import {
  ASSISTANT_SYSTEM,
  EXTRACTION_SYSTEM,
  buildExtractionUserPrompt,
  renderMemoriesForPrompt,
} from '../../prompts/prompts.js';
import { MEMORY_CATEGORIES } from '../../domain/types.js';

// JSON schema handed to the model as a tool. Forcing tool_choice makes the model
// return arguments matching this shape, which is far more reliable than parsing
// free-form text — but we STILL validate with Zod downstream (defense in depth).
const EXTRACTION_TOOL = {
  name: 'record_memory_candidates',
  description: 'Record durable memory candidates extracted from the user message.',
  input_schema: {
    type: 'object' as const,
    properties: {
      candidates: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            remember: { type: 'boolean' },
            category: { type: 'string', enum: [...MEMORY_CATEGORIES] },
            canonical_text: { type: 'string' },
            source_quote: { type: 'string' },
            confidence: { type: 'number' },
            reason: { type: 'string' },
          },
          required: ['remember', 'category', 'canonical_text', 'source_quote', 'confidence', 'reason'],
        },
      },
    },
    required: ['candidates'],
  },
};

export class AnthropicProvider implements LLMProvider {
  readonly name = 'anthropic';
  private client: Anthropic;
  private model: string;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
    this.model = process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-6';
  }

  async extract(req: ExtractionRequest): Promise<unknown> {
    const res = await this.client.messages.create({
      model: this.model,
      max_tokens: 1024,
      system: EXTRACTION_SYSTEM,
      tools: [EXTRACTION_TOOL],
      tool_choice: { type: 'tool', name: EXTRACTION_TOOL.name },
      messages: [
        { role: 'user', content: buildExtractionUserPrompt(req.message, req.windowContext) },
      ],
    });
    const toolUse = res.content.find((b) => b.type === 'tool_use');
    // Return raw input for the caller to validate. If the model somehow returned
    // no tool block, hand back an empty-ish object so validation fails gracefully.
    return toolUse && toolUse.type === 'tool_use' ? toolUse.input : { candidates: [] };
  }

  async generate(req: AssistantRequest): Promise<string> {
    const memoryBlock = renderMemoriesForPrompt(req.memories);
    const system = `${ASSISTANT_SYSTEM}\n\nMEMORIES:\n${memoryBlock}`;
    const messages = [
      ...req.history.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content: req.userMessage },
    ];
    const res = await this.client.messages.create({
      model: this.model,
      max_tokens: 1024,
      system,
      messages,
    });
    const text = res.content
      .filter((b) => b.type === 'text')
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('')
      .trim();
    return text || 'Sorry, I had trouble generating a response.';
  }
}
