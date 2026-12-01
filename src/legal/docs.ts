import terms from '../../legal/terms-of-service.md?raw';
import privacy from '../../legal/privacy-policy.md?raw';
import guidelines from '../../legal/community-guidelines.md?raw';
import refunds from '../../legal/refund-policy.md?raw';

export type LegalDocKey = 'terms' | 'privacy' | 'guidelines' | 'refunds';

export const LEGAL_DOCS: Record<LegalDocKey, { title: string; short: string; source: string }> = {
  terms: { title: 'Terms of Service', short: 'Terms', source: terms },
  privacy: { title: 'Privacy Policy', short: 'Privacy', source: privacy },
  guidelines: { title: 'Community Guidelines', short: 'Guidelines', source: guidelines },
  refunds: { title: 'Refund Policy', short: 'Refunds', source: refunds },
};

export const LEGAL_DOC_KEYS = Object.keys(LEGAL_DOCS) as LegalDocKey[];

export function isLegalDocKey(k: string | undefined): k is LegalDocKey {
  return !!k && Object.prototype.hasOwnProperty.call(LEGAL_DOCS, k);
}
