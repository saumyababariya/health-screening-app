/**
 * Mock Authentication Service for ASHA Healthcare Screening PWA.
 * 
 * Provides mock authentication, role-based access tokens, and session state persistence.
 * 
 * IMPORTANT PRIVACY COMPLIANCE:
 * - NO patient data or Aadhaar information is stored in auth storage.
 * - Authentication state is isolated under 'health_screening_auth'.
 */

const AUTH_STORAGE_KEY = 'health_screening_auth';

// Supported system roles
export const ROLES = {
  ASHA: 'ASHA',
  SUPERVISOR: 'SUPERVISOR'
};

// Demo User Registry
const MOCK_USERS = [
  {
    username: 'asha001',
    password: 'asha123',
    userId: 'ASHA001',
    name: 'Demo ASHA Worker',
    role: ROLES.ASHA
  },
  {
    username: 'supervisor001',
    password: 'supervisor123',
    userId: 'SUP001',
    name: 'Demo Supervisor',
    role: ROLES.SUPERVISOR
  }
];

/**
 * Validates login credentials and initializes mock session storage.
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
    loggedInAt: new Date().toISOString()
  };

  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionUser));
  } catch (err) {
    console.error('Error storing auth session:', err);
  }

  return {
    success: true,
    user: sessionUser
  };
};

/**
 * Terminates session by removing auth key from localStorage.
 */
export const logout = () => {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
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
  isAuthenticated
};
