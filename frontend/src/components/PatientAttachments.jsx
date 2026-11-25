import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Paperclip,
  Upload,
  FileText,
  Image as ImageIcon,
  Mic,
  Download,
  Eye,
  Trash2,
  X,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Camera,
  Calendar,
  User
} from 'lucide-react';
import {
  getPatientAttachments,
  uploadPatientAttachment,
  getAttachmentBlob,
  deleteAttachment,
  formatBytes,
  MAX_ATTACHMENT_SIZE_BYTES,
  ALLOWED_IMAGE_MIMES,
  ALLOWED_DOC_MIMES
} from '../services/attachmentService';
import VoiceRecorder from './VoiceRecorder';
import './PatientAttachments.css';

/**
 * Reusable Patient Attachments Component
 * Supports:
 * - Listing patient attachments (voice, images, PDFs)
 * - Authenticated file download and inline viewing (with URL.revokeObjectURL cleanup)
 * - Uploading clinical images (JPEG/PNG) and documents (PDF) up to 10 MB with preview
 * - Audio playback preview for voice notes
 */
const PatientAttachments = ({ patientId, readOnly = false, initialAttachments = null }) => {
  const [attachments, setAttachments] = useState(initialAttachments || []);
  const [isLoading, setIsLoading] = useState(!initialAttachments && Boolean(patientId));
  const [listError, setListError] = useState(null);
  const [prevPatientId, setPrevPatientId] = useState(patientId);

  // Clear stale state during render if patientId changes without a full remount
  if (patientId !== prevPatientId) {
    setPrevPatientId(patientId);
    setAttachments(initialAttachments || []);
    setIsLoading(!initialAttachments && Boolean(patientId));
    setListError(null);
  }

  // Upload modal state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState('file'); // 'file' | 'voice'
  const [selectedFile, setSelectedFile] = useState(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState(null);
  const [fileKind, setFileKind] = useState('image'); // 'image' | 'document'
  const [clinicalNote, setClinicalNote] = useState('');
  const [uploadError, setUploadError] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(false);

  // Viewing/Preview modal state
  const [viewingAttachment, setViewingAttachment] = useState(null);
  const [viewingBlobUrl, setViewingBlobUrl] = useState(null);
  const [isViewingLoading, setIsViewingLoading] = useState(false);
  const [viewingError, setViewingError] = useState(null);

  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Revoke preview blob URLs on cleanup
  useEffect(() => {
    return () => {
      if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
      if (viewingBlobUrl) URL.revokeObjectURL(viewingBlobUrl);
    };
  }, [filePreviewUrl, viewingBlobUrl]);

  // Handle Escape key to dismiss active modals
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (viewingAttachment) {
          if (viewingBlobUrl) URL.revokeObjectURL(viewingBlobUrl);
          setViewingBlobUrl(null);
          setViewingAttachment(null);
          setViewingError(null);
        } else if (isUploadOpen && !isUploading) {
          setIsUploadOpen(false);
          setUploadError(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewingAttachment, viewingBlobUrl, isUploadOpen, isUploading]);

  // Categorize API errors into clear, actionable UI states
  const categorizeError = useCallback((err) => {
    if (err.status === 404 || err.code === 'patient_not_found') {
      return {
        type: 'not_found',
        title: 'Patient Not Registered',
        message: `Patient ID '${patientId}' is not registered on the backend server. Attachments can only be viewed and uploaded for registered patients.`
      };
    }
    if (err.status === 401) {
      return {
        type: 'unauthorized',
        title: 'Session Expired',
        message: 'Your login session has expired. Please log in again to access patient attachments.'
      };
    }
    if (err.status === 403) {
      return {
        type: 'forbidden',
        title: 'Access Restricted',
        message: 'You do not have permission to access attachments for this patient record.'
      };
    }
    if (err.message && (/network/i.test(err.message) || /fetch/i.test(err.message))) {
      return {
        type: 'network',
        title: 'Connection Error',
        message: 'Unable to connect to the server. Please check your network connection and retry.'
      };
    }
    return {
      type: 'server_error',
      title: 'Error Loading Attachments',
      message: err.message || 'An unexpected error occurred while loading attachments.'
    };
  }, [patientId]);

  // Reload attachments after an upload
  const reloadAttachments = useCallback(async () => {
    if (!patientId) return;
    setIsLoading(true);
    setListError(null);
    try {
      const data = await getPatientAttachments(patientId);
      if (!isMountedRef.current) return;
      setAttachments(data);
    } catch (err) {
      console.warn('[PatientAttachments] Failed to load attachments:', err);
      if (!isMountedRef.current) return;
      setListError(categorizeError(err));
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [patientId, categorizeError]);

  useEffect(() => {
    let ignore = false;
    if (patientId && !initialAttachments) {
      getPatientAttachments(patientId)
        .then((data) => {
          if (!ignore && isMountedRef.current) {
            setAttachments(data);
            setIsLoading(false);
          }
        })
        .catch((err) => {
          if (!ignore && isMountedRef.current) {
            console.warn('[PatientAttachments] Failed to load attachments:', err);
            setListError(categorizeError(err));
            setIsLoading(false);
          }
        });
    }
    return () => {
      ignore = true;
    };
  }, [patientId, initialAttachments, categorizeError]);

  // Handle local file selection with preview
  const handleFileSelect = (file) => {
    setUploadError(null);
    setUploadSuccess(false);

    if (!file) return;

    // Validate size limit (10 MB)
    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setUploadError(`File size (${formatBytes(file.size)}) exceeds the maximum limit of 10 MB.`);
      return;
    }

    if (file.size === 0) {
      setUploadError('Selected file is empty.');
      return;
    }

    // Determine kind based on MIME
    const mime = file.type?.toLowerCase();
    let kind;
    if (ALLOWED_DOC_MIMES.includes(mime) || file.name?.toLowerCase().endsWith('.pdf')) {
      kind = 'document';
    } else if (ALLOWED_IMAGE_MIMES.includes(mime) || /\.(jpe?g|png)$/i.test(file.name)) {
      kind = 'image';
    } else {
      setUploadError('Unsupported file type. Please upload a JPEG, PNG image, or PDF document.');
      return;
    }

    if (filePreviewUrl) {
      URL.revokeObjectURL(filePreviewUrl);
    }

    const previewUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setFilePreviewUrl(previewUrl);
    setFileKind(kind);
  };

  const clearSelectedFile = () => {
    if (filePreviewUrl) {
      URL.revokeObjectURL(filePreviewUrl);
    }
    setSelectedFile(null);
    setFilePreviewUrl(null);
    setUploadError(null);
    setClinicalNote('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  // Submit upload
  const handleUploadSubmit = async (e) => {
    if (e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
    }
    if (!selectedFile) {
      setUploadError('Please select a file to upload.');
      return;
    }
    if (!patientId) {
      setUploadError('Patient ID is required before uploading attachments.');
      return;
    }

    setIsUploading(true);
    setUploadError(null);

    try {
      await uploadPatientAttachment(patientId, selectedFile, fileKind, clinicalNote);
      if (!isMountedRef.current) return;
      setUploadSuccess(true);
      clearSelectedFile();
      await reloadAttachments();
      setTimeout(() => {
        if (isMountedRef.current) {
          setIsUploadOpen(false);
          setUploadSuccess(false);
        }
      }, 1000);
    } catch (err) {
      console.error('[PatientAttachments] Upload error:', err);
      if (isMountedRef.current) {
        setUploadError(err.message || 'Failed to upload attachment.');
      }
    } finally {
      if (isMountedRef.current) {
        setIsUploading(false);
      }
    }
  };

  // Open attachment for viewing
  const handleViewAttachment = async (att) => {
    setViewingAttachment(att);
    setIsViewingLoading(true);
    setViewingError(null);
    if (viewingBlobUrl) {
      URL.revokeObjectURL(viewingBlobUrl);
      setViewingBlobUrl(null);
    }

    try {
      const { blob } = await getAttachmentBlob(att.id);
      if (!isMountedRef.current) return;
      const url = URL.createObjectURL(blob);
      setViewingBlobUrl(url);
    } catch (err) {
      console.error('[PatientAttachments] View error:', err);
      if (isMountedRef.current) {
        setViewingError(err.message || 'Could not fetch attachment stream.');
      }
    } finally {
      if (isMountedRef.current) {
        setIsViewingLoading(false);
      }
    }
  };

  const handleDownloadAttachment = async (att) => {
    try {
      const { blob, filename } = await getAttachmentBlob(att.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || att.original_filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      console.error('[PatientAttachments] Download error:', err);
      alert(err.message || 'Failed to download attachment');
    }
  };

  const handleDeleteAttachment = async (att) => {
    if (!window.confirm(`Are you sure you want to delete "${att.original_filename}"?`)) {
      return;
    }
    try {
      await deleteAttachment(att.id);
      await reloadAttachments();
    } catch (err) {
      console.error('[PatientAttachments] Delete error:', err);
      alert(err.message || 'Failed to delete attachment. Only the uploader or a supervisor can delete attachments.');
    }
  };

  const closeViewer = () => {
    if (viewingBlobUrl) {
      URL.revokeObjectURL(viewingBlobUrl);
      setViewingBlobUrl(null);
    }
    setViewingAttachment(null);
    setViewingError(null);
  };

  const getKindBadge = (kind) => {
    switch (kind) {
      case 'voice':
        return <span className="att-kind-badge kind-voice"><Mic size={12} /> Voice</span>;
      case 'document':
        return <span className="att-kind-badge kind-doc"><FileText size={12} /> Document</span>;
      case 'image':
      default:
        return <span className="att-kind-badge kind-image"><ImageIcon size={12} /> Image</span>;
    }
  };

  const formatDate = (isoString) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return isoString;
    }
  };

  return (
    <div className="patient-attachments-card">
      <div className="attachments-header">
        <div className="attachments-title-group">
          <div className="attachments-icon-box">
            <Paperclip size={18} />
          </div>
          <div>
            <h3 className="attachments-title">Clinical Attachments & Documents</h3>
            <p className="attachments-sub">
              Upload and review medical records, prescriptions, prior lab reports, and voice notes
            </p>
          </div>
        </div>

        {!readOnly && listError?.type !== 'not_found' && (
          <button
            type="button"
            onClick={() => {
              setIsUploadOpen(true);
              setUploadSuccess(false);
              setUploadError(null);
            }}
            className="btn-add-attachment"
          >
            <Upload size={16} /> Add Attachment
          </button>
        )}
      </div>

      {/* Error state */}
      {listError && (
        <div className={`att-error-state att-error-${listError.type || 'generic'}`} role="alert">
          <AlertCircle size={18} className="att-error-icon" />
          <div className="att-error-content">
            <strong className="att-error-title">{listError.title || 'Error Loading Attachments'}</strong>
            <p className="att-error-desc">{listError.message || String(listError)}</p>
          </div>
          {listError.type !== 'not_found' && listError.type !== 'forbidden' && (
            <button type="button" onClick={reloadAttachments} className="att-btn-retry">
              <RefreshCw size={13} /> Retry
            </button>
          )}
        </div>
      )}

      {/* Loading state */}
      {isLoading && (
        <div className="att-loading-state">
          <RefreshCw size={18} className="spinner" />
          <span>Loading patient attachments...</span>
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !listError && attachments.length === 0 && (
        <div className="att-empty-state">
          <FileText size={28} className="att-empty-icon" />
          <h4 className="att-empty-title">No Attachments Found</h4>
          <p className="att-empty-desc">
            No clinical photos, prescriptions, or documents have been attached for this patient yet.
          </p>
        </div>
      )}

      {/* Attachments List */}
      {!isLoading && attachments.length > 0 && (
        <div className="attachments-list-grid">
          {attachments.map((att) => (
            <div key={att.id} className="attachment-item-card">
              <div className="att-item-header">
                <div className="att-file-type-icon">
                  {att.kind === 'voice' ? <Mic size={20} /> : att.kind === 'document' ? <FileText size={20} /> : <ImageIcon size={20} />}
                </div>
                <div className="att-item-main-info">
                  <div className="att-filename-row">
                    <span className="att-filename" title={att.original_filename}>{att.original_filename}</span>
                    {getKindBadge(att.kind)}
                  </div>
                  <div className="att-meta-row">
                    <span>{formatBytes(att.size_bytes)}</span>
                    <span>&bull;</span>
                    <span><Calendar size={11} style={{ display: 'inline', verticalAlign: 'middle' }} /> {formatDate(att.created_at)}</span>
                    {att.uploaded_by && (
                      <>
                        <span>&bull;</span>
                        <span><User size={11} style={{ display: 'inline', verticalAlign: 'middle' }} /> {att.uploaded_by}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {att.note && (
                <div className="att-note-box">
                  <strong>Clinical Note:</strong> {att.note}
                </div>
              )}

              <div className="att-item-actions">
                <button
                  type="button"
                  onClick={() => handleViewAttachment(att)}
                  className="att-action-btn btn-view"
                >
                  <Eye size={14} /> View / Play
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadAttachment(att)}
                  className="att-action-btn btn-download"
                  title="Download attachment"
                >
                  <Download size={14} /> Download
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => handleDeleteAttachment(att)}
                    className="att-action-btn btn-delete"
                    title="Delete attachment"
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Upload Attachment Modal */}
      {isUploadOpen && (
        <div className="modal-backdrop" onClick={() => !isUploading && setIsUploadOpen(false)} role="presentation">
          <div className="att-modal-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <header className="att-modal-header">
              <h3 className="att-modal-title">Upload Clinical Attachment</h3>
              <button
                type="button"
                className="att-modal-close"
                onClick={() => !isUploading && setIsUploadOpen(false)}
                disabled={isUploading}
              >
                <X size={18} />
              </button>
            </header>

            {/* Upload Category Tabs: Photo / Document vs Record Voice */}
            <div className="att-upload-tabs">
              <button
                type="button"
                className={`att-upload-tab-btn ${uploadMode === 'file' ? 'active' : ''}`}
                onClick={() => { setUploadMode('file'); setUploadError(null); }}
                disabled={isUploading}
              >
                <ImageIcon size={15} />
                <span>Upload Photo / Document</span>
              </button>
              <button
                type="button"
                className={`att-upload-tab-btn ${uploadMode === 'voice' ? 'active' : ''}`}
                onClick={() => { setUploadMode('voice'); setUploadError(null); }}
                disabled={isUploading}
              >
                <Mic size={15} />
                <span>Record Voice Note</span>
              </button>
            </div>

            {uploadMode === 'voice' ? (
              <div className="att-voice-tab-content">
                <VoiceRecorder
                  patientId={patientId}
                  onUploadSuccess={async () => {
                    setUploadSuccess(true);
                    await reloadAttachments();
                    setTimeout(() => {
                      setIsUploadOpen(false);
                      setUploadSuccess(false);
                    }, 1200);
                  }}
                />
              </div>
            ) : (
              <div
                className="att-modal-body"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
              >
                {uploadSuccess && (
                  <div className="att-success-alert">
                    <CheckCircle2 size={16} /> Attachment uploaded successfully!
                  </div>
                )}

                {uploadError && (
                  <div className="att-error-state" role="alert">
                    <AlertCircle size={16} /> {uploadError}
                  </div>
                )}

              {/* File Drop / Select Area */}
              {!selectedFile ? (
                <div className="att-dropzone">
                  <FileText size={36} className="dropzone-icon" />
                  <p className="dropzone-title">Select Clinical Document or Image</p>
                  <p className="dropzone-sub">Supported formats: JPEG, PNG, PDF (Max 10 MB)</p>

                  <div className="dropzone-btn-row">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="btn-browse-file"
                    >
                      <Upload size={16} /> Browse Files
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="btn-camera-capture"
                    >
                      <Camera size={16} /> Capture Photo
                    </button>
                  </div>

                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={(e) => handleFileSelect(e.target.files?.[0])}
                    accept="image/jpeg,image/png,application/pdf"
                    style={{ display: 'none' }}
                  />
                  <input
                    type="file"
                    ref={cameraInputRef}
                    onChange={(e) => handleFileSelect(e.target.files?.[0])}
                    accept="image/*"
                    capture="environment"
                    style={{ display: 'none' }}
                  />
                </div>
              ) : (
                <div className="att-file-selected-card">
                  <div className="selected-meta-row">
                    <div className="selected-icon">
                      {fileKind === 'document' ? <FileText size={24} /> : <ImageIcon size={24} />}
                    </div>
                    <div className="selected-details">
                      <div className="selected-name">{selectedFile.name}</div>
                      <div className="selected-size">{formatBytes(selectedFile.size)} &bull; {fileKind.toUpperCase()}</div>
                    </div>
                    <button
                      type="button"
                      onClick={clearSelectedFile}
                      disabled={isUploading}
                      className="btn-remove-selected"
                      title="Remove file"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  {/* Pre-upload safe preview */}
                  {fileKind === 'image' && filePreviewUrl && (
                    <div className="file-preview-wrap">
                      <img src={filePreviewUrl} alt="Upload preview" className="image-preview" />
                    </div>
                  )}

                  {fileKind === 'document' && (
                    <div className="pdf-preview-pill">
                      <FileText size={20} />
                      <span>PDF Document ready for secure upload ({formatBytes(selectedFile.size)})</span>
                    </div>
                  )}
                </div>
              )}

              {/* Optional Clinical Note */}
              <div className="att-form-field">
                <label htmlFor="att-clinical-note" className="att-label">
                  Clinical Note / Description <span className="optional-text">(Optional)</span>
                </label>
                <textarea
                  id="att-clinical-note"
                  rows="2"
                  value={clinicalNote}
                  onChange={(e) => setClinicalNote(e.target.value)}
                  placeholder="e.g. Follow-up prescription from CHC, ECG report, or physical lesion photo"
                  className="att-textarea"
                  disabled={isUploading}
                />
              </div>

              <div className="att-modal-footer">
                <button
                  type="button"
                  onClick={() => setIsUploadOpen(false)}
                  disabled={isUploading}
                  className="att-btn-cancel"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleUploadSubmit}
                  disabled={!selectedFile || isUploading}
                  className="att-btn-upload"
                >
                  {isUploading ? (
                    <>
                      <RefreshCw size={15} className="spinner" /> Uploading...
                    </>
                  ) : (
                    <>
                      <Upload size={15} /> Upload Attachment
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
          </div>
        </div>
      )}

      {/* Authenticated Attachment Viewer Modal */}
      {viewingAttachment && (
        <div className="modal-backdrop" onClick={closeViewer} role="presentation">
          <div className="att-viewer-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <header className="att-viewer-header">
              <div className="viewer-title-group">
                <span className="viewer-filename">{viewingAttachment.original_filename}</span>
                {getKindBadge(viewingAttachment.kind)}
              </div>
              <div className="viewer-actions">
                {viewingBlobUrl && (
                  <a
                    href={viewingBlobUrl}
                    download={viewingAttachment.original_filename}
                    className="viewer-download-link"
                    title="Download original file"
                  >
                    <Download size={16} /> Download
                  </a>
                )}
                <button
                  type="button"
                  onClick={closeViewer}
                  className="att-modal-close"
                  aria-label="Close viewer"
                >
                  <X size={20} />
                </button>
              </div>
            </header>

            <div className="att-viewer-body">
              {isViewingLoading && (
                <div className="viewer-loading">
                  <RefreshCw size={24} className="spinner" />
                  <span>Loading attachment stream...</span>
                </div>
              )}

              {viewingError && (
                <div className="att-error-state" role="alert">
                  <AlertCircle size={18} />
                  <span>{viewingError}</span>
                </div>
              )}

              {!isViewingLoading && viewingBlobUrl && (
                <>
                  {viewingAttachment.kind === 'image' && (
                    <div className="viewer-image-wrap">
                      <img src={viewingBlobUrl} alt={viewingAttachment.original_filename} className="viewer-image" />
                    </div>
                  )}

                  {viewingAttachment.kind === 'voice' && (
                    <div className="viewer-audio-wrap">
                      <Mic size={36} className="viewer-audio-icon" />
                      <audio controls autoPlay src={viewingBlobUrl} className="viewer-audio-player" />
                    </div>
                  )}

                  {viewingAttachment.kind === 'document' && (
                    <div className="viewer-pdf-wrap">
                      <iframe
                        src={viewingBlobUrl}
                        title={viewingAttachment.original_filename}
                        className="viewer-pdf-frame"
                      />
                    </div>
                  )}

                  {viewingAttachment.note && (
                    <div className="viewer-note-footer">
                      <strong>Clinical Note:</strong> {viewingAttachment.note}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PatientAttachments;

