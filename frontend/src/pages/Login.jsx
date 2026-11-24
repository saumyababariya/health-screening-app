import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Activity, 
  Lock, 
  User, 
  Eye, 
  EyeOff, 
  ShieldCheck, 
  AlertCircle, 
  ArrowRight,
  Loader2,
  KeyRound
} from 'lucide-react';
import { login, getCurrentUser, isAuthenticated } from '../services/auth';
import { triggerManualSync } from '../services/syncService';
import './Login.css';

const Login = () => {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Redirect if already authenticated
  useEffect(() => {
    if (isAuthenticated()) {
      const user = getCurrentUser();
      if (user?.role === 'SUPERVISOR') {
        navigate('/dashboard', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    }
  }, [navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!username.trim() || !password.trim()) {
      setError('Please enter both username and password.');
      return;
    }

    setIsLoading(true);

    try {
      const result = await login(username, password);
      if (result.success) {
        if (result.user.role === 'SUPERVISOR') {
          navigate('/dashboard', { replace: true });
        } else {
          triggerManualSync(true).catch(e => console.warn('[Login] Auto-sync on login note:', e));
          navigate('/', { replace: true });
        }
      } else {
        setError(result.message || 'Invalid username or password.');
      }
    } catch (err) {
      setError(err.message || 'Authentication error.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDemoFill = (demoUser) => {
    setUsername(demoUser);
    setPassword('');
    setError('');
  };

  return (
    <div className="login-page-container">
      <div className="login-card-wrapper animate-fade-in">
        
        {/* LEFT COLUMN: Brand Identity */}
        <div className="login-identity-section">
          <div className="login-logo-circle">
            <Activity size={32} strokeWidth={2.5} />
          </div>
          <h1 className="login-app-title">ASHA HealthScreen</h1>
          <p className="login-app-subtitle">
            Community Health Screening & Risk Assessment Platform
          </p>
          <div className="login-identity-message">
            Simple healthcare workflows. Built for ASHA workers. 
          </div>
        </div>

        {/* RIGHT COLUMN: Login Form */}
        <div className="login-form-section">
          <div className="login-form-header">
            <h2>Welcome Back</h2>
            <p>Please sign in to continue</p>
          </div>

        {/* Security Alert Banner on Error */}
        {error && (
          <div className="login-error-banner animate-shake">
            <AlertCircle size={18} className="error-banner-icon" />
            <span>{error}</span>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="login-form" noValidate>
          <div className="login-field-group">
            <label className="login-label" htmlFor="username">
              Username / ASHA ID
            </label>
            <div className="login-input-wrapper">
              <User size={18} className="input-icon" />
              <input
                type="text"
                id="username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError('');
                }}
                placeholder="e.g. asha001 or supervisor001"
                className="login-input"
                autoComplete="username"
                disabled={isLoading}
              />
            </div>
          </div>

          <div className="login-field-group">
            <label className="login-label" htmlFor="password">
              Password
            </label>
            <div className="login-input-wrapper">
              <Lock size={18} className="input-icon" />
              <input
                type={showPassword ? 'text' : 'password'}
                id="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter password"
                className="login-input password-input"
                autoComplete="current-password"
                disabled={isLoading}
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="login-submit-btn"
            disabled={isLoading}
          >
            {isLoading ? (
              <>
                <Loader2 size={18} className="spinner" /> Authenticating...
              </>
            ) : (
              <>
                <span>Sign In</span>
                <ArrowRight size={18} />
              </>
            )}
          </button>
        </form>

        {/* Demo Credentials Helper Box */}
        <div className="demo-credentials-box">
          <div className="demo-title">
            <KeyRound size={14} /> Quick Demo Fill:
          </div>
          <div className="demo-buttons">
            <button
              type="button"
              className="demo-btn asha"
              onClick={() => handleDemoFill('asha001')}
            >
              <span>ASHA Worker</span> (asha001)
            </button>
            <button
              type="button"
              className="demo-btn supervisor"
              onClick={() => handleDemoFill('supervisor001')}
            >
              <span>Supervisor</span> (supervisor001)
            </button>
          </div>
        </div>

        {/* Security Footnote */}
        <div className="login-footer">
          <ShieldCheck size={16} className="security-icon" />
          <span>Authorized healthcare personnel only.</span>
        </div>
        
        </div> {/* End of RIGHT COLUMN */}
      </div>
    </div>
  );
};

export default Login;
