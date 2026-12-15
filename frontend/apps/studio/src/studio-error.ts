import { ApiError } from '@ioai/api-client';

export type StudioErrorInfo = {
  name: string;
  message: string;
  code?: string;
  status?: number;
  requestId?: string;
  digest?: string;
  stack?: string;
};

export function serializeStudioError(error: unknown): StudioErrorInfo {
  if (error instanceof ApiError) {
    return {
      name: error.name,
      message: error.message,
      code: error.code,
      status: error.status,
      requestId: error.requestId,
      stack: error.stack,
    };
  }

  if (error instanceof Error) {
    const withMeta = error as Error & {
      code?: unknown;
      status?: unknown;
      requestId?: unknown;
      digest?: unknown;
    };
    const causeText =
      error.cause instanceof Error
        ? `: ${error.cause.message}`
        : typeof error.cause === 'string' && error.cause
          ? `: ${error.cause}`
          : '';
    return {
      name: error.name || 'Error',
      message: `${error.message || 'Unknown error'}${causeText}`,
      code: typeof withMeta.code === 'string' ? withMeta.code : undefined,
      status: typeof withMeta.status === 'number' ? withMeta.status : undefined,
      requestId: typeof withMeta.requestId === 'string' ? withMeta.requestId : undefined,
      digest: typeof withMeta.digest === 'string' ? withMeta.digest : undefined,
      stack: error.stack,
    };
  }

  return {
    name: 'Error',
    message: typeof error === 'string' ? error : String(error),
  };
}
