import type { ErrorCode } from '@event-pass/schema/constants';

/** An error that maps to the API error shape { error: { code, message, request_id } }. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
    public readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const errors = {
  validation: (details?: unknown) => new ApiError(400, 'validation_failed', 'The request is not valid.', details),
  unauthorized: () => new ApiError(401, 'unauthorized', 'Authentication required.'),
  forbidden: (message = 'Not allowed.') => new ApiError(403, 'forbidden', message),
  notFound: (message = 'Not found.') => new ApiError(404, 'not_found', message),
};
