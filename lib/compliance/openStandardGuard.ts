// Location: lib/compliance/openStandardGuard.ts

export const RESTRICTED_GEO_CODES = new Set([
  // EEA Nations (MiCA Corridor)
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR',
  'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK',
  'SI', 'ES', 'SE', 'IS', 'LI', 'NO',
  // Sanctioned / Restricted Jurisdictions
  'AF', 'BY', 'CD', 'CU', 'IR', 'IQ', 'LB', 'LY', 'MM', 'KP', 'RU', 'SO',
  'SS', 'SD', 'SY', 'VE', 'YE',
]);

export const RESTRICTED_CATEGORIES = new Set([
  'JEWELRY',
  'WATCHES',
  'LUXURY_GOODS',
  'PRECIOUS_METALS',
  'ADULT',
  'GAMBLING',
  'CANNABIS',
  'PHARMACEUTICALS',
  'WEAPONS',
]);

// Optional fallback map if a legacy record passes a dialing code instead of ISO-2
const DIALING_TO_ISO2: Record<string, string> = {
  '+1': 'US',
  '+63': 'PH',
  '+965': 'KW',
  '+33': 'FR',
  '+49': 'DE',
};

export interface KycComplianceInput {
  isKycAnchored?: boolean | null;
  kycCountryCode?: string | null;
  itemCategory: string;
  merchantCountry?: string | null;
}

export interface RailEligibilityDecision {
  allowOusdSettlement: boolean;
  rail: 'DUAL_OUSD_PI' | 'NATIVE_PI_ONLY';
  isKycAnchored: boolean;
  normalizedCountryCode: string | null;
  reasons: string[];
}

export function normalizeCountryCode(rawCode?: string | null): string | null {
  if (!rawCode) return null;
  const trimmed = rawCode.trim().toUpperCase();
  if (!trimmed) return null;

  if (trimmed.startsWith('+')) {
    return DIALING_TO_ISO2[trimmed] ?? null;
  }

  if (trimmed === 'USA') return 'US';
  return /^[A-Z]{2}$/.test(trimmed) ? trimmed : null;
}

export function isKycCountryPermitted(
  isKycAnchored: boolean | null | undefined,
  kycCountryCode: string | null | undefined
): { ok: boolean; normalizedCode: string | null; reason?: string } {
  if (!isKycAnchored) {
    return {
      ok: false,
      normalizedCode: normalizeCountryCode(kycCountryCode),
      reason: 'KYC_NOT_ANCHORED',
    };
  }

  const normalizedCode = normalizeCountryCode(kycCountryCode);
  if (!normalizedCode) {
    return {
      ok: false,
      normalizedCode: null,
      reason: 'INVALID_OR_MISSING_KYC_COUNTRY_CODE',
    };
  }

  if (RESTRICTED_GEO_CODES.has(normalizedCode)) {
    return {
      ok: false,
      normalizedCode,
      reason: `RESTRICTED_KYC_JURISDICTION_${normalizedCode}`,
    };
  }

  return { ok: true, normalizedCode };
}

export function validateOusdEligibility(
  merchantCountry: string,
  itemCategory: string,
  kyc?: { isKycAnchored?: boolean | null; kycCountryCode?: string | null }
): boolean {
  const normalizedMerchant = normalizeCountryCode(merchantCountry);
  const normalizedCategory = itemCategory.trim().toUpperCase();

  if (!normalizedMerchant || RESTRICTED_GEO_CODES.has(normalizedMerchant)) {
    return false;
  }
  if (RESTRICTED_CATEGORIES.has(normalizedCategory)) {
    return false;
  }

  // When KYC anchor fields are provided, enforce them as well
  if (kyc !== undefined) {
    const kycCheck = isKycCountryPermitted(kyc.isKycAnchored, kyc.kycCountryCode);
    if (!kycCheck.ok) return false;
  }

  return true;
}

export function evaluateCheckoutRailGuard(input: KycComplianceInput): RailEligibilityDecision {
  const reasons: string[] = [];
  const isKycAnchored = Boolean(input.isKycAnchored);
  const normalizedKycCountry = normalizeCountryCode(input.kycCountryCode);
  const normalizedMerchantCountry = normalizeCountryCode(input.merchantCountry);
  const normalizedCategory = input.itemCategory.trim().toUpperCase();

  const kycCheck = isKycCountryPermitted(input.isKycAnchored, input.kycCountryCode);
  if (!kycCheck.ok && kycCheck.reason) {
    reasons.push(kycCheck.reason);
  }

  if (!normalizedMerchantCountry) {
    reasons.push('MISSING_MERCHANT_COUNTRY_CODE');
  } else if (RESTRICTED_GEO_CODES.has(normalizedMerchantCountry)) {
    reasons.push(`RESTRICTED_MERCHANT_JURISDICTION_${normalizedMerchantCountry}`);
  }

  if (!normalizedCategory || RESTRICTED_CATEGORIES.has(normalizedCategory)) {
    reasons.push(`RESTRICTED_CATEGORY_${normalizedCategory || 'UNKNOWN'}`);
  }

  const allowOusdSettlement = reasons.length === 0;

  return {
    allowOusdSettlement,
    rail: allowOusdSettlement ? 'DUAL_OUSD_PI' : 'NATIVE_PI_ONLY',
    isKycAnchored,
    normalizedCountryCode: normalizedKycCountry,
    reasons,
  };
}