import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic,
  Square,
  RotateCcw,
  Trash2,
  Volume2,
  AlertCircle,
  Languages,
  CheckCircle2,
  Sparkles,
  Info,
  Upload
} from 'lucide-react';
import { 
  formatBytes, 
  MAX_ATTACHMENT_SIZE_BYTES,
  uploadPatientAttachment,
  pickSupportedAudioMime
} from '../services/attachmentService.js';
import './VoiceRecorder.css';

const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { code: 'gu', label: 'Gujarati', native: 'ગુજરાતી' }
];

const VoiceRecorder = ({ 
  patientId = null,
  onUploadSuccess = null,
  onRecordingReady = null, 
  onExtractRequest = null, 
  isProcessing = false 
}) => {
  const [language, setLanguage] = useState('en');
  const [recordingState, setRecordingState] = useState('idle'); // 'idle' | 'recording' | 'stopped'
  const [duration, setDuration] = useState(0);
  const [audioBlob, setAudioBlob] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const [clinicalNote, setClinicalNote] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [uploadError, setUploadError] = useState(null);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Stop and release media stream tracks safely
  const stopStreamTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      stopStreamTracks();
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl, stopStreamTracks]);

  // Duration timer
  useEffect(() => {
    if (recordingState === 'recording') {
      timerRef.current = setInterval(() => {
        setDuration(prev => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [recordingState]);

  const formatDuration = (secs) => {
    const mins = Math.floor(secs / 60);
    const remaining = secs % 60;
    return `${mins.toString().padStart(2, '0')}:${remaining.toString().padStart(2, '0')}`;
  };

  const startRecording = async () => {
    setErrorMessage(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMessage('Audio recording is not supported in this browser. Please use manual form entry.');
      return;
    }

    const mimeType = pickSupportedAudioMime();
    if (!mimeType && typeof window !== 'undefined' && window.MediaRecorder) {
      setErrorMessage('No supported audio recording format detected in browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      streamRef.current = stream;

      const options = mimeType ? { mimeType } : undefined;
      const mediaRecorder = new MediaRecorder(stream, options);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        const recordedType = mediaRecorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: recordedType });

        // Validate recording
        if (blob.size === 0) {
          setErrorMessage('Recorded audio was empty. Please check your microphone and try again.');
          setRecordingState('idle');
          stopStreamTracks();
          return;
        }

        if (blob.size > MAX_ATTACHMENT_SIZE_BYTES) {
          setErrorMessage(`Audio recording size (${formatBytes(blob.size)}) exceeds the maximum limit of 10 MB. Please record a shorter message.`);
          setRecordingState('idle');
          stopStreamTracks();
          return;
        }

        const url = URL.createObjectURL(blob);
        if (audioUrl) {
          URL.revokeObjectURL(audioUrl);
        }
        setAudioBlob(blob);
        setAudioUrl(url);
        setRecordingState('stopped');
        stopStreamTracks();

        if (onRecordingReady) {
          onRecordingReady(blob, language);
        }
      };

      mediaRecorder.onerror = (e) => {
        console.error('MediaRecorder error:', e);
        setErrorMessage('An error occurred during audio recording.');
        stopStreamTracks();
        setRecordingState('idle');
      };

      mediaRecorder.start(250); // Slice data every 250ms
      setDuration(0);
      setRecordingState('recording');
    } catch (err) {
      console.error('Microphone access error:', err);
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setErrorMessage('Microphone access was denied. Please allow microphone permissions in your browser to record consultation audio.');
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        setErrorMessage('No microphone detected. Please connect a microphone or use manual entry.');
      } else {
        setErrorMessage(`Unable to access microphone: ${err.message || 'Unknown error'}`);
      }
      stopStreamTracks();
      setRecordingState('idle');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && recordingState === 'recording') {
      try {
        mediaRecorderRef.current.stop();
      } catch (err) {
        console.warn('Error stopping media recorder:', err);
      }
    }
  };

  const clearRecording = () => {
    if (recordingState === 'recording') {
      stopRecording();
    }
    stopStreamTracks();
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }
    setAudioBlob(null);
    setAudioUrl(null);
    setRecordingState('idle');
    setDuration(0);
    setErrorMessage(null);
    setClinicalNote('');
    setUploadError(null);
    setUploadSuccess(false);
    if (onRecordingReady) {
      onRecordingReady(null, language);
    }
  };

  const handleSaveVoiceAttachment = async () => {
    if (!audioBlob || audioBlob.size === 0) {
      setErrorMessage('Please record consultation audio before saving.');
      return;
    }
    if (!patientId) {
      setErrorMessage('Patient ID is required to save voice attachment.');
      return;
    }

    setIsUploading(true);
    setUploadError(null);
    setUploadSuccess(false);

    try {
      const langObj = SUPPORTED_LANGUAGES.find(l => l.code === language);
      const langLabel = langObj ? langObj.label : language;

      // Backward-compatible language tagging:
      // Since backend Attachment schema has no dedicated language column,
      // language metadata is prefixed to the clinical note.
      const formattedNote = clinicalNote?.trim()
        ? `[${langLabel}] ${clinicalNote.trim()}`
        : `[${langLabel}] Consultation voice recording`;

      const result = await uploadPatientAttachment(patientId, audioBlob, 'voice', formattedNote);
      if (!isMountedRef.current) return;
      setUploadSuccess(true);
      if (onUploadSuccess) {
        onUploadSuccess(result);
      }
      setTimeout(() => {
        if (isMountedRef.current) {
          clearRecording();
        }
      }, 1500);
    } catch (err) {
      console.error('[VoiceRecorder] Attachment upload failed:', err);
      if (isMountedRef.current) {
        setUploadError(err.message || 'Failed to save voice attachment. Please try again.');
      }
    } finally {
      if (isMountedRef.current) {
        setIsUploading(false);
      }
    }
  };

  const handleExtract = () => {
    if (!audioBlob) {
      setErrorMessage('Please record consultation audio first.');
      return;
    }
    if (onExtractRequest) {
      onExtractRequest(audioBlob, language);
    }
  };

  return (
    <div className="voice-recorder-card">
      <div className="voice-recorder-header">
        <div className="voice-title-group">
          <div className="voice-icon-pill">
            <Mic size={18} />
          </div>
          <div>
            <h3 className="voice-title">Consultation Voice Assistant</h3>
            <p className="voice-sub">Speak patient details in your preferred language to auto-populate the CBAC form</p>
          </div>
        </div>

        {/* Language Selection */}
        <div className="voice-lang-selector">
          <label htmlFor="voice-language-select" className="voice-lang-label">
            <Languages size={15} /> Language:
          </label>
          <select
            id="voice-language-select"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            disabled={recordingState === 'recording' || isProcessing}
            className="voice-lang-dropdown"
          >
            {SUPPORTED_LANGUAGES.map(lang => (
              <option key={lang.code} value={lang.code}>
                {lang.label} ({lang.native})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Guidelines Box */}
      <div className="voice-tips-box">
        <Info size={16} className="voice-tips-icon" />
        <div className="voice-tips-text">
          <strong>Speaking Guidance:</strong> Clearly state age, gender, blood pressure (e.g., "130 by 85"), random blood sugar, height, weight, smoking/alcohol habits, and active symptoms.
        </div>
      </div>

      {/* Error Feedback */}
      {errorMessage && (
        <div className="voice-error-banner" role="alert">
          <AlertCircle size={18} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Recording Stage Control */}
      <div className="voice-controls-area">
        {recordingState === 'idle' && (
          <div className="voice-state-idle">
            <button
              type="button"
              onClick={startRecording}
              className="btn-voice-record"
              disabled={isProcessing}
            >
              <Mic size={22} className="mic-icon-btn" />
              <span>Start Recording</span>
            </button>
            <p className="voice-hint">Press the button and speak into your device's microphone</p>
          </div>
        )}

        {recordingState === 'recording' && (
          <div className="voice-state-recording animate-fade-in">
            <div className="recording-indicator">
              <span className="recording-pulse-dot" />
              <span className="recording-label">Recording in progress ({SUPPORTED_LANGUAGES.find(l => l.code === language)?.label})</span>
              <span className="recording-timer">{formatDuration(duration)}</span>
            </div>

            <div className="voice-wave-visualizer">
              <span className="wave-bar bar-1" />
              <span className="wave-bar bar-2" />
              <span className="wave-bar bar-3" />
              <span className="wave-bar bar-4" />
              <span className="wave-bar bar-5" />
            </div>

            <button
              type="button"
              onClick={stopRecording}
              className="btn-voice-stop"
            >
              <Square size={18} />
              <span>Stop Recording</span>
            </button>
          </div>
        )}

        {recordingState === 'stopped' && audioBlob && (
          <div className="voice-state-stopped animate-fade-in">
            <div className="audio-preview-card">
              <div className="audio-preview-meta">
                <Volume2 size={18} className="audio-meta-icon" />
                <span className="audio-meta-name">Consultation Audio ({formatDuration(duration)})</span>
                <span className="audio-meta-size">{formatBytes(audioBlob.size)}</span>
              </div>

              {audioUrl && (
                <audio
                  controls
                  src={audioUrl}
                  className="voice-audio-element"
                  preload="metadata"
                />
              )}
            </div>

            {/* Optional clinical note when uploading directly to patient */}
            {patientId && (
              <div className="voice-note-input-wrap">
                <label htmlFor="voice-clinical-note" className="voice-note-label">
                  Clinical Note / Remarks <span className="optional-text">(Optional)</span>
                </label>
                <input
                  id="voice-clinical-note"
                  type="text"
                  value={clinicalNote}
                  onChange={(e) => setClinicalNote(e.target.value)}
                  placeholder="e.g. Patient consultation remarks, reported symptoms, follow-up advice"
                  className="voice-note-input"
                  disabled={isUploading}
                />
              </div>
            )}

            {/* Upload Feedback */}
            {uploadError && (
              <div className="voice-error-banner" role="alert" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                <AlertCircle size={16} />
                <span>{uploadError}</span>
              </div>
            )}

            {uploadSuccess && (
              <div className="voice-success-banner" role="status">
                <CheckCircle2 size={16} />
                <span>Voice attachment saved successfully for patient {patientId}!</span>
              </div>
            )}

            <div className="voice-actions-row">
              <button
                type="button"
                onClick={clearRecording}
                disabled={isProcessing || isUploading}
                className="btn-voice-secondary"
              >
                <Trash2 size={16} /> Clear
              </button>
              <button
                type="button"
                onClick={startRecording}
                disabled={isProcessing || isUploading}
                className="btn-voice-secondary"
              >
                <RotateCcw size={16} /> Re-record
              </button>

              {patientId && (
                <button
                  type="button"
                  onClick={handleSaveVoiceAttachment}
                  disabled={isUploading || isProcessing || uploadSuccess}
                  className="btn-voice-primary"
                  title="Upload voice recording directly to patient record"
                >
                  {isUploading ? (
                    <>
                      <span className="voice-spinner" /> Saving Attachment...
                    </>
                  ) : (
                    <>
                      <Upload size={16} /> Save Voice Attachment
                    </>
                  )}
                </button>
              )}

              {onExtractRequest && (
                <button
                  type="button"
                  onClick={handleExtract}
                  disabled={isProcessing || isUploading}
                  className="btn-voice-primary"
                >
                  {isProcessing ? (
                    <>
                      <span className="voice-spinner" /> Processing Consultation...
                    </>
                  ) : (
                    <>
                      <Sparkles size={18} /> Extract CBAC Fields
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VoiceRecorder;

