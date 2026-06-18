import { z } from 'zod';
import { MEMORY_CATEGORIES, MEMORY_STATUSES } from './types.js';

export const categorySchema = z.enum(MEMORY_CATEGORIES);
export const statusSchema = z.enum(MEMORY_STATUSES);

// ---- API request bodies ----

export const createConversationSchema = z.object({
  user_id: z.string().min(1).optional(),
  title: z.string().max(200).optional(),
});

export const postMessageSchema = z.object({
  content: z.string().min(1, 'Message content cannot be empty').max(8000),
  metadata: z.record(z.unknown()).optional(),
});

export const editMemorySchema = z
  .object({
    canonical_text: z.string().min(1).max(500).optional(),
    category: categorySchema.optional(),
    confidence: z.number().min(0).max(1).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Provide at least one field to edit',
  });

export const listMemoriesQuerySchema = z.object({
  status: statusSchema.optional(),
  user_id: z.string().optional(),
  category: categorySchema.optional(),
});

// ---- LLM output contract (the critical validation boundary) ----
// The model is asked to return memory candidates. We never trust raw output:
// it is parsed against this schema and anything invalid is dropped + logged.

export const extractedMemorySchema = z.object({
  // Whether this snippet is actually worth remembering. The model can return
  // candidates with remember=false, which we filter out (keeps recall visible
  // in logs without polluting the review queue).
  remember: z.boolean(),
  category: categorySchema,
  canonical_text: z
    .string()
    .min(3, 'too short to be a useful memory')
    .max(300, 'memory text suspiciously long'),
  source_quote: z.string().max(500),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(500),
});
export type ExtractedMemory = z.infer<typeof extractedMemorySchema>;

export const extractionResultSchema = z.object({
  // A short note from the model on whether it found anything. Useful in debug.
  candidates: z.array(extractedMemorySchema),
});
export type ExtractionResult = z.infer<typeof extractionResultSchema>;

export type ValidationIssue = { path: string; message: string };

export function formatZodIssues(err: z.ZodError): ValidationIssue[] {
  return err.issues.map((i) => ({
    path: i.path.join('.') || '(root)',
    message: i.message,
  }));
}
