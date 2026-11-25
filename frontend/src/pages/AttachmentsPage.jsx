import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Paperclip,
  Search,
  Users,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  AlertCircle,
  X,
  User,
  UploadCloud
} from 'lucide-react';
import { getPatients } from '../services/api';
import { getAuthToken } from '../services/auth';
import PatientAttachments from '../components/PatientAttachments';
import './AttachmentsPage.css';

const AttachmentsPage = () => {
  const location = useLocation();
  const token = getAuthToken();

  // Patients list state
  const [patients, setPatients] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [isLoadingPatients, setIsLoadingPatients] = useState(true);
  const [patientError, setPatientError] = useState(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Selected patient state
  const [selectedPatient, setSelectedPatient] = useState(null);

  // Fetch paginated patients
  useEffect(() => {
    let ignore = false;
    const fetchPatients = async () => {
      setIsLoadingPatients(true);
      setPatientError(null);
      try {
        const data = await getPatients({
          page,
          limit: 15,
          q: activeSearch
        }, token);
        if (!ignore) {
          const items = data.items || [];
          setPatients(items);
          setTotal(data.total || 0);
          setTotalPages(data.total_pages || 1);

          // If route state passed a patientId and none selected yet, auto-select it
          if (location.state?.patientId) {
            const match = items.find(p => p.patient_id === location.state.patientId);
            if (match) {
              setSelectedPatient(match);
            } else {
              setSelectedPatient({
                patient_id: location.state.patientId,
                name: location.state.patientName || location.state.patientId
              });
            }
          }
        }
      } catch (err) {
        if (!ignore) {
          console.error('[AttachmentsPage] Failed to load patients:', err);
          setPatientError(err.message || 'Could not load patient directory.');
        }
      } finally {
        if (!ignore) {
          setIsLoadingPatients(false);
        }
      }
    };

    fetchPatients();
    return () => {
      ignore = true;
    };
  }, [page, activeSearch, refreshTrigger, token, location.state]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setActiveSearch(searchQuery.trim());
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setActiveSearch('');
    setPage(1);
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'N/A';
    try {
      return new Date(dateStr).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="attachments-page-container">
      {/* Page Header */}
      <div className="attachments-page-header">
        <div className="header-text-group">
          <div className="header-pill">
            <Paperclip size={16} />
            <span>Multimodal Clinical Repository</span>
          </div>
          <h1 className="header-title">Patient Clinical Attachments</h1>
          <p className="header-subtitle">
            Manage audio voice notes, consultation transcripts, clinical lesion images, and medical PDF documents across all registered patients.
          </p>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="attachments-layout">
        {/* Left Column: Searchable Patient Directory */}
        <aside className="patient-directory-pane">
          <div className="directory-header">
            <div className="directory-title-row">
              <Users size={18} className="text-blue" />
              <h3>Select Patient</h3>
              <span className="directory-count-badge">{total} registered</span>
            </div>

            {/* Search form */}
            <form onSubmit={handleSearchSubmit} className="directory-search-form">
              <div className="dir-search-wrap">
                <Search size={15} className="dir-search-icon" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by ID or name..."
                  className="dir-search-input"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="dir-search-clear"
                    title="Clear"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Directory Patient List */}
          <div className="directory-list-wrap">
            {isLoadingPatients ? (
              <div className="directory-loading">
                <RefreshCw size={20} className="spinner text-blue" />
                <span>Loading directory...</span>
              </div>
            ) : patientError ? (
              <div className="directory-error">
                <AlertCircle size={18} className="text-danger" />
                <p>{patientError}</p>
                <button
                  type="button"
                  onClick={() => setRefreshTrigger(t => t + 1)}
                  className="btn-dir-retry"
                >
                  Retry
                </button>
              </div>
            ) : patients.length === 0 ? (
              <div className="directory-empty">
                <Users size={24} className="text-muted" />
                <p>No patients found{activeSearch ? ` matching "${activeSearch}"` : ''}</p>
              </div>
            ) : (
              <div className="directory-patient-items">
                {patients.map((p) => {
                  const isSelected = selectedPatient?.patient_id === p.patient_id;
                  return (
                    <button
                      key={p.patient_id}
                      type="button"
                      onClick={() => setSelectedPatient(p)}
                      className={`patient-dir-card ${isSelected ? 'selected' : ''}`}
                    >
                      <div className="dir-card-top">
                        <span className="dir-patient-id">{p.patient_id}</span>
                        <span className="dir-att-count">
                          <Paperclip size={12} /> {p.attachment_count || 0}
                        </span>
                      </div>
                      <div className="dir-patient-name">{p.name || 'Unnamed Patient'}</div>
                      <div className="dir-patient-meta">
                        {p.gender ? p.gender.toUpperCase() : 'N/A'} • {p.age ? `${p.age} yrs` : 'Age N/A'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Directory Pagination Controls */}
          {totalPages > 1 && (
            <div className="directory-pagination">
              <button
                type="button"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page <= 1 || isLoadingPatients}
                className="btn-dir-nav"
                aria-label="Previous Page"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="dir-page-text">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || isLoadingPatients}
                className="btn-dir-nav"
                aria-label="Next Page"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </aside>

        {/* Right Column: Patient Attachment Workspace */}
        <main className="attachments-workspace-pane">
          {selectedPatient ? (
            <div className="workspace-content animate-fade-in">
              {/* Patient Banner */}
              <div className="workspace-patient-banner">
                <div className="banner-profile">
                  <div className="banner-avatar">
                    <User size={24} />
                  </div>
                  <div>
                    <div className="banner-title-row">
                      <h2 className="banner-patient-name">{selectedPatient.name || 'Unnamed Patient'}</h2>
                      <span className="banner-patient-id">{selectedPatient.patient_id}</span>
                    </div>
                    <div className="banner-demographics">
                      <span>Demographics: <strong>{selectedPatient.gender ? selectedPatient.gender.toUpperCase() : 'N/A'} • {selectedPatient.age || 'N/A'} years</strong></span>
                      {selectedPatient.created_at && (
                        <>
                          <span>&bull;</span>
                          <span>Registered: <strong>{formatDate(selectedPatient.created_at)}</strong></span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Patient Attachments Component (Cleanly isolated by key) */}
              <PatientAttachments
                key={selectedPatient.patient_id}
                patientId={selectedPatient.patient_id}
              />
            </div>
          ) : (
            <div className="workspace-placeholder">
              <UploadCloud size={48} className="placeholder-icon" />
              <h3>Select a Patient</h3>
              <p>
                Choose a registered patient from the directory on the left to view, download, or upload their clinical attachments (audio voice notes, images, or PDF medical reports).
              </p>
              {patients.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedPatient(patients[0])}
                  className="btn-select-first"
                >
                  Select First Patient ({patients[0].name || patients[0].patient_id})
                </button>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default AttachmentsPage;
