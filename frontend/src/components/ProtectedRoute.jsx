import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { getCurrentUser, isAuthenticated } from '../services/auth';

/**
 * Protected Route Component enforcing Authentication & Role-Based Access Control (RBAC).
 * 
 * @param {Object} props
 * @param {Array<string>} [props.allowedRoles] Optional array of allowed roles (e.g. ['SUPERVISOR'])
 * @param {React.ReactNode} [props.children] Optional child elements
 */
const ProtectedRoute = ({ allowedRoles, children }) => {
  const isAuth = isAuthenticated();
  const user = getCurrentUser();

  if (!isAuth || !user) {
    return <Navigate to="/login" replace />;
  }

  // Enforce Role-Based Access Control if allowedRoles is specified
  if (allowedRoles && allowedRoles.length > 0) {
    if (!allowedRoles.includes(user.role)) {
      if (user.role === 'SUPERVISOR') {
        return <Navigate to="/dashboard" replace />;
      }
      if (user.role === 'ASHA') {
        return <Navigate to="/" replace />;
      }
      return <Navigate to="/login" replace />;
    }
  }

  return children ? children : <Outlet />;
};

export default ProtectedRoute;
