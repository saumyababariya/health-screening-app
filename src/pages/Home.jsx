import React from 'react';
import { Link } from 'react-router-dom';
import { 
  HeartPulse, 
  Activity, 
  ShieldCheck, 
  Stethoscope, 
  ArrowRight, 
  CheckCircle2, 
  UserPlus, 
  ClipboardCheck, 
  BarChart3 
} from 'lucide-react';
import './Home.css';

const Home = () => {
  return (
    <div className="home-container animate-fade-in">
      {/* Hero Section */}
      <section className="hero-section">
        <div className="hero-content">
          <div className="hero-pill">
            <ShieldCheck size={16} />
            <span>Healthcare Screening Platform</span>
          </div>

          <h1 className="hero-title">
            Early Health Screening for <span>Frontline Healthcare Workers</span>
          </h1>

          <p className="hero-description">
            A Mobile-First PWA empowering ASHA workers to screen adults for Diabetes, Hypertension, and Cardiovascular Disease—enabling early detection and supervisor triage.
          </p>

          <div className="hero-actions">
            <Link to="/screening" className="btn-primary-hero">
              <Stethoscope size={18} />
              <span>Start Patient Screening</span>
              <ArrowRight size={18} />
            </Link>

            <Link to="/dashboard" className="btn-secondary-hero">
              <BarChart3 size={18} />
              <span>Supervisor Dashboard</span>
            </Link>
          </div>
        </div>

        <div className="hero-visual">
          <div className="hero-card-stack">
            <div className="hero-feature-item">
              <div className="hero-feature-icon">
                <HeartPulse size={22} />
              </div>
              <div className="hero-feature-text">
                <h4>3 Major Conditions</h4>
                <p>Diabetes, HTN & CVD Risk Screening</p>
              </div>
            </div>

            <div className="hero-feature-item">
              <div className="hero-feature-icon">
                <Activity size={22} />
              </div>
              <div className="hero-feature-text">
                <h4>Mobile-First PWA</h4>
                <p>Designed for field health workers</p>
              </div>
            </div>

            <div className="hero-feature-item">
              <div className="hero-feature-icon">
                <ShieldCheck size={22} />
              </div>
              <div className="hero-feature-text">
                <h4>Supervisor Triage</h4>
                <p>Priority alerts for high-risk patients</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Disease Cards Section */}
      <section className="diseases-section">
        <div className="section-header">
          <span className="section-tag">Screening Focus</span>
          <h2 className="section-title">Key Non-Communicable Diseases</h2>
          <p className="section-subtitle">
            Early clinical assessment algorithms for three major chronic conditions
          </p>
        </div>

        <div className="diseases-grid">
          {/* Diabetes */}
          <div className="disease-card">
            <div className="disease-icon-wrapper disease-icon-diabetes">
              <Activity size={28} />
            </div>
            <h3 className="disease-name">Diabetes Screening</h3>
            <p className="disease-desc">
              Identifies early risk factors such as elevated blood glucose levels, high BMI, family history, and symptom indicators like frequent urination.
            </p>
            <div className="disease-factors-list">
              <span className="factor-tag">Blood Glucose</span>
              <span className="factor-tag">BMI & Waist</span>
              <span className="factor-tag">Family History</span>
            </div>
          </div>

          {/* Hypertension */}
          <div className="disease-card">
            <div className="disease-icon-wrapper disease-icon-htn">
              <HeartPulse size={28} />
            </div>
            <h3 className="disease-name">Hypertension Assessment</h3>
            <p className="disease-desc">
              Evaluates Systolic and Diastolic blood pressure readings, lifestyle factors (tobacco & alcohol), physical activity, and headache/dizziness symptoms.
            </p>
            <div className="disease-factors-list">
              <span className="factor-tag">Systolic / Diastolic BP</span>
              <span className="factor-tag">Lifestyle Factors</span>
              <span className="factor-tag">Dizziness Check</span>
            </div>
          </div>

          {/* Cardiovascular Disease */}
          <div className="disease-card">
            <div className="disease-icon-wrapper disease-icon-cvd">
              <Stethoscope size={28} />
            </div>
            <h3 className="disease-name">Cardiovascular Disease (CVD)</h3>
            <p className="disease-desc">
              Assesses composite cardiovascular risk including chest discomfort, shortness of breath, blood pressure, tobacco use, and age parameters.
            </p>
            <div className="disease-factors-list">
              <span className="factor-tag">Chest Discomfort</span>
              <span className="factor-tag">Breathlessness</span>
              <span className="factor-tag">Smoking History</span>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works Section */}
      <section className="workflow-section">
        <div className="section-header">
          <span className="section-tag">Step-by-Step Workflow</span>
          <h2 className="section-title">How Asha HealthScreen Works</h2>
          <p className="section-subtitle">
            A seamless screening cycle for ASHA workers in community settings
          </p>
        </div>

        <div className="workflow-steps-grid">
          <div className="step-card">
            <div className="step-num">1</div>
            <h3 className="step-title">Patient Data Entry</h3>
            <p className="step-desc">
              ASHA worker inputs patient age, body measurements, vital signs, lifestyle, and family history.
            </p>
          </div>

          <div className="step-card">
            <div className="step-num">2</div>
            <h3 className="step-title">Risk Assessment</h3>
            <p className="step-desc">
              Automated screening logic computes probability scores for Diabetes, HTN, and CVD.
            </p>
          </div>

          <div className="step-card">
            <div className="step-num">3</div>
            <h3 className="step-title">Immediate Guidance</h3>
            <p className="step-desc">
              Instantly view risk levels (Low, Medium, High) with top contributing factors for patient counseling.
            </p>
          </div>

          <div className="step-card">
            <div className="step-num">4</div>
            <h3 className="step-title">Supervisor Triage</h3>
            <p className="step-desc">
              High-risk cases trigger priority alerts on the Supervisor Dashboard for clinical follow-up.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};

export default Home;
