import React from 'react';
import { NavLink } from 'react-router-dom';
import { Activity, ClipboardList, LayoutDashboard, FileSpreadsheet, Home } from 'lucide-react';
import './Navbar.css';

const Navbar = () => {
  return (
    <header className="navbar-container">
      <div className="navbar-inner">
        <NavLink to="/" className="navbar-brand">
          <div className="navbar-logo-icon">
            <Activity size={22} strokeWidth={2.5} />
          </div>
          <div className="navbar-brand-text">
            <span className="navbar-title">Asha HealthScreen</span>
            <span className="navbar-tag">PWA Platform</span>
          </div>
        </NavLink>

        <nav>
          <ul className="navbar-links">
            <li>
              <NavLink to="/" end className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                <Home size={16} />
                <span>Home</span>
              </NavLink>
            </li>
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
              <NavLink to="/dashboard" className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                <LayoutDashboard size={16} />
                <span>Supervisor Dashboard</span>
              </NavLink>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
};

export default Navbar;
