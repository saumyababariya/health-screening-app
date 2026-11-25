import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Users,
  Search,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  AlertCircle,
  Clock,
  X,
  ChevronDown,
  ChevronUp,
  History,
  FileClock,
  Plus
} from 'lucide-react';
import { getPatients, getPatientHistory } from '../services/api';
import { getAuthToken } from '../services/auth';
import './PatientHistory.css';

const PatientHistory = () => {
  const navigate = useNavigate();
  const token = getAuthToken();

  // Patients list state
  const [patients, setPatients] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const limit = 20;
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Selected patient & longitudinal history state
  const [selectedPatientId, setSelectedPatientId] = useState(null);
  const [patientHistoryData, setPatientHistoryData] = useState(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState(null);
  const [expandedScreeningId, setExpandedScreeningId] = useState(null);

  // Fetch paginated patients
  useEffect(() => {
    let ignore = false;
    const fetchPatients = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const data = await getPatients({
          page,
          limit,
          q: activeSearch
        }, token);
        if (!ignore) {
          setPatients(data.items || []);
          setTotal(data.total || 0);
          setTotalPages(data.total_pages || 1);
        }
      } catch (err) {
        if (!ignore) {
          console.error('[PatientHistory] Failed to load patients:', err);
          setError(err.message || 'Failed to load patient records. Please retry.');
        }
      } finally {
        if (!ignore) {
          setIsLoading(false);
        }
      }
    };

    fetchPatients();
    return () => {
      ignore = true;
    };
  }, [page, limit, activeSearch, refreshTrigger, token]);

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

  // Open longitudinal patient history
  const handleSelectPatient = async (patient) => {
    setSelectedPatientId(patient.patient_id);
    setIsLoadingHistory(true);
    setHistoryError(null);
    setPatientHistoryData(null);
    setExpandedScreeningId(null);

    try {
      const hist = await getPatientHistory(patient.patient_id, token);
      setPatientHistoryData(hist);
    } catch (err) {
      console.error('[PatientHistory] Failed to load patient history:', err);
      setHistoryError(err.message || 'Could not retrieve screening history.');
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleCloseHistoryModal = () => {
    setSelectedPatientId(null);
    setPatientHistoryData(null);
    setHistoryError(null);
  };

  const toggleScreeningExpand = (id) => {
    setExpandedScreeningId(prev => (prev === id ? null : id));
  };

  const renderRiskBadge = (level) => {
    const l = (level || 'Unknown').toLowerCase();
    let badgeClass = 'badge-low';
    if (l === 'high') badgeClass = 'badge-high';
    else if (l === 'medium') badgeClass = 'badge-medium';
    return (
      <span className={`hist-risk-badge ${badgeClass}`}>
        {level || 'Unknown'}
      </span>
    );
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

  const formatDateTime = (dateStr) => {
    if (!dateStr) return 'N/A';
    try {
      return new Date(dateStr).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="patient-history-page">
      {/* Page Header */}
      <div className="history-page-header">
        <div className="header-title-group">
          <div className="header-icon-pill">
            <Users size={20} className="text-blue" />
            <span>Community Patient Registry</span>
          </div>
          <h1 className="history-main-title">Patient Screening History</h1>
          <p className="history-sub-title">
            Browse all registered patients in the community, review longitudinal health records, and track chronic disease risk.
          </p>
        </div>

        <div className="header-actions">
          <Link to="/screening" className="btn-new-screening-history">
            <Plus size={18} />
            <span>New Patient Screening</span>
          </Link>
        </div>
      </div>

      {/* Search and Filters Bar */}
      <div className="history-controls-card">
        <form onSubmit={handleSearchSubmit} className="history-search-form">
          <div className="search-input-wrapper">
            <Search size={18} className="search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Patient ID (e.g. P-1364) or Patient Name..."
              className="history-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="btn-clear-search"
                title="Clear search"
              >
                <X size={16} />
              </button>
            )}
          </div>
          <button type="submit" className="btn-search-submit">
            Search
          </button>
        </form>

        <div className="history-stats-pill">
          <span>Total Registered: <strong>{total}</strong> patients</span>
          {activeSearch && (
            <span className="search-tag-pill">
              Filtered by: "{activeSearch}"
              <button type="button" onClick={handleClearSearch} className="btn-tag-remove">×</button>
            </span>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      {isLoading ? (
        <div className="history-loading-card">
          <RefreshCw size={28} className="spinner text-blue" />
          <p>Loading patient directory...</p>
        </div>
      ) : error ? (
        <div className="history-error-card" role="alert">
          <AlertCircle size={28} className="text-danger" />
          <h3>Could not load patient registry</h3>
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setRefreshTrigger(t => t + 1)}
            className="btn-retry-history"
          >
            <RefreshCw size={16} /> Retry
          </button>
        </div>
      ) : patients.length === 0 ? (
        <div className="history-empty-card">
          <Users size={40} className="empty-icon" />
          <h3>No patients found</h3>
          <p>
            {activeSearch
              ? `No registered patients match your search "${activeSearch}". Try another keyword or clear the search filter.`
              : 'There are currently no patients registered in the database.'}
          </p>
          {activeSearch && (
            <button
              type="button"
              onClick={handleClearSearch}
              className="btn-clear-filters"
            >
              Clear Search Filter
            </button>
          )}
        </div>
      ) : (
        <div className="patients-table-container">
          <table className="patients-data-table">
            <thead>
              <tr>
                <th>Patient ID</th>
                <th>Full Name</th>
                <th>Demographics</th>
                <th>Registered On</th>
                <th>Screening Visits</th>
                <th>Latest Screening</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {patients.map((patient) => (
                <tr key={patient.patient_id} className="patient-row">
                  <td>
                    <span className="patient-id-badge">{patient.patient_id}</span>
                  </td>
                  <td>
                    <strong className="patient-name-text">{patient.name || 'Unnamed Patient'}</strong>
                  </td>
                  <td>
                    <span className="demographics-text">
                      {patient.gender ? patient.gender.charAt(0).toUpperCase() + patient.gender.slice(1) : 'N/A'}, {patient.age ? `${patient.age} yrs` : 'Age N/A'}
                    </span>
                  </td>
                  <td>
                    <span className="date-text">{formatDate(patient.created_at)}</span>
                  </td>
                  <td>
                    <span className={`visit-count-pill ${patient.screening_count > 0 ? 'has-visits' : 'zero-visits'}`}>
                      {patient.screening_count} {patient.screening_count === 1 ? 'visit' : 'visits'}
                    </span>
                  </td>
                  <td>
                    <span className="date-text">{formatDate(patient.latest_screening_date)}</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      onClick={() => handleSelectPatient(patient)}
                      className="btn-view-patient-history"
                    >
                      <History size={14} />
                      <span>View History</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Pagination Controls */}
          <div className="history-pagination-bar">
            <div className="pagination-info">
              Showing <strong>{patients.length > 0 ? (page - 1) * limit + 1 : 0}</strong>–<strong>{Math.min(page * limit, total)}</strong> of <strong>{total}</strong> patients
            </div>

            <div className="pagination-controls">
              <button
                type="button"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page <= 1 || isLoading}
                className="btn-page-nav"
                aria-label="Previous Page"
              >
                <ChevronLeft size={16} /> Previous
              </button>

              <span className="page-indicator">
                Page <strong>{page}</strong> of <strong>{totalPages}</strong>
              </span>

              <button
                type="button"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || isLoading}
                className="btn-page-nav"
                aria-label="Next Page"
              >
                Next <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Longitudinal Patient History Modal */}
      {selectedPatientId && (
        <div className="modal-backdrop" onClick={handleCloseHistoryModal} role="presentation">
          <div className="history-modal-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <header className="history-modal-header">
              <div className="modal-title-group">
                <History size={20} className="modal-title-icon" />
                <div>
                  <h2 className="modal-title">
                    {patientHistoryData?.name || selectedPatientId}
                  </h2>
                  <span className="modal-patient-id">ID: {selectedPatientId}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseHistoryModal}
                className="btn-close-modal"
                aria-label="Close dialog"
              >
                <X size={20} />
              </button>
            </header>

            <div className="history-modal-body">
              {isLoadingHistory ? (
                <div className="modal-loading-state">
                  <RefreshCw size={24} className="spinner text-blue" />
                  <p>Loading longitudinal history for {selectedPatientId}...</p>
                </div>
              ) : historyError ? (
                <div className="modal-error-state" role="alert">
                  <AlertCircle size={24} className="text-danger" />
                  <p>{historyError}</p>
                </div>
              ) : patientHistoryData ? (
                <div className="history-modal-content">
                  {/* Patient Demographic Summary Card */}
                  <div className="patient-demographic-summary">
                    <div className="demo-item">
                      <span className="demo-label">Full Name</span>
                      <strong className="demo-value">{patientHistoryData.name || 'N/A'}</strong>
                    </div>
                    <div className="demo-item">
                      <span className="demo-label">Demographics</span>
                      <strong className="demo-value">
                        {patientHistoryData.gender ? patientHistoryData.gender.toUpperCase() : 'N/A'} • {patientHistoryData.age || 'N/A'} years
                      </strong>
                    </div>
                    <div className="demo-item">
                      <span className="demo-label">Total Screenings</span>
                      <strong className="demo-value">{patientHistoryData.screenings?.length || 0} Visits</strong>
                    </div>
                    <div className="demo-item">
                      <span className="demo-label">Registered Since</span>
                      <strong className="demo-value">{formatDate(patientHistoryData.created_at)}</strong>
                    </div>
                  </div>

                  {/* Longitudinal Visits Timeline / Table */}
                  <div className="screenings-section">
                    <div className="screenings-section-header">
                      <h3>Longitudinal Screening Visits</h3>
                      <button
                        type="button"
                        onClick={() => {
                          handleCloseHistoryModal();
                          navigate('/screening');
                        }}
                        className="btn-new-visit-for-patient"
                      >
                        <Plus size={14} /> New Visit for this Patient
                      </button>
                    </div>

                    {(!patientHistoryData.screenings || patientHistoryData.screenings.length === 0) ? (
                      <div className="screenings-empty-state">
                        <FileClock size={28} className="empty-clock-icon" />
                        <div>
                          <strong>No prior screening records found for this patient</strong>
                          <p>
                            This patient is registered in the database, but no completed CBAC screening records have been uploaded yet.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="screenings-list">
                        {patientHistoryData.screenings.map((sc, index) => {
                          const isExpanded = expandedScreeningId === (sc.screening_id || index);
                          return (
                            <div key={sc.screening_id || index} className="screening-card">
                              <div
                                className="screening-summary-row"
                                onClick={() => toggleScreeningExpand(sc.screening_id || index)}
                              >
                                <div className="screening-meta-col">
                                  <span className="screening-badge">Visit #{patientHistoryData.screenings.length - index}</span>
                                  <span className="screening-date-text">
                                    <Clock size={14} /> {formatDateTime(sc.screening_date)}
                                  </span>
                                  <span className="screening-id-text">ID: {sc.screening_id}</span>
                                </div>

                                <div className="screening-vitals-col">
                                  <div>BP: <strong>{sc.systolic_bp}/{sc.diastolic_bp}</strong> mmHg</div>
                                  <div>BMI: <strong>{sc.bmi || 'N/A'}</strong> (H: {sc.height}cm, W: {sc.weight}kg)</div>
                                  <div>Glucose: <strong>{sc.blood_glucose ? `${sc.blood_glucose} mg/dL` : 'Not recorded'}</strong></div>
                                </div>

                                <div className="screening-risks-col">
                                  <div className="risk-tag-item">
                                    <span className="risk-label">Diabetes:</span>
                                    {renderRiskBadge(sc.predictions?.diabetes?.risk_level || 'Pending')}
                                  </div>
                                  <div className="risk-tag-item">
                                    <span className="risk-label">HTN:</span>
                                    {renderRiskBadge(sc.predictions?.hypertension?.risk_level || 'Pending')}
                                  </div>
                                  <div className="risk-tag-item">
                                    <span className="risk-label">CVD:</span>
                                    {renderRiskBadge(sc.predictions?.cardiovascular?.risk_level || 'Pending')}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  className="btn-toggle-expand"
                                  aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
                                >
                                  {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                                </button>
                              </div>

                              {isExpanded && (
                                <div className="screening-expanded-details">
                                  <div className="details-grid">
                                    <div className="detail-item">
                                      <span className="d-label">Waist Circumference:</span>
                                      <span className="d-val">{sc.waist_circumference ? `${sc.waist_circumference} cm` : 'N/A'}</span>
                                    </div>
                                    <div className="detail-item">
                                      <span className="d-label">Tobacco Use:</span>
                                      <span className="d-val">{sc.tobacco_usage_history || sc.smoking_history || 'Never'}</span>
                                    </div>
                                    <div className="detail-item">
                                      <span className="d-label">Alcohol Use:</span>
                                      <span className="d-val">{sc.alcohol_usage_history || sc.alcohol_use || 'Never'}</span>
                                    </div>
                                    <div className="detail-item">
                                      <span className="d-label">Physical Activity:</span>
                                      <span className="d-val">{sc.physical_activity || 'Sedentary'}</span>
                                    </div>
                                    <div className="detail-item">
                                      <span className="d-label">Family Diabetes:</span>
                                      <span className="d-val">{sc.family_history_diabetes === 'yes' ? 'Yes' : 'No'}</span>
                                    </div>
                                    <div className="detail-item">
                                      <span className="d-label">Family Hypertension:</span>
                                      <span className="d-val">{sc.family_history_hypertension === 'yes' ? 'Yes' : 'No'}</span>
                                    </div>
                                    <div className="detail-item">
                                      <span className="d-label">Family Heart Disease:</span>
                                      <span className="d-val">{sc.family_history_heart_disease === 'yes' ? 'Yes' : 'No'}</span>
                                    </div>
                                    <div className="detail-item">
                                      <span className="d-label">BP Medication:</span>
                                      <span className="d-val">{sc.on_bp_medication === 'yes' ? 'Yes' : 'No'}</span>
                                    </div>
                                  </div>

                                  {sc.symptoms && sc.symptoms.length > 0 && (
                                    <div className="symptoms-section">
                                      <span className="d-label">Reported Symptoms:</span>
                                      <div className="symptoms-tag-list">
                                        {(Array.isArray(sc.symptoms) ? sc.symptoms : [sc.symptoms]).map((s, si) => (
                                          <span key={si} className="symptom-tag">{s.replace(/_/g, ' ')}</span>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  {sc.notes && (
                                    <div className="notes-section">
                                      <span className="d-label">Clinical / ASHA Notes:</span>
                                      <p className="notes-box">{sc.notes}</p>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PatientHistory;
