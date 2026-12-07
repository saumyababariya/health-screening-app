/**
 * Mock Aadhaar Verification Service for ASHA Healthcare Screening PWA.
 * 
 * IMPORTANT SECURITY NOTICE:
 * This is a frontend simulation module for prototype/development purposes.
 * NO real Aadhaar API or external service calls are made.
 * NO real identity data or Aadhaar numbers are stored or transmitted.
 */

/**
 * Formats a raw input string into spaced groups of 4 digits: XXXX XXXX XXXX
 * @param {string} value Raw input string
 * @returns {string} Formatted 12-digit string
 */
export const formatAadhaarNumber = (value) => {
  if (!value) return '';
  const digits = value.replace(/\D/g, '').slice(0, 12);
  const parts = [];
  for (let i = 0; i < digits.length; i += 4) {
    parts.push(digits.slice(i, i + 4));
  }
  return parts.join(' ');
};

/**
 * Strips non-digit characters to return clean digits only.
 * @param {string} value Input string
 * @returns {string} Digits-only string
 */
export const cleanAadhaarNumber = (value) => {
  return value ? value.replace(/\D/g, '') : '';
};

/**
 * Masks an Aadhaar number to display only the last 4 digits (e.g., XXXX XXXX 1234).
 * Never exposes the full 12-digit Aadhaar number after verification.
 * @param {string} value Aadhaar number (raw or formatted)
 * @returns {string} Masked string (e.g. XXXX XXXX 1234)
 */
export const maskAadhaarNumber = (value) => {
  const clean = cleanAadhaarNumber(value);
  if (clean.length < 4) return 'XXXX XXXX XXXX';
  const last4 = clean.slice(-4);
  return `XXXX XXXX ${last4}`;
};

/**
 * Validates whether input contains exactly 12 numerical digits.
 * @param {string} value Input string
 * @returns {boolean} True if exactly 12 digits
 */
export const isValidAadhaarFormat = (value) => {
  const clean = cleanAadhaarNumber(value);
  return clean.length === 12;
};

// Verhoeff checksum tables (format integrity check only; not proof of UIDAI identity)
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]
];

/**
 * Performs Verhoeff checksum validation on a 12-digit Aadhaar input.
 * @param {string} value Input string
 * @returns {boolean} True if 12 digits and passes Verhoeff checksum
 */
export const isValidVerhoeffAadhaar = (value) => {
  const clean = cleanAadhaarNumber(value);
  if (clean.length !== 12) return false;
  let c = 0;
  for (let i = 0; i < clean.length; i++) {
    const digit = Number(clean[clean.length - 1 - i]);
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][digit]];
  }
  return c === 0;
};

/**
 * Derives a deterministic, one-way opaque registry reference (reg_<32 hex>)
 * from a normalized 12-digit Aadhaar input without storing or transmitting raw Aadhaar.
 * @param {string} aadhaarInput Raw or formatted 12-digit Aadhaar input
 * @returns {Promise<string|null>} Opaque reg_<hex> reference or null if invalid format
 */
export const deriveOpaqueIdentityReference = async (aadhaarInput) => {
  const clean = cleanAadhaarNumber(aadhaarInput);
  if (!isValidAadhaarFormat(clean) || clean === '000000000000') {
    return null;
  }
  const inputBytes = new TextEncoder().encode(`asha-healthscreen-aadhaar-ref-v1:${clean}`);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', inputBytes);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `reg_${hex.slice(0, 32)}`;
  }
  // Fallback deterministic FNV-1a 128-bit-style expansion if SubtleCrypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < inputBytes.length; i++) {
    h1 ^= inputBytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= inputBytes[i] + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const seg = (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).repeat(2);
  return `reg_${seg.slice(0, 32)}`;
};

/**
 * Centralized synthetic Mock/Demo Aadhaar Demographic Registry.
 * Strictly synthetic test data only — not connected to UIDAI.
 */
