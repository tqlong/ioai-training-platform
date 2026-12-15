import Link from 'next/link';

export default function AuthorProblemNotFound() {
  return (
    <section aria-labelledby="author-problem-not-found-title" className="studio-page">
      <div className="empty-state">
        <p className="eyebrow">IOAI Studio</p>
        <h1 id="author-problem-not-found-title">Problem or revision not found</h1>
        <p>
          This problem draft or revision no longer exists or could not be found.
        </p>
        <Link
          className="primary-action"
          href="/author/problems"
          style={{ display: 'inline-block', marginTop: '0.75rem', textDecoration: 'none' }}
        >
          Return to author problems
        </Link>
      </div>
    </section>
  );
}
