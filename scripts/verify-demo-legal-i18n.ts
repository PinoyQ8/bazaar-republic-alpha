// Location: scripts/verify-demo-legal-i18n.ts
// Deterministic verification for Global 6 Privacy Policy, Terms of Service,
// Demo Showcase, and Interactive Mainnet Test-Lab translation packs.

import assert from "node:assert/strict";
import { SUPPORTED_LOCALES, type LocaleCode } from "../lib/i18n/translations";
import {
  PRIVACY_DOCS,
  getLocalizedPrivacyDoc,
} from "../lib/i18n/legal/privacyI18n";
import {
  TERMS_DOCS,
  getLocalizedTermsDoc,
} from "../lib/i18n/legal/termsI18n";
import {
  DEMO_COPY,
  TEST_LAB_COPY,
  getLocalizedDemoCopy,
  getLocalizedTestLabCopy,
} from "../lib/i18n/demo/demoI18n";

function assertNonEmptyStrings(
  obj: Record<string, unknown>,
  label: string
): number {
  let count = 0;
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === "string") {
      assert.ok(
        value.trim().length > 0,
        `${label}.${key} must be a non-empty string`
      );
      count += 1;
    }
  }
  return count;
}

const localeCodes: LocaleCode[] = SUPPORTED_LOCALES.map((l) => l.code);
assert.equal(localeCodes.length, 6, "Expected 6 Global locales");

const enPrivacy = getLocalizedPrivacyDoc("en");
const enTerms = getLocalizedTermsDoc("en");
const enDemo = getLocalizedDemoCopy("en");
const enLab = getLocalizedTestLabCopy("en");

let privacyFieldsChecked = 0;
let termsFieldsChecked = 0;
let demoFieldsChecked = 0;
let testLabFieldsChecked = 0;

for (const locale of localeCodes) {
  // 1. Privacy Policy
  const priv = getLocalizedPrivacyDoc(locale);
  assert.ok(PRIVACY_DOCS[locale], `Missing PRIVACY_DOCS[${locale}]`);
  privacyFieldsChecked += assertNonEmptyStrings(
    priv as unknown as Record<string, unknown>,
    `PRIVACY_DOCS.${locale}`
  );
  assert.equal(
    priv.s2Bullets.length,
    4,
    `PRIVACY_DOCS.${locale}.s2Bullets must have 4 entries`
  );
  for (const [i, bullet] of priv.s2Bullets.entries()) {
    assert.ok(bullet.label.trim().length > 0, `Privacy bullet ${i} label empty`);
    assert.ok(bullet.text.trim().length > 0, `Privacy bullet ${i} text empty`);
  }
  if (locale !== "en") {
    assert.ok(
      priv.governingNote && priv.governingNote.trim().length > 0,
      `PRIVACY_DOCS.${locale} must include governingNote`
    );
    assert.notEqual(
      priv.title,
      enPrivacy.title,
      `PRIVACY_DOCS.${locale}.title should be translated`
    );
  }

  // 2. Terms of Service
  const terms = getLocalizedTermsDoc(locale);
  assert.ok(TERMS_DOCS[locale], `Missing TERMS_DOCS[${locale}]`);
  termsFieldsChecked += assertNonEmptyStrings(
    terms as unknown as Record<string, unknown>,
    `TERMS_DOCS.${locale}`
  );
  assert.equal(
    terms.s3Bullets.length,
    3,
    `TERMS_DOCS.${locale}.s3Bullets must have 3 entries`
  );
  for (const [i, bullet] of terms.s3Bullets.entries()) {
    assert.ok(bullet.trim().length > 0, `Terms bullet ${i} empty`);
  }
  if (locale !== "en") {
    assert.ok(
      terms.governingNote && terms.governingNote.trim().length > 0,
      `TERMS_DOCS.${locale} must include governingNote`
    );
    assert.notEqual(
      terms.title,
      enTerms.title,
      `TERMS_DOCS.${locale}.title should be translated`
    );
  }

  // 3. Demo Showcase
  const demo = getLocalizedDemoCopy(locale);
  assert.ok(DEMO_COPY[locale], `Missing DEMO_COPY[${locale}]`);
  demoFieldsChecked += assertNonEmptyStrings(
    demo as unknown as Record<string, unknown>,
    `DEMO_COPY.${locale}`
  );
  assert.equal(
    demo.sectors.length,
    6,
    `DEMO_COPY.${locale}.sectors must have 6 entries`
  );
  for (const [i, sector] of demo.sectors.entries()) {
    assert.ok(sector.title.trim().length > 0, `Demo sector ${i} title empty`);
    assert.ok(
      sector.subtitle.trim().length > 0,
      `Demo sector ${i} subtitle empty`
    );
  }
  if (locale !== "en") {
    assert.notEqual(
      demo.launchTestLabCta,
      enDemo.launchTestLabCta,
      `DEMO_COPY.${locale}.launchTestLabCta should be translated`
    );
  }

  // 4. Interactive Mainnet Test-Lab
  const lab = getLocalizedTestLabCopy(locale);
  assert.ok(TEST_LAB_COPY[locale], `Missing TEST_LAB_COPY[${locale}]`);
  testLabFieldsChecked += assertNonEmptyStrings(
    lab as unknown as Record<string, unknown>,
    `TEST_LAB_COPY.${locale}`
  );
  if (locale !== "en") {
    assert.notEqual(
      lab.verdictHeading,
      enLab.verdictHeading,
      `TEST_LAB_COPY.${locale}.verdictHeading should be translated`
    );
    assert.notEqual(
      lab.footerNote,
      enLab.footerNote,
      `TEST_LAB_COPY.${locale}.footerNote should be translated`
    );
  }
}

console.log(
  `[PASS] Global 6 Demo, Test-Lab, Privacy & Terms parity verified across ${localeCodes.length} locales ` +
    `(Privacy=${privacyFieldsChecked} fields, Terms=${termsFieldsChecked} fields, Demo=${demoFieldsChecked} fields + 36 sector cards, Test-Lab=${testLabFieldsChecked} fields).`
);