export const DEMO_AADHAAR_REGISTRY = {
  '123456781364': {
    mockRegistryRef: 'reg_b0428efde90a418aa32feff86db2420d',
    legacyPatientId: 'P-1364',
    name: 'Test Patient Week7',
    age: 45,
    gender: 'female'
  },
  '123456789012': {
    mockRegistryRef: 'reg_6eb82ce544334597aee97094f36d4546',
    legacyPatientId: 'P-1001',
    name: 'Demo Patient',
    age: 45,
    gender: 'female'
  },
  '999988887777': {
    mockRegistryRef: 'reg_841c709bbb1d4257b27d8641fac926fa',
    legacyPatientId: 'P-1044',
    name: 'Sunita Sharma',
    age: 52,
    gender: 'female'
  },
  '111122223333': {
    mockRegistryRef: 'reg_b65914b5eb074555a1bfd14b0514fdfd',
    legacyPatientId: 'P-1081',
    name: 'Ramesh Kumar',
    age: 38,
    gender: 'male'
  },
  '222233334444': {
    mockRegistryRef: 'reg_222233334444a1b2c3d4e5f600000001',
    legacyPatientId: 'P-DEMO-0005',
    name: 'Anita Verma',
    age: 41,
    gender: 'female'
  },
  '333344445555': {
    mockRegistryRef: 'reg_333344445555a1b2c3d4e5f600000002',
    legacyPatientId: 'P-DEMO-0006',
    name: 'Suresh Yadav',
    age: 57,
    gender: 'male'
  },
  '444455556666': {
    mockRegistryRef: 'reg_444455556666a1b2c3d4e5f600000003',
    legacyPatientId: 'P-DEMO-0007',
    name: 'Kavita Nair',
    age: 34,
    gender: 'female'
  },
  '555566667777': {
    mockRegistryRef: 'reg_555566667777a1b2c3d4e5f600000004',
    legacyPatientId: 'P-DEMO-0008',
    name: 'Mohanlal Joshi',
    age: 63,
    gender: 'male'
  },
  '666677778888': {
    mockRegistryRef: 'reg_666677778888a1b2c3d4e5f600000005',
    legacyPatientId: 'P-DEMO-0009',
    name: 'Priya Deshmukh',
    age: 29,
    gender: 'female'
  },
  '777788889999': {
    mockRegistryRef: 'reg_777788889999a1b2c3d4e5f600000006',
    legacyPatientId: 'P-DEMO-0010',
    name: 'Arjun Singh',
    age: 14,
    gender: 'male'
  },
  '112233445566': {
    mockRegistryRef: 'reg_112233445566a1b2c3d4e5f600000007',
    legacyPatientId: 'P-DEMO-0011',
    name: 'Meena Kumari',
    age: 49,
    gender: 'female'
  },
  '987654321012': {
    mockRegistryRef: 'reg_987654321012a1b2c3d4e5f600000008',
    legacyPatientId: 'P-DEMO-0012',
    name: 'Vikram Rathore',
    age: 44,
    gender: 'male'
  },
  '111111111111': {
    mockRegistryRef: 'reg_111111111111a1b2c3d4e5f600000009',
    legacyPatientId: 'P-DEMO-0013',
    name: 'Geeta Devi',
    age: 56,
    gender: 'female'
  },
  '222222222222': {
    mockRegistryRef: 'reg_222222222222a1b2c3d4e5f600000010',
    legacyPatientId: 'P-DEMO-0014',
    name: 'Harish Chauhan',
    age: 61,
    gender: 'male'
  },
  '333333333333': {
    mockRegistryRef: 'reg_333333333333a1b2c3d4e5f600000011',
    legacyPatientId: 'P-DEMO-0015',
    name: 'Rekha Mehta',
    age: 39,
    gender: 'female'
  },
  '444444444444': {
    mockRegistryRef: 'reg_444444444444a1b2c3d4e5f600000012',
    legacyPatientId: 'P-DEMO-0016',
    name: 'Prakash Kulkarni',
    age: 51,
    gender: 'male'
  },
  '555555555555': {
    mockRegistryRef: 'reg_555555555555a1b2c3d4e5f600000013',
    legacyPatientId: 'P-DEMO-0017',
    name: 'Neha Bansal',
    age: 27,
    gender: 'female'
  },
  '666666666666': {
    mockRegistryRef: 'reg_666666666666a1b2c3d4e5f600000014',
    legacyPatientId: 'P-DEMO-0018',
    name: 'Rajeshwari Iyer',
    age: 66,
    gender: 'female'
  },
  '777777777777': {
    mockRegistryRef: 'reg_777777777777a1b2c3d4e5f600000015',
    legacyPatientId: 'P-DEMO-0019',
    name: 'Manoj Tiwari',
    age: 42,
    gender: 'male'
  },
  '888888888888': {
    mockRegistryRef: 'reg_888888888888a1b2c3d4e5f600000016',
    legacyPatientId: 'P-DEMO-0020',
    name: 'Savita Solanki',
    age: 35,
    gender: 'female'
  },
  '999999999999': {
    mockRegistryRef: 'reg_999999999999a1b2c3d4e5f600000017',
    legacyPatientId: 'P-DEMO-0021',
    name: 'Dinesh Parmar',
    age: 59,
    gender: 'male'
  },
  '123412341234': {
    mockRegistryRef: 'reg_123412341234a1b2c3d4e5f600000018',
    legacyPatientId: 'P-DEMO-0022',
    name: 'Deepak Patel',
    age: 46,
    gender: 'male'
  },
  '100020003000': {
    mockRegistryRef: 'reg_100020003000a1b2c3d4e5f600000019',
    legacyPatientId: 'P-DEMO-0023',
    name: 'Kamla Chauhan',
    age: 54,
    gender: 'female'
  },
  '200030004000': {
    mockRegistryRef: 'reg_200030004000a1b2c3d4e5f600000020',
    legacyPatientId: 'P-DEMO-0024',
    name: 'Ritu Sharma',
    age: 11,
    gender: 'female'
  }
};

