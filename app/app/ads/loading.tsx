export default function MyAdsLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-live="polite">
      <div className="h-24 animate-pulse rounded-large bg-default-100" />
      <div className="h-10 animate-pulse rounded-medium bg-default-100" />
      <div className="h-72 animate-pulse rounded-large bg-default-100" />
      <p className="sr-only">Loading your advertisements…</p>
    </div>
  );
}
