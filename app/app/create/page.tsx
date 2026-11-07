import CreateAd from '@/views/CreateAd';

export default async function CreateAdPage({
  searchParams,
}: {
  searchParams: Promise<{ standing?: string }>;
}) {
  const { standing } = await searchParams;
  return <CreateAd freeStandingId={typeof standing === 'string' ? standing : undefined} />;
}
