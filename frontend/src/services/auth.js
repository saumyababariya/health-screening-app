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

import { API_BASE_URL } from './api.js';

const AUTH_STORAGE_KEY = 'health_screening_auth';
const TOKEN_STORAGE_KEY = 'health_screening_auth_token';

// Supported system roles
export const ROLES = {
  ASHA: 'ASHA',
  SUPERVISOR: 'SUPERVISOR'
};

/**
 * Authenticates user credentials with FastAPI backend POST /api/auth/login.
 * Persists session and access token in localStorage on success.
 *
 * @param {string} username Username or ID
 * @param {string} password Password
 * @returns {Promise<{success: boolean, user?: Object, message?: string, status?: number, isNetworkError?: boolean}>}
 */
export const login = async (username, password) => {
  const cleanUsername = (username || '').trim();
  const cleanPassword = (password || '').trim();

  if (!cleanUsername || !cleanPassword) {
    return {
      success: false,
      message: 'Username and password are required.'
    };
  }

  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({ username: cleanUsername, password: cleanPassword })
    });

    const contentType = response.headers.get('content-type') || '';
    let data;
    if (contentType.includes('application/json')) {
      data = await response.json();
    } else {
      data = { detail: await response.text() };
    }

    if (!response.ok) {
      let message = 'Invalid username or password.';
      if (response.status === 403) {
        message = 'User account is inactive. Please contact your supervisor.';
      } else if (typeof data.detail === 'string' && data.detail) {
        message = data.detail;
      } else if (response.status >= 500) {
        message = `Authentication server error (HTTP ${response.status}).`;
      }
      return {
        success: false,
        status: response.status,
        message
      };
    }

    if (!data.access_token || !data.user) {
      return {
        success: false,
        message: 'Invalid response from authentication server.'
      };
    }

    const sessionUser = {
      userId: data.user.user_id || data.user.userId,
      name: data.user.name,
      username: data.user.username,
      role: data.user.role,
      token: data.access_token,
      loggedInAt: new Date().toISOString()
    };

    try {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionUser));
      localStorage.setItem(TOKEN_STORAGE_KEY, data.access_token);
    } catch (err) {
      console.error('Error storing auth session:', err);
    }

    return {
      success: true,
      user: sessionUser
    };
  } catch (err) {
    // Network or offline failure
    return {
      success: false,
      isNetworkError: true,
      message: 'Unable to connect to authentication server. An active network connection is required to log in.'
    };
  }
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
