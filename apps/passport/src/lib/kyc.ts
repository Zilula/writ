/**
 * KYC vendor interface. The MVP ships a sandbox stub whose SHAPE mirrors
 * Persona / Stripe Identity: submit applicant attributes, receive an inquiry
 * with a status. Swapping in a real vendor is implementing this interface
 * (SPEC §1, §8 upgrade path).
 */

export interface KycApplicant {
  name: string;
  country: string; // ISO-3166 alpha-2
  type: 'individual' | 'entity';
  /** Self-attested accreditation; a real vendor would verify. */
  accredited?: boolean;
  /** Sandbox control: force an outcome for demos/tests. */
  sandboxOutcome?: 'verified' | 'pending' | 'declined';
}

export interface KycResult {
  status: 'verified' | 'pending' | 'declined';
  vendor: string;
  inquiryId: string;
  accredited: boolean;
}

export interface KycVendor {
  readonly name: string;
  submit(applicant: KycApplicant): Promise<KycResult>;
}

/** Sandbox vendor: verifies unless the applicant asks for another outcome. Never touches real PII. */
export const sandboxKyc: KycVendor = {
  name: 'sandbox',
  async submit(applicant: KycApplicant): Promise<KycResult> {
    const status = applicant.sandboxOutcome ?? 'verified';
    return {
      status,
      vendor: 'sandbox',
      inquiryId: `inq_${Math.random().toString(36).slice(2, 12)}`,
      accredited: Boolean(applicant.accredited),
    };
  },
};
