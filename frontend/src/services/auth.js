/**
 * Authentication Service for ASHA Healthcare Screening PWA.
 * 
 * Provides authentication, role-based access tokens, and session state persistence.
 * Compatible with FastAPI JWT authentication in backend/app/core/security.py.
 * 
 * IMPORTANT PRIVACY COMPLIANCE:
 * - NO patient data or Aadhaar information is stored in auth storage.
 * - Authentication state is isolated under 'health_screening_auth'.
 */

const AUTH_STORAGE_KEY = 'health_screening_auth';
const TOKEN_STORAGE_KEY = 'health_screening_auth_token';

// Supported system roles
export const ROLES = {
  ASHA: 'ASHA',
  SUPERVISOR: 'SUPERVISOR'
};

// Demo User Registry with pre-signed dev JWT tokens compatible with backend
const MOCK_USERS = [
  {
    username: 'asha001',
    password: 'asha123',
    userId: 'ASHA001',
    name: 'Demo ASHA Worker',
    role: ROLES.ASHA,
    token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjoiQVNIQTAwMSIsInVzZXJuYW1lIjoiYXNoYTAwMSIsInJvbGUiOiJBU0hBIiwiZXhwIjoyMTA3ODg5NjYyfQ.AqtlZM1ANpiyCOugg6hlnPX4-948wwr5yFHpquVVZfQ'
  },
  {
    username: 'supervisor001',
    password: 'supervisor123',
    userId: 'SUP001',
    name: 'Demo Supervisor',
    role: ROLES.SUPERVISOR,
    token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjoiU1VQMDAxIiwidXNlcm5hbWUiOiJzdXBlcnZpc29yMDAxIiwicm9sZSI6IlNVUEVSVklTT1IiLCJleHAiOjIxMDc4ODk3MzZ9.QAhc6DwuRp0e_CpL2uCXm9dUtW-MsHFrxcrYipjXjbs'
  }
];

/**
 * Validates login credentials and initializes session storage.
 * @param {string} username Username or ASHA ID
 * @param {string} password Password
 * @returns {{success: boolean, user?: Object, message?: string}}
 */
export const login = (username, password) => {
  const cleanUsername = (username || '').trim().toLowerCase();
  const cleanPassword = (password || '').trim();

  const foundUser = MOCK_USERS.find(
    u => u.username.toLowerCase() === cleanUsername && u.password === cleanPassword
  );

  if (!foundUser) {
    return {
      success: false,
      message: 'Invalid username or password.'
    };
  }

  const sessionUser = {
    userId: foundUser.userId,
    name: foundUser.name,
    role: foundUser.role,
    token: foundUser.token || null,
    loggedInAt: new Date().toISOString()
  };

  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionUser));
    if (sessionUser.token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, sessionUser.token);
    }
  } catch (err) {
    console.error('Error storing auth session:', err);
  }

  // If online in browser, fetch fresh token from backend asynchronously
  if (typeof fetch !== 'undefined' && typeof window !== 'undefined') {
    const apiUrl = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL)
      || (typeof window !== 'undefined' && window.location?.hostname ? `http://${window.location.hostname}:8000` : 'http://localhost:8000');
    fetch(`${apiUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: cleanUsername, password: cleanPassword })
    }).then(async (res) => {
      if (res.ok) {
        const data = await res.json();
        if (data?.access_token) {
          setAuthToken(data.access_token);
        }
      }
    }).catch(() => {/* offline, use pre-signed token */});
  }

  return {
    success: true,
    user: sessionUser
  };
};

/**
 * Terminates session by removing auth keys from localStorage.
 */
export const logout = () => {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch (err) {
    console.error('Error during logout:', err);
  }
  return true;
};

/**
 * Retrieves current active user session if valid.
 * @returns {Object|null} Session user object or null
 */
export const getCurrentUser = () => {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;

    const user = JSON.parse(raw);
    
    // Validate role integrity
    if (!user || !user.role || !Object.values(ROLES).includes(user.role)) {
      logout();
      return null;
    }

    return user;
  } catch (err) {
    console.error('Error reading auth state:', err);
    logout();
    return null;
  }
};

/**
 * Retrieves authentication token from session or token storage.
 * @returns {string|null}
 */
export const getAuthToken = () => {
  try {
    const user = getCurrentUser();
    if (user?.token) return user.token;
    return localStorage.getItem(TOKEN_STORAGE_KEY) || null;
  } catch {
    return null;
  }
};

/**
 * Explicitly sets or updates the auth token.
 * @param {string|null} token 
 */
export const setAuthToken = (token) => {
  try {
    const user = getCurrentUser();
    if (user) {
      user.token = token;
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
    }
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch (err) {
    console.error('Error updating auth token:', err);
  }
};

/**
 * Checks if a valid user session exists.
 * @returns {boolean} True if authenticated
 */
export const isAuthenticated = () => {
  return Boolean(getCurrentUser());
};

export default {
  ROLES,
  login,
  logout,
  getCurrentUser,
  getAuthToken,
  setAuthToken,
  isAuthenticated
};
