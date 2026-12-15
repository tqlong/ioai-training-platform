import { DraftEditor } from '../../../../src/components/draft-editor';
import { StudioErrorState } from '../../../../src/components/studio-error-state';
import { loadAuthorDraftOrError } from '../../../../src/load-author-draft';

export const dynamic = 'force-dynamic';

export default async function EditProblemPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: Promise<{ revision?: string }> | { revision?: string };
}) {
  const sp = await searchParams;
  const result = await loadAuthorDraftOrError(params.id, sp?.revision);
  if (!result.ok) {
    return <StudioErrorState error={result.error} title="Could not load problem draft" />;
  }
  return <DraftEditor key={result.data.revision_id} initialDraft={result.data} />;
}