/**
 * Simulates a mock Aadhaar identity verification lookup.
 * 
 * Configured Demo Aadhaar Values for Testing:
 * - "123456789012" (or "1234 5678 9012") -> Demo Patient, Age 45, Female
 * - "999988887777" (or "9999 8888 7777") -> Sunita Sharma, Age 52, Female
 * - "111122223333" (or "1111 2222 3333") -> Ramesh Kumar, Age 38, Male
 * - "000000000000" (or "0000 0000 0000") -> Triggers Mock Lookup Failure
 * - Any other valid 12-digit Aadhaar      -> Demo Patient, Age 45, Female
 * 
 * @param {string} aadhaarInput Raw or formatted Aadhaar input
 * @returns {Promise<{success: boolean, data?: Object, message?: string, errorType?: string}>}
 */
export const verifyMockAadhaar = async (aadhaarInput) => {
  const clean = cleanAadhaarNumber(aadhaarInput);

  // 1. Format Validation Check (must be 12 digits)
  if (!isValidAadhaarFormat(clean)) {
    return {
      success: false,
      errorType: 'INVALID_FORMAT',
      message: 'Please enter a valid 12-digit Aadhaar number.'
    };
  }

  // Simulate network lookup latency (600ms)
  await new Promise((resolve) => setTimeout(resolve, 600));

  // 2. Simulated Lookup Failure Case (000000000000)
  if (clean === '000000000000') {
    return {
      success: false,
      errorType: 'LOOKUP_FAILED',
      message: 'Unable to verify identity. Please check the Aadhaar number or continue according to the approved verification procedure.'
    };
  }

  // 3. Centralized Demo Mock Identity Mapping with independent static opaque references
  const demoEntry = DEMO_AADHAAR_REGISTRY[clean];
  if (demoEntry) {
    return {
      success: true,
      data: {
        mockRegistryRef: demoEntry.mockRegistryRef,
        patientId: demoEntry.legacyPatientId,
        legacyPatientId: demoEntry.legacyPatientId,
        patientName: demoEntry.name,
        age: demoEntry.age,
        gender: demoEntry.gender,
        maskedAadhaar: maskAadhaarNumber(clean),
        isRegisteredDemo: true
      }
    };
  }

  // Unregistered mock Aadhaar inputs: Demographic auto-fill is preserved for prototype testing,
  // but no Aadhaar-derived candidate IDs are generated, and persistent identity resolution is flagged as unavailable.
  return {
    success: true,
    data: {
      mockRegistryRef: null,
      legacyPatientId: null,
      patientName: 'Demo Patient',
      age: 45,
      gender: 'female',
      maskedAadhaar: maskAadhaarNumber(clean),
      isRegisteredDemo: false,
      verhoeffValid: isValidVerhoeffAadhaar(clean),
      resolutionUnavailableMessage: 'Persistent identity resolution is unavailable for this unregistered mock Aadhaar number. Complete screening to save offline; persistent attachments require an enrolled registry record.'
    }
  };
};

export default {
  formatAadhaarNumber,
  cleanAadhaarNumber,
  maskAadhaarNumber,
  isValidAadhaarFormat,
  isValidVerhoeffAadhaar,
  deriveOpaqueIdentityReference,
  verifyMockAadhaar
};
