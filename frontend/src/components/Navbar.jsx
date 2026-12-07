import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { 
  Activity, 
  ClipboardList, 
  LayoutDashboard, 
  FileSpreadsheet, 
  Home, 
  LogOut, 
  UserCheck,
  Sun,
  Moon,
  Wifi,
  WifiOff,
  RefreshCw,
  CheckCircle2,
  History,
  Paperclip
} from 'lucide-react';
import { getCurrentUser, logout } from '../services/auth';
import { useSyncQueue } from '../hooks/useSyncQueue.js';
import './Navbar.css';

const Navbar = ({ theme, toggleTheme }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const user = getCurrentUser();
  const { isOnline, isSyncing, unsyncedCount, actionableCount, queueStats, triggerSync } = useSyncQueue();

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  // If on login page and not logged in, don't show regular links
  const isLoginPage = location.pathname === '/login';

  return (
    <header className="navbar-container">
      <div className="navbar-inner">
        <NavLink to={user ? "/" : "/login"} className="navbar-brand">
          <div className="navbar-logo-icon">
            <Activity size={22} strokeWidth={2.5} />
          </div>
          <div className="navbar-brand-text">
            <span className="navbar-title">ASHA HealthScreen</span>
            <span className="navbar-tag">PWA Platform</span>
          </div>
        </NavLink>

        {/* Global Connectivity & Sync Status Bar */}
        <div className="navbar-connectivity-group">
          <div 
            className={`connectivity-pill ${isOnline ? 'online' : 'offline'}`}
            title={isOnline ? "Browser connectivity: Online" : "Browser connectivity: Offline (No internet connection)"}
            aria-label={`Browser connectivity is ${isOnline ? 'Online' : 'Offline'}`}
          >
            {isOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span className="connectivity-label">{isOnline ? 'Online' : 'Offline'}</span>
          </div>

          {user && !isLoginPage && (
            unsyncedCount > 0 ? (
              actionableCount > 0 || isSyncing ? (
                <button
                  type="button"
                  onClick={() => triggerSync(true)}
                  disabled={!isOnline || isSyncing}
                  className={`btn-nav-sync ${isSyncing ? 'syncing' : ''}`}
                  title={!isOnline ? "Device is offline. Sync will resume when online." : isSyncing ? "Syncing offline records..." : `Click to sync ${actionableCount} pending record(s)`}
                  aria-label="Synchronize offline screening queue"
                >
                  <RefreshCw size={13} className={isSyncing ? 'spinner' : ''} />
                  <span>{isSyncing ? 'Syncing...' : `${actionableCount} Pending`}</span>
                </button>
              ) : queueStats.authError > 0 ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="btn-nav-sync"
                  title="Session expired during sync. Click to sign in again and resume upload."
                  aria-label="Re-login required to synchronize queue"
                >
                  <RefreshCw size={13} />
                  <span>{`${queueStats.authError} Re-login`}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="btn-nav-sync"
                  title="Queued record(s) require patient identity resolution or validation review on Home."
                  aria-label="Queued records require attention"
                >
                  <RefreshCw size={13} />
                  <span>{`${unsyncedCount} Needs Action`}</span>
                </button>
              )
            ) : (
              <div 
                className="nav-sync-status synced" 
                title="All local screening records are synchronized with backend"
                aria-label="All local screening records are synchronized"
              >
                <CheckCircle2 size={13} />
                <span>Synced</span>
              </div>
            )
          )}
        </div>

        {user && !isLoginPage && (
          <nav className="navbar-nav-wrapper">
            <ul className="navbar-links">
              <li>
                <NavLink to="/" end className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                  <Home size={16} />
                  <span>Home</span>
                </NavLink>
              </li>
              {user.role === 'ASHA' && (
                <>
                  <li>
                    <NavLink to="/screening" className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                      <ClipboardList size={16} />
                      <span>Intake Form</span>
                    </NavLink>
                  </li>
                  <li>
                    <NavLink to="/result" className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                      <FileSpreadsheet size={16} />
                      <span>Results</span>
                    </NavLink>
                  </li>
                  <li>
                    <NavLink to="/history" className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                      <History size={16} />
                      <span>Patient History</span>
                    </NavLink>
                  </li>
                  <li>
                    <NavLink to="/attachments" className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                      <Paperclip size={16} />
                      <span>Attachments</span>
                    </NavLink>
                  </li>
                </>
              )}
              {user.role === 'SUPERVISOR' && (
                <>
                  <li>
                    <NavLink to="/dashboard" className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link nav-link-supervisor')}>
                      <LayoutDashboard size={16} />
                      <span>Supervisor Dashboard</span>
                    </NavLink>
                  </li>
                  <li>
                    <NavLink to="/history" className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                      <History size={16} />
                      <span>Patient History</span>
                    </NavLink>
                  </li>
                  <li>
                    <NavLink to="/attachments" className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                      <Paperclip size={16} />
                      <span>Attachments</span>
                    </NavLink>
                  </li>
                </>
              )}
            </ul>

            <div className="navbar-user-section">
              <div className="user-profile-badge">
                <UserCheck size={16} className="user-badge-icon" />
                <div className="user-info-text">
                  <span className="user-name">{user.name}</span>
                  <span className={`user-role-chip ${user.role.toLowerCase()}`}>{user.role}</span>
                </div>
              </div>

              <button 
                type="button" 
                onClick={toggleTheme} 
                className="btn-theme-toggle"
                title="Toggle Theme"
                aria-label="Toggle Theme"
              >
                {theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}
              </button>

              <button 
                type="button" 
                onClick={handleLogout} 
                className="btn-logout"
                title="Log Out of System"
              >
                <LogOut size={16} />
                <span className="logout-text">Logout</span>
              </button>
            </div>
          </nav>
        )}

        {!user && !isLoginPage && (
          <div className="navbar-links">
            <NavLink to="/login" className="nav-link active">
              Sign In
            </NavLink>
          </div>
        )}
      </div>
    </header>
  );
};

export default Navbar;
