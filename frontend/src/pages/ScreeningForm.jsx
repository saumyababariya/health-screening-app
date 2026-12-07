import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { 
  User, 
  Activity, 
  Scale, 
  HeartPulse, 
  History, 
  Stethoscope, 
  FileText, 
  ArrowLeft, 
  ArrowRight,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Search,
  Loader2,
  FileClock,
  ChevronDown,
  ChevronUp,
  Info,
  Mic,
  Sparkles,
  Paperclip,
  RefreshCw
} from 'lucide-react';
import PatientAttachments from '../components/PatientAttachments';
import { saveOfflinePatient, getScreeningById } from '../services/storage';
import { notifySyncQueueUpdated } from '../services/syncService.js';
import { 
  formatAadhaarNumber, 
  cleanAadhaarNumber, 
  verifyMockAadhaar,
  deriveOpaqueIdentityReference
} from '../services/aadhaar';
import { 
  getPatientHistory, 
  addPatientVisit,
  linkPatientId
} from '../services/patientHistory';
import { evaluateEdgeRisk } from '../services/edgeScorer.js';
import { syncPendingScreenings, getStoredPatientIdMap, saveStoredPatientIdMap } from '../services/syncService.js';
import { isAuthenticated, getAuthToken } from '../services/auth.js';
import { getPatient, resolvePatient, lookupPatientByReference } from '../services/api.js';
import './ScreeningForm.css';

