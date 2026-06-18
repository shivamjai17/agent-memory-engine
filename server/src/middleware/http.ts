import type { NextFunction, Request, Response } from 'express';
import { ZodError, ZodSchema } from 'zod';
import { formatZodIssues } from '../domain/schemas.js';

// Consistent API error envelope: { error: { code, message, details? } }
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (msg = 'Resource not found') => new ApiError(404, 'not_found', msg);
export const badRequest = (msg: string, details?: unknown) =>
  new ApiError(400, 'bad_request', msg, details);

/** Validate a request body against a Zod schema, attaching the parsed value. */
export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(badRequest('Invalid request body', formatZodIssues(result.error)));
    }
    (req as Request & { valid: T }).valid = result.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return next(badRequest('Invalid query params', formatZodIssues(result.error)));
    }
    (req as Request & { validQuery: T }).validQuery = result.data;
    next();
  };
}

// Centralized error handler — every thrown error becomes a consistent JSON body.
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ApiError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: 'bad_request', message: 'Validation failed', details: formatZodIssues(err) },
    });
    return;
  }
  const e = err as Error;
  // Domain errors expose a name we can map to a 4xx where it makes sense.
  if (e.name === 'MemoryNotFoundError') {
    res.status(404).json({ error: { code: 'not_found', message: e.message } });
    return;
  }
  if (e.name === 'InvalidTransitionError') {
    res.status(409).json({ error: { code: 'invalid_transition', message: e.message } });
    return;
  }
  console.error('[unhandled]', e);
  res.status(500).json({ error: { code: 'internal', message: 'Something went wrong' } });
}
