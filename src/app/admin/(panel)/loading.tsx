/** Shown while an admin page's server data loads. */
export default function AdminLoading() {
  return (
    <div aria-busy="true" aria-live="polite" className="flex flex-col gap-5">
      <span className="sr-only">Loading…</span>
      <div className="flex flex-col gap-2">
        <div className="skeleton h-3.5 w-40 rounded-sm" />
        <div className="skeleton h-7 w-64 rounded-sm" />
        <div className="skeleton h-4 w-96 max-w-full rounded-sm" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="skeleton h-20 rounded-md" />
        ))}
      </div>
      <div className="rounded-md border border-line">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line/60 px-4 py-3 last:border-0">
            <div className="skeleton h-9 w-16 rounded-sm" />
            <div className="skeleton h-4 flex-1 rounded-sm" />
            <div className="skeleton h-4 w-24 rounded-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}
