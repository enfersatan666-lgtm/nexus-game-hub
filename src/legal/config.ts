/**
 * Operator identity used to fill the legal documents ({{PLACEHOLDER}} tokens in /legal/*.md).
 * The values below are obvious TODOs: replace each with the real value before launch.
 * Never commit invented identities. See docs/legal-todo.md.
 */
export interface LegalConfig {
  OPERATOR_NAME: string;
  OPERATOR_ADDRESS: string;
  CONTACT_EMAIL: string;
  /** e.g. "micro-entrepreneur" / "SAS" */
  OPERATOR_STATUS: string;
  SIRET: string;
  /** e.g. "VAT not applicable, art. 293 B of the CGI" */
  VAT_NOTE: string;
  /** e.g. "French law" */
  GOVERNING_LAW: string;
}

export const TODO_PREFIX = 'TODO_';

export const LEGAL_CONFIG: LegalConfig = {
  OPERATOR_NAME: 'TODO_OPERATOR_NAME',
  OPERATOR_ADDRESS: 'TODO_OPERATOR_ADDRESS',
  CONTACT_EMAIL: 'TODO_CONTACT_EMAIL',
  OPERATOR_STATUS: 'TODO_OPERATOR_STATUS',
  SIRET: 'TODO_SIRET',
  VAT_NOTE: 'TODO_VAT_NOTE',
  GOVERNING_LAW: 'TODO_GOVERNING_LAW',
};

/** Bump when the text of any legal document changes materially. */
export const LEGAL_VERSION = '0.1.0';
/** ISO date (YYYY-MM-DD) of the last update of the legal documents. */
export const LEGAL_LAST_UPDATED = '2026-12-01';

/** True once no placeholder value is left (every field filled, none starting with TODO). */
export function isConfigured(config: LegalConfig = LEGAL_CONFIG): boolean {
  return Object.values(config).every(v => v.trim() !== '' && !v.includes(TODO_PREFIX));
}
