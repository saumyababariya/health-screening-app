import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Users, 
  AlertTriangle, 
  TrendingUp, 
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Activity,
  RefreshCw,
  Clock,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  LogIn,
  Search,
  X,
  Calendar,
  RotateCcw
} from 'lucide-react';
import { getCurrentUser, getAuthToken } from '../services/auth';
import { getDashboardOverview, getDashboardPatients } from '../services/api';
import { useSyncQueue } from '../hooks/useSyncQueue.js';
import PatientDetailModal from '../components/PatientDetailModal';
import './Dashboard.css';

const PAGE_SIZE = 20;

const Dashboard = () => {
  const user = getCurrentUser();
  const [selectedPatient, setSelectedPatient] = useState(null);
  const {
    isOnline,
    isSyncing,
    unsyncedCount,
    queueStats,
    triggerSync
  } = useSyncQueue();

  // Filter state for patient priority list
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [overallRisk, setOverallRisk] = useState('all');
  const [disease, setDisease] = useState('all');
  const [diseaseRisk, setDiseaseRisk] = useState('all');
  const [datePreset, setDatePreset] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [dateRangeError, setDateRangeError] = useState('');

  // Live backend data state
  const [overview, setOverview] = useState(null);
  const [patients, setPatients] = useState([]);
  const [totalPatients, setTotalPatients] = useState(0);
  const [pageSkip, setPageSkip] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [errorStatus, setErrorStatus] = useState(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Jump to priority patients filtered by High risk
  const handleFilterHighRisk = () => {
    setOverallRisk('High');
    setPageSkip(0);
    const el = document.getElementById('patient-priority-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // Stale request tracking ref
  const activeRequestIdRef = useRef(0);

  // Debounce search input by 300ms
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Manual refresh / retry handler
  const fetchDashboardData = useCallback(() => {
    setIsLoading(true);
    setError(null);
    setErrorStatus(null);
    setRefreshTrigger(prev => prev + 1);
  }, []);

  // Filter change handlers that reset pagination to page 1
  const handleSearchChange = (e) => {
    setSearchInput(e.target.value);
    setPageSkip(0);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setPageSkip(0);
  };

  const handleOverallRiskChange = (e) => {
    setOverallRisk(e.target.value);
    setPageSkip(0);
  };

  const handleDiseaseChange = (e) => {
    setDisease(e.target.value);
    setPageSkip(0);
  };

  const handleDiseaseRiskChange = (e) => {
    setDiseaseRisk(e.target.value);
    setPageSkip(0);
  };

  const handleDatePresetChange = (e) => {
    const val = e.target.value;
    setDatePreset(val);
    setDateFrom('');
    setDateTo('');
    setDateRangeError('');
    setPageSkip(0);
  };

  const handleDateFromChange = (e) => {
    const val = e.target.value;
    setDateFrom(val);
    setPageSkip(0);
    if (val && dateTo && val > dateTo) {
      setDateRangeError('Start date cannot be after end date.');
    } else {
      setDateRangeError('');
      if (val) setDatePreset('all');
    }
  };

  const handleDateToChange = (e) => {
    const val = e.target.value;
    setDateTo(val);
    setPageSkip(0);
    if (dateFrom && val && dateFrom > val) {
      setDateRangeError('Start date cannot be after end date.');
    } else {
      setDateRangeError('');
      if (val) setDatePreset('all');
    }
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setOverallRisk('all');
    setDisease('all');
    setDiseaseRisk('all');
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setDateRangeError('');
    setPageSkip(0);
  };

  const hasActiveFilters = Boolean(
    searchInput ||
    overallRisk !== 'all' ||
    disease !== 'all' ||
    diseaseRisk !== 'all' ||
    datePreset !== 'all' ||
    dateFrom ||
    dateTo
  );

  // Overview loader (clinic-wide statistics)
  useEffect(() => {
    let ignore = false;
    async function loadOverview() {
      const token = getAuthToken();
      try {
        const overviewData = await getDashboardOverview(token);
        if (!ignore) {
          setOverview(overviewData);
        }
      } catch (err) {
        if (!ignore) {
          console.error('Failed to load dashboard overview:', err);
        }
      }
    }

    loadOverview();
    return () => {
      ignore = true;
    };
  }, [refreshTrigger]);

  // Filtered and paginated patient priority list loader
  useEffect(() => {
    let ignore = false;
    const currentRequestId = ++activeRequestIdRef.current;

    async function loadPatients() {
      // Validate date bounds: do not send request if start is after end
      if (dateRangeError) {
        return;
      }

      setIsLoading(true);
      const token = getAuthToken();

      let formattedFrom = undefined;
      let formattedTo = undefined;
      if (dateFrom) {
        formattedFrom = `${dateFrom}T00:00:00`;
      }
      if (dateTo) {
        formattedTo = `${dateTo}T23:59:59`;
      }

      const params = {
        skip: pageSkip,
        limit: PAGE_SIZE,
        risk_level: overallRisk !== 'all' ? overallRisk : undefined,
        disease: disease !== 'all' ? disease : undefined,
        disease_risk: diseaseRisk !== 'all' ? diseaseRisk : undefined,
        date_preset: datePreset !== 'all' ? datePreset : undefined,
        date_from: formattedFrom,
        date_to: formattedTo,
        q: debouncedSearch || undefined
      };

      try {
        const patientsData = await getDashboardPatients(params, token);

        if (!ignore && currentRequestId === activeRequestIdRef.current) {
          setPatients(patientsData.patients || []);
          setTotalPatients(patientsData.total || 0);
          setError(null);
          setErrorStatus(null);
          setIsLoading(false);
        }
      } catch (err) {
        if (!ignore && currentRequestId === activeRequestIdRef.current) {
          console.error('Failed to load dashboard patients:', err);
          setError(err.message || 'Could not connect to dashboard service.');
          setErrorStatus(err.status || null);
          setPatients([]);
          setTotalPatients(0);
          setIsLoading(false);
        }
      }
    }

    loadPatients();

    return () => {
      ignore = true;
    };
  }, [
    pageSkip,
    overallRisk,
    disease,
    diseaseRisk,
    datePreset,
    dateFrom,
    dateTo,
    dateRangeError,
    debouncedSearch,
    refreshTrigger
  ]);

  // Safe date formatter for nullable timestamps
  const formatDate = (dateString) => {
    if (!dateString) return 'Not available';
    try {
      const d = new Date(dateString);
      if (isNaN(d.getTime())) return 'Not available';
      return d.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch {
      return 'Not available';
    }
  };

  // Helper for risk badge styling with icons
  const renderRiskBadge = (level) => {
    if (level === 'High') {
      return (
        <span className="badge-risk badge-high">
          <AlertTriangle size={13} /> High Risk
        </span>
      );
    }
    if (level === 'Medium') {
      return (
        <span className="badge-risk badge-medium">
          <AlertCircle size={13} /> Medium Risk
        </span>
      );
    }
    if (level === 'Low') {
      return (
        <span className="badge-risk badge-low">
          <CheckCircle2 size={13} /> Low Risk
        </span>
      );
    }
    return (
      <span className="badge-risk badge-unassessed">
        <Activity size={13} /> Unassessed
      </span>
    );
  };

  // Helper for per-disease risk pills
  const renderDiseasePill = (label, risk) => {
    const cls = risk === 'High' ? 'pill-high' : risk === 'Medium' ? 'pill-med' : risk === 'Low' ? 'pill-low' : 'pill-none';
    return (
      <span className={`disease-pill ${cls}`} title={`${label}: ${risk || 'Unassessed'}`}>
        <span className="disease-pill-name">{label}:</span> {risk || 'N/A'}
      </span>
    );
  };

  // Filter high-risk patients for priority alert grid from real data
  const highRiskPatients = patients.filter(p => p.overall_risk_level === 'High');

  const currentPage = Math.floor(pageSkip / PAGE_SIZE) + 1;
  const totalPages = Math.ceil(totalPatients / PAGE_SIZE) || 1;

  const handlePrevPage = () => {
    setPageSkip(prev => Math.max(0, prev - PAGE_SIZE));
  };

  const handleNextPage = () => {
    if (pageSkip + PAGE_SIZE < totalPatients) {
      setPageSkip(prev => prev + PAGE_SIZE);
    }
  };

  return (
    <div className="dash-shell-container animate-fade-in">
      {/* 1. Dashboard Header */}
      <header className="dash-shell-header">
        <div className="dash-title-wrapper">
          <h1>Supervisor Dashboard</h1>
          <p className="dash-subtitle-text">Community NCD Screening Overview</p>
          <div className="dash-meta-info">
            <span><UserCheck size={15} /> {user?.name || 'Supervisor'} ({user?.userId || 'N/A'})</span>
            <span>&bull;</span>
            <span><ShieldCheck size={15} /> {user?.role || 'SUPERVISOR'}</span>
          </div>
        </div>
      </header>



      {/* Error State Banner */}
      {error && (
        <div className="dash-error-state" role="alert">
          <div className="dash-error-header">
            <AlertTriangle size={18} />
            <span>Dashboard Service Error {errorStatus ? `(HTTP ${errorStatus})` : ''}</span>
          </div>
          <div className="dash-error-msg">
            {errorStatus === 401 ? (
              <span>Your supervisor session has expired or is invalid. Please log in again to access patient records.</span>
            ) : (
              <span>{error}</span>
            )}
          </div>
          <div className="dash-error-actions">
            {errorStatus === 401 ? (
              <a href="/login" className="dash-retry-btn" style={{ textDecoration: 'none' }}>
                <LogIn size={14} /> Log In Again
              </a>
            ) : (
              <button type="button" onClick={fetchDashboardData} className="dash-retry-btn">
                <RefreshCw size={14} /> Retry
              </button>
            )}
          </div>
        </div>
      )}

      {/* Loading State Indicator */}
      {isLoading && (
        <div className="dash-loading-state" role="status">
          <RefreshCw size={20} className="spinner" />
          <span>Loading live clinical screening records...</span>
        </div>
      )}

      {/* 2. Today's Overview Statistics (Live Real Data) */}
      <section className="dash-stats-row">
        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">Patients Screened</div>
            <div className="dash-stat-icon-wrapper icon-total">
              <Users size={20} />
            </div>
          </div>
          <div className="dash-stat-num">
            {overview ? overview.patients_screened : (isLoading ? '-' : 0)}
          </div>
          <div className="dash-stat-desc">Total completed screenings</div>
        </div>

        <div 
          className="dash-stat-box" 
          onClick={handleFilterHighRisk}
          style={{ cursor: 'pointer' }}
          title="Click to view all high-risk patients in Priority List"
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleFilterHighRisk(); }}
        >
          <div className="dash-stat-top">
            <div className="dash-stat-title">High Screening Risk</div>
            <div className="dash-stat-icon-wrapper icon-high">
              <AlertTriangle size={20} />
            </div>
          </div>
          <div className="dash-stat-num num-high">
            {overview ? overview.high_screening_risk : (isLoading ? '-' : 0)}
          </div>
          <div className="dash-stat-desc">Distinct high-risk patients &rarr;</div>
        </div>

        <div 
          className="dash-stat-box" 
          onClick={handleFilterHighRisk}
          style={{ cursor: 'pointer' }}
          title="Click to view all patients requiring follow-up in Priority List"
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleFilterHighRisk(); }}
        >
          <div className="dash-stat-top">
            <div className="dash-stat-title">Follow-ups Pending</div>
            <div className="dash-stat-icon-wrapper icon-med">
              <Clock size={20} />
            </div>
          </div>
          <div className="dash-stat-num num-med">
            {overview ? overview.followups_pending : (isLoading ? '-' : 0)}
          </div>
          <div className="dash-stat-desc">Waiting for clinical action &rarr;</div>
        </div>

        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">Pending Sync</div>
            <div className="dash-stat-icon-wrapper icon-low">
              <RefreshCw size={20} />
            </div>
          </div>
          <div className="dash-stat-num num-low">{unsyncedCount}</div>
          <div className="dash-stat-desc">{unsyncedCount === 0 ? 'All local records synced' : 'Records in offline queue awaiting sync'}</div>
        </div>
      </section>

      {/* 3. Follow-up & Sync Status */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '24px', marginBottom: '28px' }}>
        <section className="dash-card" style={{ marginBottom: 0 }}>
          <div className="dash-card-header">
            <h2 className="dash-card-title"><Clock size={20} /> Clinical Action & Follow-up Status</h2>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--color-border)'}}>
            <span style={{ color: 'var(--color-text-secondary)'}}>High-Risk Cases Pending Follow-up:</span>
            <strong style={{ color: 'var(--color-danger)'}}>{overview ? overview.followups_pending : '-'}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--color-border)'}}>
            <span style={{ color: 'var(--color-text-secondary)'}}>Follow-ups Completed:</span>
            <strong style={{ color: 'var(--color-green)'}}>{overview ? overview.followups_completed : 0}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0'}}>
            <span style={{ color: 'var(--color-text-secondary)'}}>Total Screened Patients:</span>
            <strong style={{ color: 'var(--color-text)'}}>{overview ? overview.patients_screened : '-'}</strong>
          </div>
        </section>

        <section className="dash-card" style={{ marginBottom: 0 }}>
          <div className="dash-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="dash-card-title"><RefreshCw size={20} /> Data Synchronization</h2>
            <span className={`sync-pill ${isOnline ? 'online' : 'offline'}`} style={{ fontSize: '0.75rem', padding: '3px 8px', borderRadius: '4px' }}>
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>
          <div style={{ padding: '16px', backgroundColor: 'var(--color-primary-lightest)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)'}}>
            <h3 style={{ margin: '0 0 8px 0', color: 'var(--color-primary)'}}>
              Pending Uploads: {unsyncedCount}
            </h3>
            <p style={{ margin: '0 0 10px 0', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
              Queue breakdown: <strong>{queueStats.pending}</strong> pending, <strong>{queueStats.synced}</strong> synced, <strong>{queueStats.failed}</strong> retrying.
              {queueStats.validationError > 0 && <span style={{ color: 'var(--color-danger)' }}> ({queueStats.validationError} validation errors)</span>}
              {queueStats.authError > 0 && <span style={{ color: 'var(--color-danger)' }}> ({queueStats.authError} auth errors)</span>}
            </p>
            <button
              type="button"
              onClick={() => triggerSync(true)}
              disabled={!isOnline || isSyncing}
              className="btn-sync-now"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              title={!isOnline ? "Sync disabled while offline" : isSyncing ? "Syncing..." : "Sync offline records"}
            >
              <RefreshCw size={14} className={isSyncing ? 'spinner' : ''} />
              <span>{isSyncing ? 'Syncing...' : 'Sync Queue'}</span>
            </button>
          </div>
        </section>
      </div>

      {/* 4. ASHA Worker Activity (Live Database Metrics) */}
      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <Users size={22} />
            <span>ASHA Worker Activity</span>
          </h2>
        </div>
        <div className="dash-table-wrapper">
          <table className="dash-patient-table">
            <thead>
              <tr>
                <th>ASHA Worker</th>
                <th>Screened</th>
                <th>High Risk</th>
                <th>Follow-ups Due</th>
              </tr>
            </thead>
            <tbody>
              {overview?.asha_activity && overview.asha_activity.length > 0 ? (
                overview.asha_activity.map((worker) => (
                  <tr key={worker.user_id}>
                    <td>
                      <strong>{worker.name}</strong>{' '}
                      <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>({worker.user_id})</span>
                    </td>
                    <td>{worker.screened_count}</td>
                    <td><span style={{ color: 'var(--color-danger)', fontWeight: 'bold' }}>{worker.high_risk_count}</span></td>
                    <td>{worker.followups_count}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="4" style={{ textAlign: 'center', color: 'var(--color-text-secondary)' }}>
                    No ASHA screening activity recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. High-Risk Cases Alert Section (Live Real Data) */}
      <section className="dash-card dash-alerts-card">
        <div className="dash-card-header dash-alerts-header">
          <h2 className="dash-card-title dash-alerts-title">
            <AlertTriangle size={22} />
            <span>High-Risk Priority Cases</span>
            <span className="dash-badge-live">Live</span>
          </h2>
          {highRiskPatients.length > 0 && (
            <span className="dash-alert-pill-count">
              {highRiskPatients.length} flagged on current page
            </span>
          )}
        </div>

        {highRiskPatients.length === 0 ? (
          <div className="dash-empty-state" style={{ margin: 0, padding: '24px' }}>
            <div className="dash-empty-title" style={{ fontSize: '0.95rem' }}>No Urgent High-Risk Cases</div>
            <div className="dash-empty-desc" style={{ fontSize: '0.85rem' }}>
              No patients on the current priority list require immediate high-risk clinical escalation.
            </div>
          </div>
        ) : (
          <div className="dash-alert-grid">
            {highRiskPatients.slice(0, 3).map((patient) => {
              const highDiseases = [];
              if (patient.disease_risks?.diabetes === 'High') highDiseases.push('Diabetes: High');
              if (patient.disease_risks?.hypertension === 'High') highDiseases.push('Hypertension: High');
              if (patient.disease_risks?.cardiovascular === 'High') highDiseases.push('CVD: High');

              return (
                <div key={patient.patient_id} className="dash-alert-card">
                  <div className="dash-alert-main">
                    <div className="dash-alert-id">
                      {patient.patient_id} • {patient.name || 'Unnamed Patient'}
                    </div>
                    <div className="dash-alert-concern">
                      {highDiseases.join(' | ') || 'High Risk Detected'}
                    </div>
                    <div className="dash-alert-factors">
                      Screening Date: <strong>{formatDate(patient.latest_screening_date)}</strong>
                      {patient.age ? ` • Age: ${patient.age}` : ''}
                      {patient.gender ? ` • Gender: ${patient.gender}` : ''}
                    </div>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="dash-alert-action-btn"
                      onClick={() => setSelectedPatient(patient)}
                      aria-label={`Urgent review for ${patient.name || patient.patient_id}`}
                    >
                      Urgent Review &rarr;
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 6. Risk Trends & Community Analytics Section (Sample Data) */}
      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <TrendingUp size={22} />
            <span>Screening Risk Distribution (Sample Analytics)</span>
          </h2>
        </div>

        <div className="dash-trends-grid">
          <div className="dash-trend-block">
            <div className="dash-trend-label">Diabetes Screening Risk (Total: 48)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '11%' }}></div>
              <div className="dash-bar-med" style={{ width: '26%' }}></div>
              <div className="dash-bar-low" style={{ width: '63%' }}></div>
            </div>
            <div className="dash-legend-row">
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-danger)' }}></span>
                High (11%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-warning)' }}></span>
                Medium (26%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-success)' }}></span>
                Low (63%)
              </div>
            </div>
          </div>

          <div className="dash-trend-block">
            <div className="dash-trend-label">Hypertension Screening Risk (Total: 48)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '18%' }}></div>
              <div className="dash-bar-med" style={{ width: '39%' }}></div>
              <div className="dash-bar-low" style={{ width: '43%' }}></div>
            </div>
            <div className="dash-legend-row">
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-danger)' }}></span>
                High (18%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-warning)' }}></span>
                Medium (39%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-success)' }}></span>
                Low (43%)
              </div>
            </div>
          </div>

          <div className="dash-trend-block">
            <div className="dash-trend-label">Cardiovascular (CVD) Screening Risk (Total: 48)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '10%' }}></div>
              <div className="dash-bar-med" style={{ width: '23%' }}></div>
              <div className="dash-bar-low" style={{ width: '67%' }}></div>
            </div>
            <div className="dash-legend-row">
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-danger)' }}></span>
                High (10%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-warning)' }}></span>
                Medium (23%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-success)' }}></span>
                Low (67%)
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Patient Priority List Table (Live Real Data) */}
      <section id="patient-priority-section" className="dash-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="dash-card-header" style={{ padding: '20px 24px 14px 24px', margin: 0 }}>
          <h2 className="dash-card-title">
            <Activity size={22} />
            <span>Patient Priority List</span>
            <span className="dash-badge-live">Live</span>
          </h2>
          <span style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
            Ordered by: High &rarr; Medium &rarr; Low &rarr; Unassessed
          </span>
        </div>

        {/* Filter Toolbar */}
        <div className="dash-filter-toolbar" role="search" aria-label="Patient priority filters">
          <div className="dash-filter-grid">
            {/* 1. Patient Search */}
            <div className="dash-filter-group dash-filter-search-group">
              <label htmlFor="patient-search" className="dash-filter-label">
                <Search size={14} /> Search Patient
              </label>
              <div className="dash-search-input-wrap">
                <Search size={15} className="dash-search-icon" aria-hidden="true" />
                <input
                  id="patient-search"
                  type="search"
                  className="dash-filter-input dash-search-input"
                  placeholder="Search name or ID (e.g. Anita, P-1001)..."
                  value={searchInput}
                  onChange={handleSearchChange}
                  aria-label="Search patients by name or ID"
                />
                {searchInput && (
                  <button
                    type="button"
                    className="dash-search-clear-btn"
                    onClick={handleClearSearch}
                    aria-label="Clear search"
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            {/* 2. Overall Risk */}
            <div className="dash-filter-group">
              <label htmlFor="filter-overall-risk" className="dash-filter-label">
                <AlertTriangle size={14} /> Overall Risk
              </label>
              <select
                id="filter-overall-risk"
                className="dash-filter-select"
                value={overallRisk}
                onChange={handleOverallRiskChange}
                aria-label="Filter by overall risk"
              >
                <option value="all">All Risks</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
                <option value="Unassessed">Unassessed</option>
              </select>
            </div>

            {/* 3. Disease */}
            <div className="dash-filter-group">
              <label htmlFor="filter-disease" className="dash-filter-label">
                <Activity size={14} /> Disease
              </label>
              <select
                id="filter-disease"
                className="dash-filter-select"
                value={disease}
                onChange={handleDiseaseChange}
                aria-label="Filter by disease"
              >
                <option value="all">All Diseases</option>
                <option value="diabetes">Diabetes</option>
                <option value="hypertension">Hypertension</option>
                <option value="cardiovascular">Cardiovascular</option>
              </select>
            </div>

            {/* 4. Disease Risk */}
            <div className="dash-filter-group">
              <label htmlFor="filter-disease-risk" className="dash-filter-label">
                <AlertCircle size={14} /> Disease Risk
              </label>
              <select
                id="filter-disease-risk"
                className="dash-filter-select"
                value={diseaseRisk}
                onChange={handleDiseaseRiskChange}
                aria-label="Filter by disease risk level"
              >
                <option value="all">All Levels</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            {/* 5. Date Preset */}
            <div className="dash-filter-group">
              <label htmlFor="filter-date-preset" className="dash-filter-label">
                <Clock size={14} /> Screening Date
              </label>
              <select
                id="filter-date-preset"
                className="dash-filter-select"
                value={datePreset}
                onChange={handleDatePresetChange}
                aria-label="Filter by screening date preset"
              >
                <option value="all">All Dates</option>
                <option value="today">Today</option>
                <option value="this_week">This Week</option>
              </select>
            </div>

            {/* 6. Explicit Date Range */}
            <div className="dash-filter-group dash-filter-date-range-group">
              <span className="dash-filter-label">
                <Calendar size={14} /> Date Range
              </span>
              <div className="dash-date-inputs-wrap">
                <div className="dash-date-subgroup">
                  <label htmlFor="filter-date-from" className="dash-visually-hidden">From Date</label>
                  <input
                    id="filter-date-from"
                    type="date"
                    className="dash-filter-input dash-date-input"
                    value={dateFrom}
                    onChange={handleDateFromChange}
                    aria-label="Screening date from"
                    title="Screening date from"
                  />
                </div>
                <span className="dash-date-separator" aria-hidden="true">&ndash;</span>
                <div className="dash-date-subgroup">
                  <label htmlFor="filter-date-to" className="dash-visually-hidden">To Date</label>
                  <input
                    id="filter-date-to"
                    type="date"
                    className="dash-filter-input dash-date-input"
                    value={dateTo}
                    onChange={handleDateToChange}
                    aria-label="Screening date to"
                    title="Screening date to"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Inline Date Range Validation Error */}
          {dateRangeError && (
            <div className="dash-filter-date-error" role="alert">
              <AlertTriangle size={15} />
              <span>{dateRangeError}</span>
            </div>
          )}

          {/* Active Filter Indicators & Reset Action */}
          {hasActiveFilters && (
            <div className="dash-filter-active-bar">
              <span className="dash-filter-active-label">
                Active Filters Applied
              </span>
              <button
                type="button"
                className="dash-filter-reset-btn"
                onClick={handleResetFilters}
                aria-label="Clear all active filters"
              >
                <RotateCcw size={13} /> Clear All Filters
              </button>
            </div>
          )}
        </div>

        <div className="dash-table-wrapper">
          <table className="dash-patient-table">
            <thead>
              <tr>
                <th>Patient</th>
                <th>Demographics</th>
                <th>Latest Screening</th>
                <th>Disease Risks</th>
                <th>Overall Risk</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {patients.length === 0 && !isLoading ? (
                <tr>
                  <td colSpan={6}>
                    <div className="dash-empty-state">
                      <div className="dash-empty-icon">
                        <Users size={24} />
                      </div>
                      <div className="dash-empty-title">No Patients Found</div>
                      <div className="dash-empty-desc">
                        {hasActiveFilters
                          ? 'No screening records match your active search or filter criteria. Try resetting your filters.'
                          : 'No screening records match your query or have been registered yet.'}
                      </div>
                      {hasActiveFilters && (
                        <button
                          type="button"
                          className="dash-filter-reset-btn"
                          onClick={handleResetFilters}
                          style={{ marginTop: '12px' }}
                        >
                          <RotateCcw size={13} /> Clear Filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                patients.map((p) => (
                  <tr key={p.patient_id}>
                    <td>
                      <strong>{p.name || 'Unnamed Patient'}</strong>
                      <span className="dash-cell-id">{p.patient_id}</span>
                    </td>
                    <td>
                      <span className="dash-cell-demographics">
                        {p.age ? `${p.age} yrs` : 'Age N/A'}
                        {p.gender ? ` • ${p.gender}` : ''}
                      </span>
                    </td>
                    <td>
                      <span>{formatDate(p.latest_screening_date)}</span>
                      {p.latest_screening_id && (
                        <span className="dash-cell-id">{p.latest_screening_id}</span>
                      )}
                    </td>
                    <td>
                      <div className="disease-pills-wrap">
                        {renderDiseasePill('HTN', p.disease_risks?.hypertension)}
                        {renderDiseasePill('Diab', p.disease_risks?.diabetes)}
                        {renderDiseasePill('CVD', p.disease_risks?.cardiovascular)}
                      </div>
                    </td>
                    <td>
                      {renderRiskBadge(p.overall_risk_level)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="dash-detail-btn"
                        onClick={() => setSelectedPatient(p)}
                        aria-label={`View clinical details for ${p.name || p.patient_id}`}
                      >
                        View Details &rarr;
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        <div className="dash-pagination">
          <div className="dash-page-info">
            Showing <strong>{patients.length}</strong> of <strong>{totalPatients}</strong> patients • Page <strong>{currentPage}</strong> of <strong>{totalPages}</strong>
          </div>
          <div className="dash-page-controls">
            <button
              type="button"
              className="dash-page-btn"
              onClick={handlePrevPage}
              disabled={pageSkip === 0 || isLoading}
              aria-label="Previous page"
            >
              <ChevronLeft size={16} /> Previous
            </button>
            <button
              type="button"
              className="dash-page-btn"
              onClick={handleNextPage}
              disabled={pageSkip + PAGE_SIZE >= totalPatients || isLoading}
              aria-label="Next page"
            >
              Next <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </section>

      {/* Patient Detail and Clinical Explanation Modal */}
      {selectedPatient && (
        <PatientDetailModal
          patient={selectedPatient}
          onClose={() => setSelectedPatient(null)}
        />
      )}
    </div>
  );
};

export default Dashboard;
