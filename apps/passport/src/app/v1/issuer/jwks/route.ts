import { json } from '@/lib/http';
import { getIssuanceKey } from '@/lib/issuance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Publish the passport issuance PUBLIC key so anyone can verify mandates & receipts offline. */
export async function GET() {
  const { publicJwk } = await getIssuanceKey();
  return json({ keys: [{ ...publicJwk, use: 'sig', alg: 'EdDSA' }] });
}