const ScreeningForm = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const prefill = location.state?.prefill || null;
  const isVoiceAssisted = Boolean(prefill);

  const [formData, setFormData] = useState(() => {
    const base = {
      patient_id: '',
      patientName: '',
      age: '',
      gender: '',
      tobacco_type: '',
      tobacco_usage_history: '',
      tobacco_other_type: '',
      alcohol_type: '',
      alcohol_usage_history: '',
      alcohol_other_type: '',
      smoking_history: '',
      alcohol_use: '',
      physical_activity: '',
      height: '',
      weight: '',
      bmi: '',
      waist_circumference: '',
      systolic_bp: '',
      diastolic_bp: '',
      blood_glucose: '',
      family_history_diabetes: '',
      family_history_hypertension: '',
      family_history_heart_disease: '',
      prev_diabetes: '',
      prev_hypertension: '',
      prev_cvd: '',
      on_bp_medication: '',
      symptoms: [],
      notes: ''
    };

    if (prefill) {
      if (prefill.patient_id) base.patient_id = prefill.patient_id;
      if (prefill.age !== undefined && prefill.age !== null && prefill.age !== '') base.age = prefill.age;
      if (prefill.gender) base.gender = prefill.gender.toLowerCase();
      if (prefill.smoking_history) {
        base.smoking_history = prefill.smoking_history.toLowerCase();
        base.tobacco_usage_history = prefill.smoking_history.toLowerCase();
      }
      if (prefill.alcohol_use) {
        base.alcohol_use = prefill.alcohol_use.toLowerCase();
        base.alcohol_usage_history = prefill.alcohol_use.toLowerCase();
      }
      if (prefill.physical_activity) base.physical_activity = prefill.physical_activity.toLowerCase();
      if (prefill.height) base.height = prefill.height;
      if (prefill.weight) base.weight = prefill.weight;
      if (prefill.height && prefill.weight) {
        const hm = Number(prefill.height) / 100;
        const wm = Number(prefill.weight);
        if (hm > 0 && wm > 0) base.bmi = (wm / (hm * hm)).toFixed(2);
      } else if (prefill.bmi) {
        base.bmi = prefill.bmi;
      }
      if (prefill.waist_circumference) base.waist_circumference = prefill.waist_circumference;
      if (prefill.systolic_bp) base.systolic_bp = prefill.systolic_bp;
      if (prefill.diastolic_bp) base.diastolic_bp = prefill.diastolic_bp;
      if (prefill.blood_glucose) base.blood_glucose = prefill.blood_glucose;
      if (prefill.family_history_diabetes) base.family_history_diabetes = prefill.family_history_diabetes.toLowerCase();
      if (prefill.family_history_hypertension) base.family_history_hypertension = prefill.family_history_hypertension.toLowerCase();
      if (prefill.family_history_heart_disease) base.family_history_heart_disease = prefill.family_history_heart_disease.toLowerCase();
      if (prefill.prev_diabetes) base.prev_diabetes = prefill.prev_diabetes.toLowerCase();
      if (prefill.prev_hypertension) base.prev_hypertension = prefill.prev_hypertension.toLowerCase();
      if (prefill.prev_cvd) base.prev_cvd = prefill.prev_cvd.toLowerCase();
      if (prefill.on_bp_medication) base.on_bp_medication = prefill.on_bp_medication.toLowerCase();
      if (prefill.symptoms) {
        base.symptoms = Array.isArray(prefill.symptoms) ? prefill.symptoms : [prefill.symptoms];
      }
      if (prefill.notes) base.notes = prefill.notes;
    }

    return base;
  });

  const [aadhaarInput, setAadhaarInput] = useState('');
  const [aadhaarStatus, setAadhaarStatus] = useState('initial'); // 'initial' | 'loading' | 'success' | 'invalid' | 'failure'
  const [aadhaarError, setAadhaarError] = useState('');
  const [verifiedMaskedAadhaar, setVerifiedMaskedAadhaar] = useState('');
  const [patientHistory, setPatientHistory] = useState([]);
  const [expandedVisitId, setExpandedVisitId] = useState(null);

  // Patient backend registration state for safe Layer 1 attachments access
  // status: 'idle' | 'checking' | 'registered' | 'unregistered' | 'error'
  const [patientRegistrationState, setPatientRegistrationState] = useState({
    status: 'idle',
    serverPatientId: null,
    message: ''
  });
  const [isRegisteringPatient, setIsRegisteringPatient] = useState(false);
  const [activeMockRegistryRef, setActiveMockRegistryRef] = useState(null);
  const [isNewPatientEntry, setIsNewPatientEntry] = useState(false);
  const lastLookedUpAadhaarRef = useRef('');

  const PATIENT_DEMO_CACHE_KEY = 'health_screening_patient_demographics_cache';
  const cachePatientDemographics = (ref, patientObj) => {
    if (!ref || !patientObj?.patient_id) return;
    try {
      const raw = localStorage.getItem(PATIENT_DEMO_CACHE_KEY);
      const cache = raw ? JSON.parse(raw) : {};
      cache[ref] = {
        patient_id: patientObj.patient_id,
        name: patientObj.name || patientObj.patientName || 'Patient',
        age: patientObj.age != null ? Number(patientObj.age) : null,
        gender: patientObj.gender || 'female'
      };
      localStorage.setItem(PATIENT_DEMO_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // Non-fatal
    }
  };

  const getCachedPatientDemographics = (ref) => {
    if (!ref) return null;
    try {
      const raw = localStorage.getItem(PATIENT_DEMO_CACHE_KEY);
      const cache = raw ? JSON.parse(raw) : {};
      return cache[ref] || null;
    } catch {
      return null;
    }
  };

  // Helper to resolve or register patient idempotently using opaque mockRegistryRef
  const resolveOrRegisterPatient = async (registryRef, candidateData) => {
    if (!registryRef) {
      return {
        success: false,
        isUnregisteredDemo: true,
        message: candidateData.resolutionUnavailableMessage || 'Persistent identity resolution is unavailable for this unregistered mock Aadhaar number. Complete screening to save offline; attachments require a registered identity.'
      };
    }

    const token = getAuthToken();
    const storedMap = getStoredPatientIdMap();

    // 1. Check local cache by registryRef (opaque key, NOT Aadhaar-derived)
    if (storedMap.has(registryRef)) {
      const cachedId = storedMap.get(registryRef);
      if (token && typeof navigator !== 'undefined' && navigator.onLine) {
        try {
          const verified = await getPatient(cachedId, token);
          if (verified && verified.patient_id) {
            return { success: true, serverPatientId: verified.patient_id };
          }
        } catch (e) {
          if (e.status !== 404) {
            return { success: true, serverPatientId: cachedId };
          }
          // If 404, stored mapping is stale; remove and proceed to resolve
          storedMap.delete(registryRef);
          saveStoredPatientIdMap(storedMap);
        }
      } else {
        return { success: true, serverPatientId: cachedId };
      }
    }

    // 2. Resolve or register patient on backend via POST /api/patients/resolve
    if (token && typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const resolved = await resolvePatient({
          identity_reference: registryRef,
          name: candidateData.patientName,
          age: Number(candidateData.age),
          gender: candidateData.gender
        }, token);

        if (resolved && resolved.patient_id) {
          storedMap.set(registryRef, resolved.patient_id);
          saveStoredPatientIdMap(storedMap);
          if (candidateData.legacyPatientId) {
            linkPatientId(candidateData.legacyPatientId, resolved.patient_id);
          }
          return { success: true, serverPatientId: resolved.patient_id };
        }
      } catch (err) {
        console.error('[ScreeningForm] Failed to resolve patient on server:', err);
        return {
          success: false,
          error: err.message || 'Server error resolving patient identity.',
          canRetry: true
        };
      }
    }

    // 3. Offline mode or unauthenticated
    return {
      success: false,
      isOffline: true,
      message: 'Patient identity could not be verified online. Complete screening to save offline; attachments will be available after synchronization.'
    };
  };

  const [errors, setErrors] = useState({});
  const [submitStatus, setSubmitStatus] = useState(null); // 'success' | 'underage_referral' | 'error' | null

  const calculateBmi = (h, w) => {
    const heightNum = Number(h);
    const weightNum = Number(w);
    if (!h || !w || isNaN(heightNum) || isNaN(weightNum) || heightNum <= 0 || weightNum <= 0) {
      return '';
    }
    const heightMeters = heightNum / 100;
    const bmiVal = weightNum / (heightMeters * heightMeters);
    return bmiVal.toFixed(2);
  };

  const handleAadhaarChange = (e) => {
    const rawVal = e.target.value;
    const formatted = formatAadhaarNumber(rawVal);
    setAadhaarInput(formatted);
    if (cleanAadhaarNumber(formatted).length < 12) {
      lastLookedUpAadhaarRef.current = '';
    }
    if (aadhaarError) setAadhaarError('');
    if (errors.aadhaar) setErrors(prev => ({ ...prev, aadhaar: null }));
    if (aadhaarStatus === 'invalid' || aadhaarStatus === 'failure') {
      setAadhaarStatus('initial');
    }
  };

  const handleVerifyAadhaar = useCallback(async (e, overrideInput = null) => {
    if (e) e.preventDefault();
    const targetInput = overrideInput !== null ? overrideInput : aadhaarInput;
    const clean = cleanAadhaarNumber(targetInput);

    // Validate 12-digit requirement before mock lookup
    if (clean.length !== 12) {
      setAadhaarStatus('invalid');
      setAadhaarError('Please enter a valid 12-digit Aadhaar number.');
      return;
    }

    lastLookedUpAadhaarRef.current = clean;
    setAadhaarStatus('loading');
    setAadhaarError('');

    try {
      const response = await verifyMockAadhaar(targetInput);
      if (response.success) {
        setAadhaarStatus('success');
        setVerifiedMaskedAadhaar(response.data.maskedAadhaar);

        const isDemoMatch = Boolean(response.data.isRegisteredDemo && response.data.mockRegistryRef);
        const derivedRef = isDemoMatch
          ? response.data.mockRegistryRef
          : await deriveOpaqueIdentityReference(clean);
        const legacyId = response.data.legacyPatientId || null;
        setActiveMockRegistryRef(derivedRef);

        if (isDemoMatch) {
          setIsNewPatientEntry(false);
          const candidateData = {
            patientName: response.data.patientName,
            age: response.data.age.toString(),
            gender: response.data.gender,
            legacyPatientId: legacyId,
            resolutionUnavailableMessage: response.data.resolutionUnavailableMessage
          };

          setFormData(prev => ({
            ...prev,
            patient_id: legacyId || '',
            patientName: candidateData.patientName,
            age: candidateData.age,
            gender: candidateData.gender
          }));

          // Retrieve existing screening history for this patient if known
          const history = legacyId ? getPatientHistory(legacyId) : [];
          setPatientHistory(history);

          setErrors(prev => ({ ...prev, aadhaar: null, age: null, gender: null, patientName: null }));

          // Resolve or register patient on backend for safe attachment operations
          setPatientRegistrationState({ status: 'checking', serverPatientId: null, message: 'Verifying patient registration on server...' });
          const regResult = await resolveOrRegisterPatient(derivedRef, candidateData);
          if (regResult.success) {
            cachePatientDemographics(derivedRef, {
              patient_id: regResult.serverPatientId,
              name: candidateData.patientName,
              age: candidateData.age,
              gender: candidateData.gender
            });
            setPatientRegistrationState({
              status: 'registered',
              serverPatientId: regResult.serverPatientId,
              message: 'Existing patient identified (Mock/Demo Registry).'
            });
            setFormData(prev => ({ ...prev, patient_id: regResult.serverPatientId }));
            if (legacyId && legacyId !== regResult.serverPatientId) {
              const serverHistory = getPatientHistory(regResult.serverPatientId);
              if (serverHistory && serverHistory.length > 0) {
                setPatientHistory(serverHistory);
              }
            }
          } else if (regResult.isOffline) {
            setPatientRegistrationState({
              status: 'unregistered',
              serverPatientId: null,
              message: 'Offline mode: demo patient details loaded locally (not live-verified). Screening will sync automatically when online.'
            });
          } else {
            setPatientRegistrationState({
              status: 'error',
              serverPatientId: null,
              message: regResult.error || 'Patient registration could not be completed. Attachments are temporarily unavailable.'
            });
          }
        } else {
          // Non-demo Aadhaar: lookup existing patient on backend or local cache without creating a duplicate
          const token = getAuthToken();
          const storedMap = getStoredPatientIdMap();
          const cachedPid = derivedRef ? storedMap.get(derivedRef) : null;
          const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;

          if (derivedRef && token && isOnlineNow) {
            try {
              const existing = await lookupPatientByReference(derivedRef, token);
              if (existing && existing.patient_id) {
                storedMap.set(derivedRef, existing.patient_id);
                saveStoredPatientIdMap(storedMap);
                cachePatientDemographics(derivedRef, existing);
                setIsNewPatientEntry(false);
                setFormData(prev => ({
                  ...prev,
                  patient_id: existing.patient_id,
                  patientName: existing.name || prev.patientName || 'Patient',
                  age: existing.age != null ? String(existing.age) : prev.age,
                  gender: existing.gender || prev.gender
                }));
                setPatientHistory(getPatientHistory(existing.patient_id));
                setPatientRegistrationState({
                  status: 'registered',
                  serverPatientId: existing.patient_id,
                  message: 'Existing registered patient identified and details retrieved.'
                });
                setErrors(prev => ({ ...prev, aadhaar: null, age: null, gender: null, patientName: null }));
                return;
              }
            } catch (lookupErr) {
              if (lookupErr.status === 404 && cachedPid) {
                storedMap.delete(derivedRef);
                saveStoredPatientIdMap(storedMap);
              }
            }
          } else if (cachedPid) {
            const cachedDemo = getCachedPatientDemographics(derivedRef);
            setIsNewPatientEntry(false);
            setFormData(prev => ({
              ...prev,
              patient_id: cachedPid,
              patientName: cachedDemo?.name || prev.patientName || 'Patient',
              age: cachedDemo?.age != null ? String(cachedDemo.age) : (prev.age || '45'),
              gender: cachedDemo?.gender || prev.gender || 'female'
            }));
            setPatientHistory(getPatientHistory(cachedPid));
            setPatientRegistrationState({
              status: 'registered',
              serverPatientId: cachedPid,
              message: 'Existing patient loaded from local cache (Offline — not live-verified).'
            });
            setErrors(prev => ({ ...prev, aadhaar: null, age: null, gender: null, patientName: null }));
            return;
          }

          let existingProv = null;
          try {
            const rawProv = localStorage.getItem('health_screening_provisional_patients');
            const provMap = rawProv ? JSON.parse(rawProv) : {};
            if (derivedRef && provMap[derivedRef]) {
              existingProv = provMap[derivedRef];
            }
          } catch {
            // Ignore localStorage parse error
          }

          setIsNewPatientEntry(true);
          setFormData(prev => ({
            ...prev,
            patient_id: '',
            patientName: existingProv?.name || '',
            age: existingProv?.age != null ? String(existingProv.age) : (prev.age || ''),
            gender: existingProv?.gender || prev.gender || ''
          }));
          setPatientHistory([]);
          setErrors(prev => ({ ...prev, aadhaar: null }));
          setPatientRegistrationState({
            status: existingProv ? 'provisional' : 'unregistered',
            serverPatientId: null,
            provisionalPatientId: existingProv?.provisional_patient_id || null,
            message: existingProv
              ? `Provisional patient (${existingProv.provisional_patient_id}) loaded from local storage. ${isOnlineNow ? 'Click Register Patient & Continue or submit to complete backend registration.' : 'Will register automatically when online.'}`
              : (isOnlineNow
                ? 'Patient not found in the demo registry. Enter patient demographics below to register a new patient.'
                : 'Patient not found in the demo registry (Offline). Enter demographics below to save a provisional patient locally.')
          });
        }
      } else {
        if (response.errorType === 'INVALID_FORMAT') {
          setAadhaarStatus('invalid');
        } else {
          setAadhaarStatus('failure');
        }
        setAadhaarError(response.message);
      }
    } catch {
      setAadhaarStatus('failure');
      setAadhaarError('Unable to verify identity. Please check the Aadhaar number or continue according to the approved verification procedure.');
    }
  }, [aadhaarInput]);

  // Automatic debounced lookup as soon as 12 digits are entered (prevents duplicate lookups while typing)
  useEffect(() => {
    const clean = cleanAadhaarNumber(aadhaarInput);
    if (clean.length !== 12 || aadhaarStatus === 'success' || aadhaarStatus === 'loading') {
      return;
    }
    if (lastLookedUpAadhaarRef.current === clean) {
      return;
    }
    const timer = setTimeout(() => {
      handleVerifyAadhaar(null, aadhaarInput);
    }, 350);
    return () => clearTimeout(timer);
  }, [aadhaarInput, aadhaarStatus, handleVerifyAadhaar]);

  const handleCompleteNewPatientRegistration = async () => {
    const errs = {};
    if (!formData.patientName || !formData.patientName.trim()) {
      errs.patientName = 'Patient name is required for registration.';
    }
    const ageNum = Number(formData.age);
    if (!formData.age || Number.isNaN(ageNum) || ageNum <= 0 || ageNum > 120) {
      errs.age = 'Please enter a valid age between 1 and 120 years.';
    }
    if (!formData.gender) {
      errs.gender = 'Please select gender.';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(prev => ({ ...prev, ...errs }));
      return;
    }
    if (!activeMockRegistryRef) return;

    const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (isOnlineNow && isAuthenticated()) {
      setIsRegisteringPatient(true);
      setPatientRegistrationState({ status: 'checking', serverPatientId: null, message: 'Registering patient on server...' });
      const regResult = await resolveOrRegisterPatient(activeMockRegistryRef, {
        patientName: formData.patientName.trim(),
        age: ageNum,
        gender: formData.gender
      });
      setIsRegisteringPatient(false);
      if (regResult.success && regResult.serverPatientId) {
        cachePatientDemographics(activeMockRegistryRef, {
          patient_id: regResult.serverPatientId,
          name: formData.patientName.trim(),
          age: ageNum,
          gender: formData.gender
        });
        setIsNewPatientEntry(false);
        setPatientRegistrationState({
          status: 'registered',
          serverPatientId: regResult.serverPatientId,
          message: ''
        });
        setFormData(prev => ({ ...prev, patient_id: regResult.serverPatientId }));
        return;
      }
      setPatientRegistrationState({
        status: 'error',
        serverPatientId: null,
        message: regResult.error || 'Could not register patient on server. You can retry or continue offline.'
      });
      return;
    }

    // Offline provisional registration (no raw Aadhaar stored)
    const provisionalId = `prov_${activeMockRegistryRef.slice(4, 16)}`;
    try {
      const rawProv = localStorage.getItem('health_screening_provisional_patients');
      const provMap = rawProv ? JSON.parse(rawProv) : {};
      provMap[activeMockRegistryRef] = {
        provisional_patient_id: provisionalId,
        identity_reference: activeMockRegistryRef,
        name: formData.patientName.trim(),
        age: ageNum,
        gender: formData.gender,
        created_at: new Date().toISOString()
      };
      localStorage.setItem('health_screening_provisional_patients', JSON.stringify(provMap));
    } catch {
      // Non-fatal if localStorage quota exceeded
    }
    setPatientRegistrationState({
      status: 'provisional',
      serverPatientId: null,
      provisionalPatientId: provisionalId,
      message: `Provisional patient (${provisionalId}) saved locally. Will register and sync automatically when online.`
    });
  };

  const handleRetryRegistration = async () => {
    if (!formData.patientName || !activeMockRegistryRef) return;
    setIsRegisteringPatient(true);
    const candidateData = {
      patientName: formData.patientName,
      age: formData.age,
      gender: formData.gender
    };

    setPatientRegistrationState({ status: 'checking', serverPatientId: null, message: 'Retrying registration...' });
    const regResult = await resolveOrRegisterPatient(activeMockRegistryRef, candidateData);
    if (regResult.success) {
      setPatientRegistrationState({
        status: 'registered',
        serverPatientId: regResult.serverPatientId,
        message: ''
      });
      setFormData(prev => ({ ...prev, patient_id: regResult.serverPatientId }));
    } else {
      setPatientRegistrationState({
        status: 'error',
        serverPatientId: null,
        message: regResult.error || 'Registration retry failed. Attachments are temporarily unavailable.'
      });
    }
    setIsRegisteringPatient(false);
  };

  const handleResetAadhaar = () => {
    lastLookedUpAadhaarRef.current = '';
    setAadhaarInput('');
    setAadhaarStatus('initial');
    setAadhaarError('');
    setVerifiedMaskedAadhaar('');
    setPatientHistory([]);
    setExpandedVisitId(null);
    setActiveMockRegistryRef(null);
    setIsNewPatientEntry(false);
    setPatientRegistrationState({ status: 'idle', serverPatientId: null, message: '' });
    setFormData(prev => ({
      ...prev,
      patient_id: '',
      patientName: '',
      age: '',
      gender: ''
    }));
  };

  const toggleVisitExpand = (id) => {
    setExpandedVisitId(prev => (prev === id ? null : id));
  };

  const renderRiskBadge = (level) => {
    if (level === 'High') return <span className="badge-risk badge-high">High</span>;
    if (level === 'Medium') return <span className="badge-risk badge-medium">Medium</span>;
    return <span className="badge-risk badge-low">Low</span>;
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => {
      const nextData = { ...prev, [name]: value };
      if (name === 'height' || name === 'weight') {
        nextData.bmi = calculateBmi(nextData.height, nextData.weight);
      }
      if (name === 'tobacco_usage_history') {
        nextData.smoking_history = value;
        if (value === 'never' || value === 'no_info') {
          nextData.tobacco_type = '';
          nextData.tobacco_other_type = '';
        }
      }
      if (name === 'tobacco_type') {
        if (value.toLowerCase() !== 'other') {
          nextData.tobacco_other_type = '';
        }
      }
      if (name === 'alcohol_usage_history') {
        nextData.alcohol_use = value;
        if (value === 'never' || value === 'no_info') {
          nextData.alcohol_type = '';
          nextData.alcohol_other_type = '';
        }
      }
      if (name === 'alcohol_type') {
        if (value.toLowerCase() !== 'other') {
          nextData.alcohol_other_type = '';
        }
      }
      return nextData;
    });
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: null }));
    }
    if (name === 'tobacco_usage_history' && (value === 'never' || value === 'no_info')) {
      setErrors(prev => ({ ...prev, tobacco_type: null, tobacco_other_type: null }));
    }
    if (name === 'tobacco_type' && value.toLowerCase() !== 'other') {
      setErrors(prev => ({ ...prev, tobacco_other_type: null }));
    }
    if (name === 'alcohol_usage_history' && (value === 'never' || value === 'no_info')) {
      setErrors(prev => ({ ...prev, alcohol_type: null, alcohol_other_type: null }));
    }
    if (name === 'alcohol_type' && value.toLowerCase() !== 'other') {
      setErrors(prev => ({ ...prev, alcohol_other_type: null }));
    }
  };

  const handleSymptomChange = (e) => {
    const { value, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      symptoms: checked 
        ? [...prev.symptoms, value]
        : prev.symptoms.filter(item => item !== value)
    }));
  };

  const validate = () => {
    const newErrors = {};

    // 0. Aadhaar Verification & Patient Identity Association
    if (aadhaarStatus !== 'success' || !activeMockRegistryRef) {
      newErrors.aadhaar = 'Please validate the 12-digit Aadhaar number and associate a patient identity before proceeding.';
    } else if (!formData.patientName || !formData.patientName.trim()) {
      newErrors.patientName = 'Patient name is required for registration.';
    }

    // 1. Age
    if (!formData.age || formData.age.toString().trim() === '') {
      newErrors.age = 'Age is required.';
    } else {
      const ageNum = Number(formData.age);
      if (isNaN(ageNum) || ageNum <= 0 || ageNum > 120) {
        newErrors.age = 'Please enter a valid age between 1 and 120 years.';
      }
    }

    // 2. Gender
    if (!formData.gender) {
      newErrors.gender = 'Please select gender.';
    }

    // 3. Tobacco Use History (Never, Former, Current, No Info)
    const tobaccoUsage = formData.tobacco_usage_history || formData.smoking_history;
    if (!tobaccoUsage) {
      newErrors.tobacco_usage_history = 'Please select tobacco usage history.';
    } else if (!['never', 'former', 'current', 'no_info'].includes(tobaccoUsage)) {
      newErrors.tobacco_usage_history = 'Invalid tobacco usage history selection.';
    } else if (tobaccoUsage === 'former' || tobaccoUsage === 'current') {
      if (!formData.tobacco_type || formData.tobacco_type.trim() === '') {
        newErrors.tobacco_type = 'Please select type of tobacco used.';
      } else if (formData.tobacco_type.toLowerCase() === 'other') {
        if (!formData.tobacco_other_type || formData.tobacco_other_type.trim() === '') {
          newErrors.tobacco_other_type = 'Please specify the type of tobacco.';
        }
      }
    }

    // 4. Alcohol Use (Never, Former, Current, No Info)
    const alcoholUsage = formData.alcohol_usage_history || formData.alcohol_use;
    if (!alcoholUsage) {
      newErrors.alcohol_usage_history = 'Please select alcohol usage history.';
    } else if (!['never', 'former', 'current', 'no_info', 'occasional', 'regular'].includes(alcoholUsage)) {
      newErrors.alcohol_usage_history = 'Invalid alcohol usage history selection.';
    } else if (['former', 'current', 'occasional', 'regular'].includes(alcoholUsage)) {
      if (!formData.alcohol_type || formData.alcohol_type.trim() === '') {
        newErrors.alcohol_type = 'Please select type of alcohol consumed.';
      } else if (formData.alcohol_type.toLowerCase() === 'other') {
        if (!formData.alcohol_other_type || formData.alcohol_other_type.trim() === '') {
          newErrors.alcohol_other_type = 'Please specify the type of alcohol.';
        }
      }
    }

    // 5. Physical Activity Level
    if (!formData.physical_activity) {
      newErrors.physical_activity = 'Please select physical activity level.';
    } else if (!['low', 'moderate', 'high'].includes(formData.physical_activity)) {
      newErrors.physical_activity = 'Invalid physical activity selection.';
    }

    // 6. Height (cm)
    if (!formData.height || formData.height.toString().trim() === '') {
      newErrors.height = 'Height is required.';
    } else {
      const heightNum = Number(formData.height);
      if (isNaN(heightNum) || heightNum < 50 || heightNum > 250) {
        newErrors.height = 'Please enter a valid height (50 - 250 cm).';
      }
    }

    // 7. Weight (kg)
    if (!formData.weight || formData.weight.toString().trim() === '') {
      newErrors.weight = 'Weight is required.';
    } else {
      const weightNum = Number(formData.weight);
      if (isNaN(weightNum) || weightNum < 10 || weightNum > 300) {
        newErrors.weight = 'Please enter a valid weight (10 - 300 kg).';
      }
    }

    // 8. Waist Circumference (cm)
    if (!formData.waist_circumference || formData.waist_circumference.toString().trim() === '') {
      newErrors.waist_circumference = 'Waist circumference is required.';
    } else {
      const waistNum = Number(formData.waist_circumference);
      if (isNaN(waistNum) || waistNum < 40 || waistNum > 200) {
        newErrors.waist_circumference = 'Please enter a valid waist circumference (40 - 200 cm).';
      }
    }

    // 9. Systolic Blood Pressure (mmHg)
    if (!formData.systolic_bp || formData.systolic_bp.toString().trim() === '') {
      newErrors.systolic_bp = 'Systolic BP is required.';
    } else {
      const sysNum = Number(formData.systolic_bp);
      if (isNaN(sysNum) || sysNum < 60 || sysNum > 260) {
        newErrors.systolic_bp = 'Please enter a valid Systolic BP (60 - 260 mmHg).';
      }
    }

    // 10. Diastolic Blood Pressure (mmHg)
    if (!formData.diastolic_bp || formData.diastolic_bp.toString().trim() === '') {
      newErrors.diastolic_bp = 'Diastolic BP is required.';
    } else {
      const diaNum = Number(formData.diastolic_bp);
      const sysNum = Number(formData.systolic_bp);
      if (isNaN(diaNum) || diaNum < 40 || diaNum > 160) {
        newErrors.diastolic_bp = 'Please enter a valid Diastolic BP (40 - 160 mmHg).';
      } else if (!isNaN(sysNum) && diaNum >= sysNum) {
        newErrors.diastolic_bp = 'Diastolic BP must be less than Systolic BP.';
      }
    }

    // 11. Blood Glucose (mg/dL)
    if (!formData.blood_glucose || formData.blood_glucose.toString().trim() === '') {
      newErrors.blood_glucose = 'Blood glucose is required.';
    } else {
      const glucoseNum = Number(formData.blood_glucose);
      if (isNaN(glucoseNum) || glucoseNum < 40 || glucoseNum > 600) {
        newErrors.blood_glucose = 'Please enter a valid blood glucose (40 - 600 mg/dL).';
      }
    }

    // 12. Family History
    if (!formData.family_history_diabetes) {
      newErrors.family_history_diabetes = 'Please select an option.';
    }
    if (!formData.family_history_hypertension) {
      newErrors.family_history_hypertension = 'Please select an option.';
    }
    if (!formData.family_history_heart_disease) {
      newErrors.family_history_heart_disease = 'Please select an option.';
    }

    // 13. Previous Diagnosis
    if (!formData.prev_diabetes) {
      newErrors.prev_diabetes = 'Please select an option.';
    }
    if (!formData.prev_hypertension) {
      newErrors.prev_hypertension = 'Please select an option.';
    }
    if (!formData.prev_cvd) {
      newErrors.prev_cvd = 'Please select an option.';
    }

    // 14. Current BP Medication
    if (!formData.on_bp_medication) {
      newErrors.on_bp_medication = 'Please select an option.';
    } else if (!['yes', 'no'].includes(formData.on_bp_medication)) {
      newErrors.on_bp_medication = "Selection must be 'yes' or 'no'.";
    }

    return newErrors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setSubmitStatus('error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setErrors({});
      
      let isRegistered = patientRegistrationState.status === 'registered' && Boolean(formData.patient_id);
      let confirmedPatientId = isRegistered ? formData.patient_id : null;

      // If online and authenticated with a valid opaque reference, register/resolve new patient on backend before saving screening
      if (!isRegistered && activeMockRegistryRef && typeof navigator !== 'undefined' && navigator.onLine && isAuthenticated()) {
        const regResult = await resolveOrRegisterPatient(activeMockRegistryRef, {
          patientName: formData.patientName.trim(),
          age: formData.age,
          gender: formData.gender
        });
        if (regResult.success && regResult.serverPatientId) {
          isRegistered = true;
          confirmedPatientId = regResult.serverPatientId;
          setIsNewPatientEntry(false);
          setPatientRegistrationState({
            status: 'registered',
            serverPatientId: confirmedPatientId,
            message: ''
          });
          setFormData(prev => ({ ...prev, patient_id: confirmedPatientId }));
        }
      }

      const localTransactionId = `scr_tx_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
      const ageNum = Number(formData.age);
      const isAdult = ageNum >= 18;

      // Ensure Aadhaar fields are stripped out completely
      const sanitizedFormData = { ...formData };
      delete sanitizedFormData.aadhaar;
      delete sanitizedFormData.aadhaarNumber;
      delete sanitizedFormData.rawAadhaar;
      delete sanitizedFormData.maskedAadhaar;
      
      // Standardized screening payload conforming to FastAPI ScreeningCreate schema + backward compatible aliases
      const screeningRecord = {
        ...sanitizedFormData,
        id: localTransactionId,
        local_transaction_id: localTransactionId,
        client_transaction_id: localTransactionId,
        patient_id: confirmedPatientId,
        patientId: confirmedPatientId,
        server_patient_id: confirmedPatientId,
        identity_reference: activeMockRegistryRef || null,
        queue_status: isRegistered ? 'pending' : 'identity_unresolved',
        identity_status: isRegistered ? 'resolved' : 'identity_unresolved',
        patientName: formData.patientName,
        age: ageNum,
        gender: formData.gender,
        smoking_history: formData.tobacco_usage_history || formData.smoking_history || 'never',
        alcohol_use: formData.alcohol_usage_history || formData.alcohol_use || 'never',
        alcohol: formData.alcohol_usage_history || formData.alcohol_use || 'never',
        tobacco_type: formData.tobacco_type || null,
        tobacco_usage_history: formData.tobacco_usage_history || formData.smoking_history || null,
        tobacco_other_type: formData.tobacco_other_type || null,
        alcohol_type: formData.alcohol_type || null,
        alcohol_usage_history: formData.alcohol_usage_history || formData.alcohol_use || null,
        alcohol_other_type: formData.alcohol_other_type || null,
        physical_activity: formData.physical_activity,
        activity: formData.physical_activity,
        height: formData.height !== '' ? parseFloat(formData.height) : null,
        weight: formData.weight !== '' ? parseFloat(formData.weight) : null,
        bmi: formData.bmi !== '' ? parseFloat(formData.bmi) : null,
        waist_circumference: formData.waist_circumference !== '' ? parseFloat(formData.waist_circumference) : null,
        waist: formData.waist_circumference !== '' ? parseFloat(formData.waist_circumference) : null,
        systolic_bp: formData.systolic_bp !== '' ? parseFloat(formData.systolic_bp) : null,
        sys_bp: formData.systolic_bp !== '' ? parseFloat(formData.systolic_bp) : null,
        diastolic_bp: formData.diastolic_bp !== '' ? parseFloat(formData.diastolic_bp) : null,
        dia_bp: formData.diastolic_bp !== '' ? parseFloat(formData.diastolic_bp) : null,
        blood_glucose: formData.blood_glucose !== '' ? parseFloat(formData.blood_glucose) : null,
        glucose: formData.blood_glucose !== '' ? parseFloat(formData.blood_glucose) : null,
        family_history_diabetes: formData.family_history_diabetes,
        fam_diabetes: formData.family_history_diabetes,
        family_history_hypertension: formData.family_history_hypertension,
        fam_hypertension: formData.family_history_hypertension,
        family_history_heart_disease: formData.family_history_heart_disease,
        fam_cvd: formData.family_history_heart_disease,
        prev_diabetes: formData.prev_diabetes,
        prev_hypertension: formData.prev_hypertension,
        prev_cvd: formData.prev_cvd,
        on_bp_medication: formData.on_bp_medication,
        symptoms: Array.isArray(formData.symptoms) && formData.symptoms.length > 0 
          ? formData.symptoms.join(', ') 
          : (typeof formData.symptoms === 'string' ? formData.symptoms : null),
        symptomsList: Array.isArray(formData.symptoms) ? formData.symptoms : [],
        notes: formData.notes || null,
        prediction_eligible: isAdult
      };

      // 1. Calculate provisional risk results for adults using client-side edge models (offline capable)
      const edgeRisks = isAdult ? evaluateEdgeRisk(screeningRecord) : null;
      screeningRecord.prediction = edgeRisks;
      screeningRecord.prediction_source = edgeRisks ? 'edge' : null;
      
      // 2. Append new visit to longitudinal patient history ONLY if registered with confirmed backend patient ID
      if (isRegistered && confirmedPatientId) {
        addPatientVisit(confirmedPatientId, screeningRecord, edgeRisks);
      }

      // 3. Save to durable offline IndexedDB queue
      const record = await saveOfflinePatient(screeningRecord);
      notifySyncQueueUpdated({ type: 'record_enqueued', patientId: record.patient_id });

      let finalRecord = record;
      // 4. If online and authenticated, and patient is registered, perform immediate sync to persist record & retrieve authoritative predictions
      if (isRegistered && typeof navigator !== 'undefined' && navigator.onLine && isAuthenticated()) {
        try {
          const syncSummary = await syncPendingScreenings({ forceRetryFailed: true });
          if (syncSummary && syncSummary.syncedCount > 0) {
            const fresh = await getScreeningById(record.id);
            if (fresh) {
              finalRecord = fresh;
            }
          }
        } catch (syncErr) {
          console.warn('[ScreeningForm] Immediate sync warning:', syncErr);
        }
      }

      if (!isAdult) {
        setSubmitStatus('underage_referral');
        console.log('[ScreeningForm] Submitted pediatric screening (saved to offline queue & history without ML predictions):', {
          recordId: finalRecord.id,
          patientId: finalRecord.patient_id,
          isAdult: false,
          queueStatus: finalRecord.queue_status
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setSubmitStatus('success');
        console.log('[ScreeningForm] Submitted adult screening (saved to offline queue & history):', {
          recordId: finalRecord.id,
          patientId: finalRecord.patient_id,
          isAdult: true,
          queueStatus: finalRecord.queue_status
        });
        navigate('/result', { state: { patientData: finalRecord, recordId: finalRecord.id } });
      }
    }
  };

  return (
    <div className="intake-container animate-fade-in">
      {/* Header Area */}
      <header className="intake-header">
        <div className="intake-header-nav" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <Link to="/" className="intake-back-btn">
            <ArrowLeft size={16} /> Back to Home
          </Link>
          <Link to="/voice-screening" className="intake-back-btn" style={{ color: '#7e22ce', borderColor: 'rgba(126, 34, 206, 0.3)' }}>
            <Mic size={16} /> Voice Consultation Mode
          </Link>
        </div>
        <div>
          <h1 className="intake-title">ASHA Patient Health Screening</h1>
          <p className="intake-subtitle">
            Enter patient physiological measurements and risk history for non-communicable disease assessment
          </p>
        </div>
      </header>

      {/* Voice Prefill Notice Banner */}
      {isVoiceAssisted && (
        <div className="voice-prefill-banner" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', backgroundColor: 'rgba(126, 34, 206, 0.08)', border: '1px solid rgba(126, 34, 206, 0.25)', borderRadius: '8px', padding: '0.75rem 1rem', marginBottom: '1.25rem', color: '#7e22ce', fontSize: '0.875rem' }}>
          <Sparkles size={18} style={{ flexShrink: 0 }} />
          <span><strong>Prefilled from Voice Consultation:</strong> Confirmed extracted clinical values have been pre-populated. Please review and complete remaining screening fields below.</span>
        </div>
      )}

      {/* Form Progress Indicator Bar */}
      <div className="intake-progress-bar">
        <div className="progress-step active">
          <span className="progress-step-num">1</span> Patient Info
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">2</span> Lifestyle
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">3</span> Measurements
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">4</span> Vitals
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">5</span> Family
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">6</span> Diagnosis
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">7</span> Symptoms
        </div>
      </div>

      {/* Status Feedback Banners */}
      {submitStatus === 'error' && (
        <div className="intake-status-banner error">
          <span className="intake-status-icon"><AlertCircle size={20} /></span>
          <div>Validation errors found. Please complete all required fields correctly below.</div>
        </div>
      )}

      {submitStatus === 'success' && (
        <div className="intake-status-banner success">
          <span className="intake-status-icon"><CheckCircle2 size={20} /></span>
          <div>Form validation successful! Adult screening patient data is collected and recorded.</div>
        </div>
      )}

      {submitStatus === 'underage_referral' && (
        <div className="intake-referral-card animate-fade-in">
          <div className="intake-referral-header">
            <span className="intake-referral-icon">
              <AlertTriangle size={24} />
            </span>
            <div>
              <h3 className="intake-referral-title">Screening Outside Scope</h3>
              <p className="intake-referral-desc">
                This screening tool is intended for adults aged 18 and above.
              </p>
            </div>
          </div>
          <div className="intake-referral-body">
            <p className="intake-referral-text">
              <strong>Referral Instruction:</strong> Outside this tool's screening scope, please see a doctor/PHC for appropriate assessment.
            </p>
            <div className="intake-referral-badge">
              Pediatric Record Retained in State (Age: {formData.age})
            </div>
          </div>
        </div>
      )}

      {/* Clinical Risk Screening Disclaimer */}
      <div className="clinical-screening-disclaimer">
        <Info size={18} className="disclaimer-icon" />
        <span>This is a risk-screening aid, not a diagnosis. Results must be confirmed by a doctor with clinical testing.</span>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        {/* Section 1: Patient Information */}
        <section className="intake-card">
          <div className="intake-card-header">
            <span className="intake-card-icon"><User size={20} /></span>
            <h2 className="intake-card-title">1. Patient Information</h2>
          </div>

          {/* Privacy & Consent Message */}
          <div className="aadhaar-privacy-notice">
            <ShieldCheck size={18} className="privacy-icon" />
            <span>
              Use the patient's Aadhaar information only with the required consent and authorized verification process.
            </span>
          </div>

          {/* Aadhaar Input and Verification Controls */}
          <div className="aadhaar-verification-box">
            <label className="intake-label" htmlFor="aadhaarInput">
              Aadhaar Number <span className="intake-unit">(12 Digits)</span>
            </label>

            {aadhaarStatus !== 'success' ? (
              <>
                <div className="aadhaar-input-row">
                  <div className="aadhaar-input-field-wrap">
                    <input
                      type="text"
                      id="aadhaarInput"
                      name="aadhaarInput"
                      value={aadhaarInput}
                      onChange={handleAadhaarChange}
                      className={`intake-input aadhaar-input-styled ${
                        aadhaarStatus === 'invalid' || aadhaarStatus === 'failure' || errors.aadhaar ? 'intake-input-error' : ''
                      }`}
                      placeholder="XXXX XXXX XXXX"
                      maxLength={14}
                      disabled={aadhaarStatus === 'loading'}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleVerifyAadhaar}
                    disabled={aadhaarStatus === 'loading'}
                    className="aadhaar-verify-btn"
                  >
                    {aadhaarStatus === 'loading' ? (
                      <>
                        <Loader2 size={16} className="spinner" /> Verifying Aadhaar...
                      </>
                    ) : (
                      <>
                        <Search size={16} /> Verify Aadhaar
                      </>
                    )}
                  </button>
                </div>
                <div style={{ marginTop: '6px', fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                  Demo synthetic IDs: <code>9999 8888 7777</code>, <code>1111 2222 3333</code>, <code>2222 3333 4444</code>, <code>1234 1234 1234</code>, <code>5555 6666 7777</code> (Mock registry — not UIDAI)
                </div>
              </>
            ) : (
              <div className="aadhaar-success-banner">
                <div className="aadhaar-success-info">
                  <div className="aadhaar-badge-verified">
                    <CheckCircle2 size={18} />
                    <span>
                      {isNewPatientEntry
                        ? 'Patient not found in the demo registry — New Patient Registration'
                        : '✓ Patient identified successfully — Mock/Demo'}
                    </span>
                  </div>
                  <div className="aadhaar-masked-text">
                    Aadhaar: <strong>{verifiedMaskedAadhaar}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleResetAadhaar}
                  className="aadhaar-reverify-btn"
                >
                  Change / Re-verify
                </button>
              </div>
            )}

            {/* Error messaging */}
            {aadhaarStatus === 'invalid' && aadhaarError && (
              <div className="intake-error-message">
                <AlertCircle size={14} /> {aadhaarError}
              </div>
            )}

            {aadhaarStatus === 'failure' && aadhaarError && (
              <div className="intake-error-message">
                <AlertTriangle size={14} /> {aadhaarError}
              </div>
            )}

            {errors.aadhaar && aadhaarStatus !== 'invalid' && aadhaarStatus !== 'failure' && (
              <div className="intake-error-message">
                <AlertCircle size={14} /> {errors.aadhaar}
              </div>
            )}
          </div>

          {/* Auto-populated Verified Patient Details & Patient History */}
          {aadhaarStatus === 'success' && (
            <div className="patient-verified-container animate-fade-in">
              <div className="patient-verified-grid">
                <div className="intake-grid intake-grid-4">
                  <div className="intake-field">
                    <label className="intake-label" htmlFor="patient_id">
                      Patient ID <span className="intake-unit">(Backend ID)</span>
                    </label>
                    <input
                      type="text"
                      id="patient_id"
                      name="patient_id"
                      value={formData.patient_id}
                      readOnly={!isNewPatientEntry}
                      onChange={handleChange}
                      className={`intake-input ${!isNewPatientEntry ? 'intake-input-readonly' : ''}`}
                      placeholder={isNewPatientEntry ? 'Assigned on registration' : 'Auto-assigned'}
                    />
                  </div>

                  <div className="intake-field">
                    <label className="intake-label" htmlFor="patientName">
                      Patient Name <span className="intake-unit">{isNewPatientEntry ? '(Required for New Patient)' : '(Demo/Mock Registry)'}</span>
                    </label>
                    <input
                      type="text"
                      id="patientName"
                      name="patientName"
                      value={formData.patientName}
                      onChange={handleChange}
                      readOnly={!isNewPatientEntry}
                      className={`intake-input ${!isNewPatientEntry ? 'intake-input-readonly' : ''} ${errors.patientName ? 'intake-input-error' : ''}`}
                      placeholder="Enter patient full name"
                    />
                    {errors.patientName && (
                      <div className="intake-error-message">
                        <AlertCircle size={14} /> {errors.patientName}
                      </div>
                    )}
                  </div>

                  <div className="intake-field">
                    <label className="intake-label" htmlFor="age">
                      Age <span className="intake-unit">{isNewPatientEntry ? '(Years - Required)' : '(Years - Auto-Populated)'}</span>
                    </label>
                    <input
                      type="number"
                      id="age"
                      name="age"
                      value={formData.age}
                      onChange={handleChange}
                      readOnly={!isNewPatientEntry}
                      className={`intake-input ${!isNewPatientEntry ? 'intake-input-readonly' : ''} ${errors.age ? 'intake-input-error' : ''}`}
                      placeholder="e.g., 45"
                    />
                  </div>

                  <div className="intake-field">
                    <label className="intake-label" htmlFor="gender">
                      Gender <span className="intake-unit">{isNewPatientEntry ? '(Required)' : '(Auto-Populated)'}</span>
                    </label>
                    {isNewPatientEntry ? (
                      <select
                        id="gender"
                        name="gender"
                        value={formData.gender}
                        onChange={handleChange}
                        className={`intake-input ${errors.gender ? 'intake-input-error' : ''}`}
                      >
                        <option value="">Select gender</option>
                        <option value="female">Female</option>
                        <option value="male">Male</option>
                        <option value="other">Other</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        id="gender"
                        name="gender"
                        value={formData.gender ? formData.gender.charAt(0).toUpperCase() + formData.gender.slice(1) : ''}
                        readOnly
                        className="intake-input intake-input-readonly"
                        placeholder="Gender"
                      />
                    )}
                  </div>
                </div>

                {isNewPatientEntry && patientRegistrationState.status !== 'registered' && (
                  <div style={{ marginTop: '12px', display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: '8px', background: 'rgba(14, 165, 233, 0.08)', border: '1px solid rgba(14, 165, 233, 0.25)' }}>
                    <span style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                      {patientRegistrationState.message}
                    </span>
                    <button
                      type="button"
                      onClick={handleCompleteNewPatientRegistration}
                      disabled={isRegisteringPatient}
                      className="aadhaar-verify-btn"
                    >
                      {isRegisteringPatient ? (
                        <>
                          <Loader2 size={15} className="spinner" /> Registering...
                        </>
                      ) : (typeof navigator === 'undefined' || navigator.onLine) ? (
                        'Register Patient & Continue'
                      ) : (
                        'Save Provisional Patient (Offline)'
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Previous Patient History Display Section */}
              <div className="patient-history-section">
                <div className="history-section-header">
                  <History size={18} className="history-header-icon" />
                  <h3 className="history-section-title">Previous Patient History</h3>
                </div>

                {patientHistory && patientHistory.length > 0 ? (
                  <div className="history-card">
                    <div className="history-summary-grid">
                      <div className="history-summary-item">
                        <span className="summary-label">Patient Name</span>
                        <strong className="summary-value">{formData.patientName}</strong>
                      </div>
                      <div className="history-summary-item">
                        <span className="summary-label">Previous Screenings</span>
                        <strong className="summary-value badge-count">{patientHistory.length} Screenings</strong>
                      </div>
                      <div className="history-summary-item">
                        <span className="summary-label">Last Screening Date</span>
                        <strong className="summary-value">{patientHistory[0]?.displayDate || 'N/A'}</strong>
                      </div>
                      <div className="history-summary-item">
                        <span className="summary-label">Historical Diagnoses</span>
                        <span className="summary-value-tags">
                          {patientHistory[0]?.prev_diabetes === 'yes' && <span className="diag-tag">Diabetes</span>}
                          {patientHistory[0]?.prev_hypertension === 'yes' && <span className="diag-tag">Hypertension</span>}
                          {patientHistory[0]?.prev_cvd === 'yes' && <span className="diag-tag">CVD</span>}
                          {patientHistory[0]?.prev_diabetes !== 'yes' && 
                           patientHistory[0]?.prev_hypertension !== 'yes' && 
                           patientHistory[0]?.prev_cvd !== 'yes' && 
                           <span className="diag-tag none">None Recorded</span>}
                        </span>
                      </div>
                    </div>

                    <div className="history-table-container">
                      <div className="history-table-title">Visit History</div>
                      <table className="history-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Vitals & Glucose</th>
                            <th>Diabetes</th>
                            <th>Hypertension</th>
                            <th>CVD</th>
                            <th>Details</th>
                          </tr>
                        </thead>
                        <tbody>
                          {patientHistory.map((visit, idx) => (
                            <React.Fragment key={visit.visitId || idx}>
                              <tr className={expandedVisitId === visit.visitId ? 'row-expanded' : ''}>
                                <td style={{ fontWeight: 600 }}>{visit.displayDate}</td>
                                <td>
                                  <div>BP: <strong>{visit.systolic_bp ?? visit.sys_bp}/{visit.diastolic_bp ?? visit.dia_bp}</strong> mmHg</div>
                                  <div>Glucose: <strong>{visit.blood_glucose ?? visit.glucose}</strong> mg/dL</div>
                                </td>
                                <td>{renderRiskBadge(visit.riskResults?.diabetes?.riskLevel || 'Medium')}</td>
                                <td>{renderRiskBadge(visit.riskResults?.hypertension?.riskLevel || 'Medium')}</td>
                                <td>{renderRiskBadge(visit.riskResults?.cvd?.riskLevel || 'Low')}</td>
                                <td>
                                  <button
                                    type="button"
                                    onClick={() => toggleVisitExpand(visit.visitId)}
                                    className="btn-visit-details"
                                  >
                                    {expandedVisitId === visit.visitId ? (
                                      <>Less <ChevronUp size={14} /></>
                                    ) : (
                                      <>Details <ChevronDown size={14} /></>
                                    )}
                                  </button>
                                </td>
                              </tr>

                              {expandedVisitId === visit.visitId && (
                                <tr className="visit-detail-row">
                                  <td colSpan="6">
                                    <div className="visit-detail-box">
                                      <div className="visit-detail-grid">
                                        <div><strong>Height / Weight / BMI:</strong> {visit.height}cm / {visit.weight}kg (BMI: {visit.bmi})</div>
                                        <div><strong>Waist Circumference:</strong> {visit.waist_circumference ?? visit.waist} cm</div>
                                        <div><strong>Lifestyle:</strong> Tobacco: {visit.tobacco_usage_history || visit.smoking_history || visit.tobacco || 'never'}{visit.tobacco_type ? ` (${visit.tobacco_type === 'Other' && visit.tobacco_other_type ? visit.tobacco_other_type : visit.tobacco_type})` : ''}, Alcohol: {visit.alcohol_usage_history || visit.alcohol_use || visit.alcohol || 'never'}{visit.alcohol_type ? ` (${visit.alcohol_type === 'Other' && visit.alcohol_other_type ? visit.alcohol_other_type : visit.alcohol_type})` : ''}, Activity: {visit.physical_activity ?? visit.activity}</div>
                                        <div>
                                          <strong>Recorded Diagnoses:</strong> Diabetes: {visit.prev_diabetes === 'yes' ? 'Yes' : 'No'}, HTN: {visit.prev_hypertension === 'yes' ? 'Yes' : 'No'}, CVD: {visit.prev_cvd === 'yes' ? 'Yes' : 'No'}, BP Meds: {visit.on_bp_medication === 'yes' ? 'Yes' : 'No'}
                                        </div>
                                        {visit.symptoms && (Array.isArray(visit.symptoms) ? visit.symptoms.length > 0 : visit.symptoms) && (
                                          <div style={{ gridColumn: '1 / -1' }}>
                                            <strong>Symptoms Checklist:</strong> {Array.isArray(visit.symptoms) ? visit.symptoms.join(', ') : visit.symptoms}
                                          </div>
                                        )}
                                        {visit.notes && (
                                          <div style={{ gridColumn: '1 / -1' }}>
                                            <strong>Clinical Notes:</strong> {visit.notes}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="history-empty-card">
                    <FileClock size={20} className="empty-icon" />
                    <div>
                      <strong>No previous screening history found</strong>
                      <p>This patient has no recorded prior visits. Today's screening will be saved as their initial screening visit.</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Patient Attachments Section (Layer 1) - Only enabled when patient is confirmed registered in backend */}
              {patientRegistrationState.status === 'registered' && formData.patient_id ? (
                <div className="patient-attachments-lookup-section animate-fade-in">
                  <div className="attachments-lookup-header">
                    <div className="attachments-lookup-title-row">
                      <Paperclip size={18} className="attachments-lookup-icon" />
                      <h3 className="attachments-lookup-title">Patient Attachments</h3>
                      <span className="patient-id-badge">{formData.patient_id}</span>
                      <span className="patient-reg-badge verified">✓ Verified in Database</span>
                    </div>
                    <p className="attachments-lookup-desc">
                      Previously saved consultation audio notes and clinical documents for <strong>{formData.patientName || formData.patient_id}</strong>.
                    </p>
                  </div>

                  <PatientAttachments
                    key={formData.patient_id}
                    patientId={formData.patient_id}
                  />
                </div>
              ) : (
                <div className="patient-attachments-lookup-section">
                  <div className="attachments-lookup-header">
                    <div className="attachments-lookup-title-row">
                      <Paperclip size={18} className="attachments-lookup-icon" />
                      <h3 className="attachments-lookup-title">Patient Attachments</h3>
                      <span className="patient-reg-badge pending">
                        {patientRegistrationState.status === 'checking' ? 'Checking Registration...' : 'Registration Pending'}
                      </span>
                    </div>
                  </div>

                  <div className="att-unregistered-banner" role="alert">
                    <Info size={20} className="unregistered-icon" />
                    <div className="unregistered-text">
                      <strong>Attachments Temporarily Unavailable</strong>
                      <p>
                        {patientRegistrationState.message || 'This patient record is not yet registered on the server. Attachments can only be uploaded and managed after the patient is registered in the database.'}
                      </p>
                    </div>
                    {patientRegistrationState.status === 'error' && (
                      <button
                        type="button"
                        onClick={handleRetryRegistration}
                        className="btn-retry-registration"
                        disabled={isRegisteringPatient}
                      >
                        {isRegisteringPatient ? (
                          <><RefreshCw size={14} className="spinner" /> Retrying...</>
                        ) : (
                          <><RefreshCw size={14} /> Retry Registration</>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Visual Distinction Divider */}
              <div className="new-screening-divider">
                <span className="divider-badge">Today's Screening Visit (Visit #{patientHistory.length + 1})</span>
              </div>
            </div>
          )}
        </section>

        {/* Section 2: Lifestyle Information */}
        <section className="intake-card">
          <div className="intake-card-header">
            <span className="intake-card-icon"><Activity size={20} /></span>
            <h2 className="intake-card-title">2. Lifestyle Information</h2>
          </div>
          <div className="intake-grid">
            {/* Tobacco Use History */}
            <div className="intake-field">
              <label className="intake-label" htmlFor="tobacco_type">
                Tobacco Use History
              </label>

              <div style={{ marginBottom: '8px' }}>
                <label className="intake-label-sub" htmlFor="tobacco_type">
                  Type of Tobacco Used
                </label>
                <select
                  id="tobacco_type"
                  name="tobacco_type"
                  value={formData.tobacco_type}
                  onChange={handleChange}
                  className={`intake-select ${errors.tobacco_type ? 'intake-select-error' : ''}`}
                >
                  <option value="">-- Select Type of Tobacco --</option>
                  <option value="Cigarette">Cigarette</option>
                  <option value="Bidi">Bidi</option>
                  <option value="Cigar">Cigar</option>
                  <option value="Hookah">Hookah</option>
                  <option value="Gutka">Gutka</option>
                  <option value="Khaini">Khaini</option>
                  <option value="Paan with tobacco">Paan with tobacco</option>
                  <option value="Zarda">Zarda</option>
                  <option value="Other">Other</option>
                  <option value="No Info">No Info</option>
                </select>
                {errors.tobacco_type && (
                  <span className="intake-error-message">
                    <AlertCircle size={14} /> {errors.tobacco_type}
                  </span>
                )}
              </div>

              {formData.tobacco_type && formData.tobacco_type.toLowerCase() === 'other' && (
                <div style={{ marginBottom: '10px' }} className="animate-fade-in">
                  <label className="intake-label-sub" htmlFor="tobacco_other_type">
                    Specify Tobacco Type
                  </label>
                  <input
                    type="text"
                    id="tobacco_other_type"
                    name="tobacco_other_type"
                    value={formData.tobacco_other_type}
                    onChange={handleChange}
                    placeholder="e.g. Dokha, Snuff, etc."
                    className={`intake-input ${errors.tobacco_other_type ? 'intake-input-error' : ''}`}
                  />
                  {errors.tobacco_other_type && (
                    <span className="intake-error-message">
                      <AlertCircle size={14} /> {errors.tobacco_other_type}
                    </span>
                  )}
                </div>
              )}

              <div>
                <label className="intake-label-sub">
                  Usage History
                </label>
                <div className="intake-options-row">
                  <label className={`intake-option-pill ${(formData.tobacco_usage_history || formData.smoking_history) === 'never' ? 'selected' : ''} ${errors.tobacco_usage_history ? 'intake-pill-error' : ''}`}>
                    <input type="radio" name="tobacco_usage_history" value="never" checked={(formData.tobacco_usage_history || formData.smoking_history) === 'never'} onChange={handleChange} /> Never
                  </label>
                  <label className={`intake-option-pill ${(formData.tobacco_usage_history || formData.smoking_history) === 'former' ? 'selected' : ''} ${errors.tobacco_usage_history ? 'intake-pill-error' : ''}`}>
                    <input type="radio" name="tobacco_usage_history" value="former" checked={(formData.tobacco_usage_history || formData.smoking_history) === 'former'} onChange={handleChange} /> Former
                  </label>
                  <label className={`intake-option-pill ${(formData.tobacco_usage_history || formData.smoking_history) === 'current' ? 'selected' : ''} ${errors.tobacco_usage_history ? 'intake-pill-error' : ''}`}>
                    <input type="radio" name="tobacco_usage_history" value="current" checked={(formData.tobacco_usage_history || formData.smoking_history) === 'current'} onChange={handleChange} /> Current
                  </label>
                  <label className={`intake-option-pill ${(formData.tobacco_usage_history || formData.smoking_history) === 'no_info' ? 'selected' : ''} ${errors.tobacco_usage_history ? 'intake-pill-error' : ''}`}>
                    <input type="radio" name="tobacco_usage_history" value="no_info" checked={(formData.tobacco_usage_history || formData.smoking_history) === 'no_info'} onChange={handleChange} /> No Info
                  </label>
                </div>
                {errors.tobacco_usage_history && (
                  <span className="intake-error-message">
                    <AlertCircle size={14} /> {errors.tobacco_usage_history}
                  </span>
                )}
              </div>
            </div>

            {/* Alcohol Use */}
            <div className="intake-field">
              <label className="intake-label" htmlFor="alcohol_type">
                Alcohol Use
              </label>

              <div style={{ marginBottom: '8px' }}>
                <label className="intake-label-sub" htmlFor="alcohol_type">
                  Type of Alcohol Consumed
                </label>
                <select
                  id="alcohol_type"
                  name="alcohol_type"
                  value={formData.alcohol_type}
                  onChange={handleChange}
                  className={`intake-select ${errors.alcohol_type ? 'intake-select-error' : ''}`}
                >
                  <option value="">-- Select Type of Alcohol --</option>
                  <option value="Beer">Beer</option>
                  <option value="Wine">Wine</option>
                  <option value="Whisky">Whisky</option>
                  <option value="Rum">Rum</option>
                  <option value="Vodka">Vodka</option>
                  <option value="Brandy">Brandy</option>
                  <option value="Country Liquor">Country Liquor</option>
                  <option value="Other">Other</option>
                  <option value="No Info">No Info</option>
                </select>
                {errors.alcohol_type && (
                  <span className="intake-error-message">
                    <AlertCircle size={14} /> {errors.alcohol_type}
                  </span>
                )}
              </div>

              {formData.alcohol_type && formData.alcohol_type.toLowerCase() === 'other' && (
                <div style={{ marginBottom: '10px' }} className="animate-fade-in">
                  <label className="intake-label-sub" htmlFor="alcohol_other_type">
                    Specify Alcohol Type
                  </label>
                  <input
                    type="text"
                    id="alcohol_other_type"
                    name="alcohol_other_type"
                    value={formData.alcohol_other_type}
                    onChange={handleChange}
                    placeholder="e.g. Feni, Toddy, Mahua, etc."
                    className={`intake-input ${errors.alcohol_other_type ? 'intake-input-error' : ''}`}
                  />
                  {errors.alcohol_other_type && (
                    <span className="intake-error-message">
                      <AlertCircle size={14} /> {errors.alcohol_other_type}
                    </span>
                  )}
                </div>
              )}

              <div>
                <label className="intake-label-sub">
                  Usage History
                </label>
                <div className="intake-options-row">
                  <label className={`intake-option-pill ${(formData.alcohol_usage_history || formData.alcohol_use) === 'never' ? 'selected' : ''} ${errors.alcohol_usage_history ? 'intake-pill-error' : ''}`}>
                    <input type="radio" name="alcohol_usage_history" value="never" checked={(formData.alcohol_usage_history || formData.alcohol_use) === 'never'} onChange={handleChange} /> Never
                  </label>
                  <label className={`intake-option-pill ${(formData.alcohol_usage_history || formData.alcohol_use) === 'former' ? 'selected' : ''} ${errors.alcohol_usage_history ? 'intake-pill-error' : ''}`}>
                    <input type="radio" name="alcohol_usage_history" value="former" checked={(formData.alcohol_usage_history || formData.alcohol_use) === 'former'} onChange={handleChange} /> Former
                  </label>
                  <label className={`intake-option-pill ${(formData.alcohol_usage_history || formData.alcohol_use) === 'current' ? 'selected' : ''} ${errors.alcohol_usage_history ? 'intake-pill-error' : ''}`}>
                    <input type="radio" name="alcohol_usage_history" value="current" checked={(formData.alcohol_usage_history || formData.alcohol_use) === 'current'} onChange={handleChange} /> Current
                  </label>
                  <label className={`intake-option-pill ${(formData.alcohol_usage_history || formData.alcohol_use) === 'no_info' ? 'selected' : ''} ${errors.alcohol_usage_history ? 'intake-pill-error' : ''}`}>
                    <input type="radio" name="alcohol_usage_history" value="no_info" checked={(formData.alcohol_usage_history || formData.alcohol_use) === 'no_info'} onChange={handleChange} /> No Info
                  </label>
                </div>
                {errors.alcohol_usage_history && (
                  <span className="intake-error-message">
                    <AlertCircle size={14} /> {errors.alcohol_usage_history}
                  </span>
                )}
              </div>
            </div>

            <div className="intake-field">
              <label className="intake-label" htmlFor="physical_activity">
                Physical Activity Level
              </label>
              <select 
                id="physical_activity" 
                name="physical_activity" 
                value={formData.physical_activity} 
                onChange={handleChange}
                className={`intake-select ${errors.physical_activity ? 'intake-select-error' : ''}`}
              >
                <option value="">-- Select Activity Level --</option>
                <option value="low">Low (Sedentary / Minimal movement)</option>
                <option value="moderate">Moderate (Walking / Light labor)</option>
                <option value="high">High (Heavy physical work / Active exercise)</option>
              </select>
              {errors.physical_activity && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.physical_activity}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Section 3: Body Measurements */}
        <section className="intake-card">
          <div className="intake-card-header">
            <span className="intake-card-icon"><Scale size={20} /></span>
            <h2 className="intake-card-title">3. Body Measurements</h2>
          </div>
          <div className="intake-grid intake-grid-2">
            <div className="intake-field">
              <label className="intake-label" htmlFor="height">
                Height <span className="intake-unit">(cm)</span>
              </label>
              <input
                type="number"
                id="height"
                name="height"
                value={formData.height}
                onChange={handleChange}
                className={`intake-input ${errors.height ? 'intake-input-error' : ''}`}
                placeholder="e.g., 165"
              />
              {errors.height && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.height}
                </span>
              )}
            </div>
            <div className="intake-field">
              <label className="intake-label" htmlFor="weight">
                Weight <span className="intake-unit">(kg)</span>
              </label>
              <input
                type="number"
                id="weight"
                name="weight"
                value={formData.weight}
                onChange={handleChange}
                className={`intake-input ${errors.weight ? 'intake-input-error' : ''}`}
                placeholder="e.g., 68"
              />
              {errors.weight && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.weight}
                </span>
              )}
            </div>
            <div className="intake-field">
              <label className="intake-label" htmlFor="bmi">
                BMI <span className="intake-unit">(Auto-Calculated)</span>
              </label>
              <input
                type="text"
                id="bmi"
                name="bmi"
                value={formData.bmi}
                className="intake-input intake-input-readonly"
                placeholder="Calculated during screening"
                readOnly
              />
            </div>
            <div className="intake-field">
              <label className="intake-label" htmlFor="waist_circumference">
                Waist Circumference <span className="intake-unit">(cm)</span>
              </label>
              <input
                type="number"
                id="waist_circumference"
                name="waist_circumference"
                value={formData.waist_circumference}
                onChange={handleChange}
                className={`intake-input ${errors.waist_circumference ? 'intake-input-error' : ''}`}
                placeholder="e.g., 82"
              />
              {errors.waist_circumference && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.waist_circumference}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Section 4: Vital Signs */}
        <section className="intake-card">
          <div className="intake-card-header">
            <span className="intake-card-icon"><HeartPulse size={20} /></span>
            <h2 className="intake-card-title">4. Vital Signs</h2>
          </div>
          <div className="intake-grid intake-grid-2">
            <div className="intake-field">
              <label className="intake-label" htmlFor="systolic_bp">
                Systolic BP <span className="intake-unit">(mmHg)</span>
              </label>
              <input
                type="number"
                id="systolic_bp"
                name="systolic_bp"
                value={formData.systolic_bp}
                onChange={handleChange}
                className={`intake-input ${errors.systolic_bp ? 'intake-input-error' : ''}`}
                placeholder="e.g., 120"
              />
              {errors.systolic_bp && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.systolic_bp}
                </span>
              )}
            </div>
            <div className="intake-field">
              <label className="intake-label" htmlFor="diastolic_bp">
                Diastolic BP <span className="intake-unit">(mmHg)</span>
              </label>
              <input
                type="number"
                id="diastolic_bp"
                name="diastolic_bp"
                value={formData.diastolic_bp}
                onChange={handleChange}
                className={`intake-input ${errors.diastolic_bp ? 'intake-input-error' : ''}`}
                placeholder="e.g., 80"
              />
              {errors.diastolic_bp && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.diastolic_bp}
                </span>
              )}
            </div>
            <div className="intake-field" style={{ gridColumn: '1 / -1' }}>
              <label className="intake-label" htmlFor="blood_glucose">
                Random Blood Glucose (RBS) <span className="intake-unit">(mg/dL)</span>
              </label>
              <input
                type="number"
                id="blood_glucose"
                name="blood_glucose"
                value={formData.blood_glucose}
                onChange={handleChange}
                className={`intake-input ${errors.blood_glucose ? 'intake-input-error' : ''}`}
                placeholder="e.g., 110"
              />
              <span className="intake-field-helper">
                Capillary glucometer reading taken at any time, regardless of when the patient last ate. Do not enter a fasting-only, 2-hour post-meal or glucose-tolerance test result.
              </span>
              {errors.blood_glucose && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.blood_glucose}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Section 5: Family History */}
        <section className="intake-card">
          <div className="intake-card-header">
            <span className="intake-card-icon"><History size={20} /></span>
            <h2 className="intake-card-title">5. Family History</h2>
          </div>
          <div className="intake-grid">
            <div className="intake-field">
              <label className="intake-label">Family History of Diabetes?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.family_history_diabetes === 'yes' ? 'selected' : ''} ${errors.family_history_diabetes ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="family_history_diabetes" value="yes" checked={formData.family_history_diabetes === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.family_history_diabetes === 'no' ? 'selected' : ''} ${errors.family_history_diabetes ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="family_history_diabetes" value="no" checked={formData.family_history_diabetes === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.family_history_diabetes && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.family_history_diabetes}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Family History of Hypertension?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.family_history_hypertension === 'yes' ? 'selected' : ''} ${errors.family_history_hypertension ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="family_history_hypertension" value="yes" checked={formData.family_history_hypertension === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.family_history_hypertension === 'no' ? 'selected' : ''} ${errors.family_history_hypertension ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="family_history_hypertension" value="no" checked={formData.family_history_hypertension === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.family_history_hypertension && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.family_history_hypertension}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Family History of Heart Disease (CVD)?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.family_history_heart_disease === 'yes' ? 'selected' : ''} ${errors.family_history_heart_disease ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="family_history_heart_disease" value="yes" checked={formData.family_history_heart_disease === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.family_history_heart_disease === 'no' ? 'selected' : ''} ${errors.family_history_heart_disease ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="family_history_heart_disease" value="no" checked={formData.family_history_heart_disease === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.family_history_heart_disease && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.family_history_heart_disease}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Section 6: Previous Diagnosis */}
        <section className="intake-card">
          <div className="intake-card-header">
            <span className="intake-card-icon"><Stethoscope size={20} /></span>
            <h2 className="intake-card-title">6. Previous Diagnosis</h2>
          </div>
          <div className="intake-grid">
            <div className="intake-field">
              <label className="intake-label">Previously diagnosed with Diabetes?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.prev_diabetes === 'yes' ? 'selected' : ''} ${errors.prev_diabetes ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_diabetes" value="yes" checked={formData.prev_diabetes === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.prev_diabetes === 'no' ? 'selected' : ''} ${errors.prev_diabetes ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_diabetes" value="no" checked={formData.prev_diabetes === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.prev_diabetes && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.prev_diabetes}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Previously diagnosed with Hypertension?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.prev_hypertension === 'yes' ? 'selected' : ''} ${errors.prev_hypertension ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_hypertension" value="yes" checked={formData.prev_hypertension === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.prev_hypertension === 'no' ? 'selected' : ''} ${errors.prev_hypertension ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_hypertension" value="no" checked={formData.prev_hypertension === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.prev_hypertension && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.prev_hypertension}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Previously diagnosed with Heart Disease?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.prev_cvd === 'yes' ? 'selected' : ''} ${errors.prev_cvd ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_cvd" value="yes" checked={formData.prev_cvd === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.prev_cvd === 'no' ? 'selected' : ''} ${errors.prev_cvd ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_cvd" value="no" checked={formData.prev_cvd === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.prev_cvd && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.prev_cvd}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Currently taking medication for high blood pressure?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.on_bp_medication === 'yes' ? 'selected' : ''} ${errors.on_bp_medication ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="on_bp_medication" value="yes" checked={formData.on_bp_medication === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.on_bp_medication === 'no' ? 'selected' : ''} ${errors.on_bp_medication ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="on_bp_medication" value="no" checked={formData.on_bp_medication === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.on_bp_medication && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.on_bp_medication}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Section 7: Symptoms and Notes */}
        <section className="intake-card">
          <div className="intake-card-header">
            <span className="intake-card-icon"><FileText size={20} /></span>
            <h2 className="intake-card-title">7. Symptoms & Clinical Notes</h2>
          </div>
          <div className="intake-grid">
            <div className="intake-field">
              <label className="intake-label">Symptom Checklist <span className="intake-unit">(Optional)</span></label>
              <div className="intake-checkbox-list intake-checkbox-list-2">
                <label className="intake-checkbox-item">
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="frequent_urination" 
                    checked={formData.symptoms.includes('frequent_urination')} 
                    onChange={handleSymptomChange} 
                  /> Frequent Urination
                </label>
                <label className="intake-checkbox-item">
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="chest_discomfort" 
                    checked={formData.symptoms.includes('chest_discomfort')} 
                    onChange={handleSymptomChange} 
                  /> Chest Discomfort
                </label>
                <label className="intake-checkbox-item">
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="shortness_breath" 
                    checked={formData.symptoms.includes('shortness_breath')} 
                    onChange={handleSymptomChange} 
                  /> Shortness of Breath
                </label>
                <label className="intake-checkbox-item">
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="dizziness_headache" 
                    checked={formData.symptoms.includes('dizziness_headache')} 
                    onChange={handleSymptomChange} 
                  /> Dizziness / Headaches
                </label>
                <label className="intake-checkbox-item" style={{ gridColumn: '1 / -1' }}>
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="fatigue" 
                    checked={formData.symptoms.includes('fatigue')} 
                    onChange={handleSymptomChange} 
                  /> Fatigue
                </label>
              </div>
            </div>

            <div className="intake-field">
              <label className="intake-label" htmlFor="notes">
                Healthcare Worker Notes <span className="intake-unit">(Optional)</span>
              </label>
              <textarea
                id="notes"
                name="notes"
                rows={4}
                value={formData.notes}
                onChange={handleChange}
                className="intake-textarea"
                placeholder="Record any additional health observations, symptoms, or patient history details..."
              ></textarea>
            </div>
          </div>
        </section>

        {/* Primary Submit Button */}
        <button type="submit" className="intake-submit-btn">
          <span>Continue to Risk Assessment</span>
          <ArrowRight size={20} />
        </button>
      </form>
    </div>
  );
};

export default ScreeningForm;
