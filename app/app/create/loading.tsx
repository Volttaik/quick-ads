export default function CreateAdLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-live="polite">
      <div className="h-24 animate-pulse rounded-large bg-default-100" />
      <div className="rounded-large border border-default-200 p-5">
        <div className="mb-4 h-4 w-40 animate-pulse rounded-full bg-default-100" />
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="h-[152px] w-[178px] shrink-0 animate-pulse rounded-large bg-default-100" />
          ))}
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-4">
          <div className="h-56 animate-pulse rounded-large bg-default-100" />
          <div className="h-96 animate-pulse rounded-large bg-default-100" />
        </div>
        <div className="flex flex-col gap-4">
          <div className="h-60 animate-pulse rounded-large bg-default-100" />
          <div className="h-64 animate-pulse rounded-large bg-default-100" />
        </div>
      </div>
      <p className="sr-only">Loading the advertisement form…</p>
    </div>
  );
}
