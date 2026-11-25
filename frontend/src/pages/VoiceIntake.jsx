import { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  ArrowLeft,
  AlertTriangle,
  PenTool,
  RefreshCw
} from 'lucide-react';
import VoiceRecorder from '../components/VoiceRecorder';
import VoiceReviewConfirm from '../components/VoiceReviewConfirm';
import { extractAudioFromVoice } from '../services/attachmentService';
import './ScreeningForm.css';

const VoiceIntake = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const targetPatientId = location.state?.patientId || null;

  const [step, setStep] = useState('record'); // 'record' | 'extracting' | 'review' | 'fallback'
  const [selectedLanguage, setSelectedLanguage] = useState('en');
  const [extractionResult, setExtractionResult] = useState(null);
  const [fallbackWarning, setFallbackWarning] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const handleRecordingReady = (blob, lang) => {
    setSelectedLanguage(lang);
  };

  const handleExtractRequest = async (audioBlob, lang) => {
    setIsProcessing(true);
    setFallbackWarning(null);

    try {
      const data = await extractAudioFromVoice(audioBlob, lang, targetPatientId);
      setExtractionResult(data);
      setStep('review');
    } catch (err) {
      console.warn('[VoiceIntake] Voice extraction fallback triggered:', err);
      // Fallback rule per contract:
      // "Voice extraction unavailable. Please enter screening values manually."
      const fallbackMsg = err.code === 'stt_failed'
        ? 'Speech-to-text transcription could not process the audio clearly. Please enter screening values manually.'
        : err.code === 'extraction_failed'
          ? 'Automated CBAC field extraction unavailable. Please enter screening values manually.'
          : 'Voice extraction unavailable. Please enter screening values manually.';

      setFallbackWarning(fallbackMsg);
      setStep('fallback');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReRecord = () => {
    setExtractionResult(null);
    setFallbackWarning(null);
    setStep('record');
  };

  const handleConfirmAndProceed = (prefilledData) => {
    // Navigate to manual CBAC screening form with verified prefill data
    navigate('/screening', {
      state: {
        prefill: prefilledData,
        source: 'voice_assisted'
      }
    });
  };

  const handleManualEntry = () => {
    navigate('/screening', {
      state: {
        source: 'manual_fallback',
        patientId: targetPatientId
      }
    });
  };

  return (
    <div className="intake-container animate-fade-in">
      <header className="intake-header">
        <div className="intake-header-nav">
          <Link to="/" className="intake-back-btn">
            <ArrowLeft size={16} /> Back to Home
          </Link>
        </div>
        <div>
          <h1 className="intake-title">Voice-Assisted CBAC Screening</h1>
          <p className="intake-subtitle">
            Speak consultation notes in English, Hindi, or Gujarati to automatically extract and populate CBAC screening fields.
          </p>
        </div>
      </header>

      {/* Fallback Warning Banner */}
      {step === 'fallback' && (
        <div className="dash-error-state" role="alert" style={{ marginBottom: '1.5rem' }}>
          <div className="dash-error-header">
            <AlertTriangle size={18} />
            <span>Voice Extraction Fallback</span>
          </div>
          <div className="dash-error-msg">
            <p style={{ margin: '0 0 0.5rem 0', fontWeight: 600 }}>{fallbackWarning}</p>
            <p style={{ margin: 0, fontSize: '0.85rem' }}>
              You do not need to wait or re-record if the audio was unclear. You can proceed directly to manual screening without losing time.
            </p>
          </div>
          <div className="dash-error-actions">
            <button
              type="button"
              onClick={handleManualEntry}
              className="btn-sync-now"
              style={{ backgroundColor: 'var(--color-primary, #2563eb)', color: '#fff' }}
            >
              <PenTool size={16} /> Proceed to Manual Screening
            </button>
            <button
              type="button"
              onClick={handleReRecord}
              className="dash-retry-btn"
            >
              <RefreshCw size={14} /> Try Recording Again
            </button>
          </div>
        </div>
      )}

      {/* Step 1: Record Consultation Audio */}
      {step === 'record' && (
        <>
          <VoiceRecorder
            onRecordingReady={handleRecordingReady}
            onExtractRequest={handleExtractRequest}
            isProcessing={isProcessing}
          />

          <div style={{ textAlign: 'center', marginTop: '1.5rem' }}>
            <button
              type="button"
              onClick={handleManualEntry}
              className="intake-back-btn"
              style={{ display: 'inline-flex', padding: '0.65rem 1.25rem', fontSize: '0.875rem' }}
            >
              <PenTool size={15} /> Skip Voice & Enter Screening Manually
            </button>
          </div>
        </>
      )}

      {/* Step 2: Review & Confirm Extracted Fields */}
      {step === 'review' && extractionResult && (
        <VoiceReviewConfirm
          extractionData={extractionResult}
          language={selectedLanguage}
          patientId={targetPatientId}
          onReRecord={handleReRecord}
          onConfirmAndProceed={handleConfirmAndProceed}
        />
      )}
    </div>
  );
};

export default VoiceIntake;

