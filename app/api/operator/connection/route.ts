import { ApiError, errorResponse, json } from '@/lib/api';
import { requireOperator } from '@/lib/auth/operator';
import { getOperatorConnection } from '@/lib/ad-service/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireOperator();
    return json({ connection: await getOperatorConnection() });
  } catch (error) {
    return errorResponse(error);
  }
}
