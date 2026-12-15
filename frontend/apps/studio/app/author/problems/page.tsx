import { AuthorProblemsView } from '../../../src/components/author-problems-view';
import { StudioErrorState } from '../../../src/components/studio-error-state';
import { loadAuthorDraftListOrError } from '../../../src/load-author-draft';

export const dynamic = 'force-dynamic';

export default async function AuthorProblemsPage() {
  const result = await loadAuthorDraftListOrError();
  if (!result.ok) {
    return <StudioErrorState error={result.error} title="Could not load author problems" />;
  }
  return <AuthorProblemsView result={result.data} />;
}
