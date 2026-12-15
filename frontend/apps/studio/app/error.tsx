'use client';

import { useEffect } from 'react';

import { StudioErrorState } from '../src/components/studio-error-state';
import { serializeStudioError } from '../src/studio-error';

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <StudioErrorState
      error={serializeStudioError(error)}
      reset={reset}
      title="Studio encountered an error"
    />
  );
}
