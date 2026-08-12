/**
 * @writhq/verify — the platform-side middleware for Writ (KYA — Know Your Agent).
 *
 * Gate any endpoint on a verified agent passport in ~10 lines. Fails CLOSED: a
 * missing header, a denied decision, an over-cap amount, or an unreachable
 * passport all block the request. Blocked callers get a `403` "KYA required"
 * block body with an onboarding link — rejected traffic becomes leads.
 *
 * Adapters ship for Hono (`requireKYA`), Express (`requireKYAExpress`), and
 * Next.js App Router (`guardKYA`), plus the framework-agnostic `evaluateRequest`
 * and the low-level `KYAClient` for `POST /v1/verify`.
 */
export * from '@passport/verify';

export type { VerifyResponse } from '@passport/core';
