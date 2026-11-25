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

  // 3. Demo Mock Identity Mapping with independent static opaque references
  const demoRegistry = {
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
    }
  };

  const demoEntry = demoRegistry[clean];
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
      resolutionUnavailableMessage: 'Persistent identity resolution is unavailable for this unregistered mock Aadhaar number. Complete screening to save offline; persistent attachments require an enrolled registry record.'
    }
  };
};

export default {
  formatAadhaarNumber,
  cleanAadhaarNumber,
  maskAadhaarNumber,
  isValidAadhaarFormat,
  verifyMockAadhaar
};
