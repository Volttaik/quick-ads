/**
 * Route-level loading UI for the signed-in area. Next swaps this for the page
 * as soon as the segment is ready, so a slow navigation always shows progress
 * instead of an empty <main>.
 */
export default function DashboardLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-live="polite">
      <div className="h-24 animate-pulse rounded-large bg-default-100" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-20 animate-pulse rounded-large bg-default-100" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-large bg-default-100" />
      <p className="sr-only">Loading page…</p>
    </div>
  );
}
