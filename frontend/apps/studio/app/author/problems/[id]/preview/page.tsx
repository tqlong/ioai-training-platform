import { LearnerPreview } from '../../../../../src/components/learner-preview';
import { StudioErrorState } from '../../../../../src/components/studio-error-state';
import { loadAuthorDraftOrError } from '../../../../../src/load-author-draft';

export const dynamic = 'force-dynamic';

export default async function PreviewProblemPage({ params }: { params: { id: string } }) {
  const result = await loadAuthorDraftOrError(params.id);
  if (!result.ok) {
    return <StudioErrorState error={result.error} title="Could not load learner preview" />;
  }
  return <LearnerPreview initialDraft={result.data} />;
}
