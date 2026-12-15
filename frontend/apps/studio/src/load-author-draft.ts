import { notFound } from 'next/navigation';

import { ApiError, type AuthorDraft, type AuthorDraftList } from '@ioai/api-client';

import { studioApi } from './api';
import { serializeStudioError, type StudioErrorInfo } from './studio-error';

export type LoadResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: StudioErrorInfo };

export async function loadAuthorDraftOrError(
  problemId: string,
  revisionId?: string,
): Promise<LoadResult<AuthorDraft>> {
  let draft: AuthorDraft;
  try {
    draft = revisionId
      ? await studioApi.getAuthorRevision(revisionId)
      : await studioApi.getAuthorDraft(problemId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }
    return { ok: false, error: serializeStudioError(error) };
  }
  if (revisionId && draft.problem_id !== problemId) {
    notFound();
  }
  return { ok: true, data: draft };
}

export async function loadAuthorDraftListOrError(): Promise<LoadResult<AuthorDraftList>> {
  try {
    const drafts = await studioApi.listAuthorDrafts();
    return { ok: true, data: drafts };
  } catch (error) {
    return { ok: false, error: serializeStudioError(error) };
  }
}
