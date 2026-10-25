import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import Home from './pages/Home';
import ScreeningForm from './pages/ScreeningForm';
import ScreeningResult from './pages/ScreeningResult';
import Dashboard from './pages/Dashboard';
import { ROLES } from './services/auth';
import { initSyncQueue } from './services/syncService.js';

function App() {
  const [theme, setTheme] = React.useState(() => {
    return localStorage.getItem('health_screening_theme') || 'light';
  });

  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('health_screening_theme', theme);
  }, [theme]);

  React.useEffect(() => {
    const cleanup = initSyncQueue();
    return () => {
      cleanup();
    };
  }, []);

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  };

  return (
    <Router>
      <Navbar theme={theme} toggleTheme={toggleTheme} />
      <div style={{ padding: '1rem' }}>
        <Routes>
          {/* Public Login Route */}
          <Route path="/login" element={<Login />} />

          {/* Home Route accessible by ASHA and SUPERVISOR */}
          <Route element={<ProtectedRoute allowedRoles={[ROLES.ASHA, ROLES.SUPERVISOR]} />}>
            <Route path="/" element={<Home />} />
          </Route>

          {/* ASHA-Only Protected Routes */}
          <Route element={<ProtectedRoute allowedRoles={[ROLES.ASHA]} />}>
            <Route path="/screening" element={<ScreeningForm />} />
            <Route path="/result" element={<ScreeningResult />} />
          </Route>

          {/* Supervisor-Only Protected Route */}
          <Route element={<ProtectedRoute allowedRoles={[ROLES.SUPERVISOR]} />}>
            <Route path="/dashboard" element={<Dashboard />} />
          </Route>

          {/* Catch-all redirect to Home */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </Router>
  );
}

export default App;

