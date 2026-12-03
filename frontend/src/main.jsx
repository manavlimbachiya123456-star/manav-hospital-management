import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import AppRoutes from './routes/AppRoutes';
import './styles.css';

class Boundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e) { console.error(e); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <h2>Something went wrong on this screen.</h2>
        <p>Your data is safe. Please reload the page and try again.</p>
        <button className="btn" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')).render(
  <Boundary><BrowserRouter><AuthProvider><AppRoutes /></AuthProvider></BrowserRouter></Boundary>,
);
