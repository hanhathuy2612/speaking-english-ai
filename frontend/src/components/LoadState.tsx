/** Where a page's content will be: grey cards while it loads, or what went wrong and a way to try again. */
export function LoadState({ error, onRetry, cards = 2 }: { error: string; onRetry: () => void; cards?: number }) {
  if (error)
    return (
      <section className="card load-error" role="alert">
        <p>Chưa tải được trang này. {error}</p>
        <button className="btn btn-primary btn-sm" onClick={onRetry}>
          Thử lại
        </button>
      </section>
    );
  return (
    <div className="skeletons" role="status">
      <span className="sr-only">Đang tải…</span>
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="card skeleton" aria-hidden />
      ))}
    </div>
  );
}
