import React from 'react';
import { reportClientError } from '../services/errorReporting';

// A crash in one screen used to leave a blank white page. This catches it,
// records it, and offers a way back. It sits outside the app's context, so
// its two strings follow the saved language directly.
const copy = {
  ro: { title: 'Ceva nu a mers.', text: 'Am notat problema. Repornește aplicația ca să continui.', action: 'Repornește' },
  en: { title: 'Something went wrong.', text: 'We noted the problem. Restart the app to continue.', action: 'Restart' },
};

function savedLanguage() {
  try { return localStorage.getItem('petpal:lang') === 'en' ? 'en' : 'ro'; } catch { return 'ro'; }
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error(error);
    reportClientError('CRASH', error, info?.componentStack || '');
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const text = copy[savedLanguage()];
    return <div role="alert" data-testid="crash-screen" className="pp-state" style={{ minHeight: '100vh', padding: 24, textAlign: 'center' }}>
      <h1 className="ui-title-m">{text.title}</h1>
      <p className="ui-small">{text.text}</p>
      <button type="button" className="ui-btn ui-btn-primary" onClick={() => window.location.reload()}><span>{text.action}</span></button>
    </div>;
  }
}
