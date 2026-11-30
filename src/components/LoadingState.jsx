import React from 'react';
import './LoadingState.css';

/**
 * Loading state component
 * Shows spinner and optional message
 */
const LoadingState = ({
  message = 'Loading...',
  size = 'md',
  fullPage = false,
}) => {
  const containerClasses = `loading-state loading-state-${size} ${
    fullPage ? 'loading-state-fullpage' : ''
  }`;

  return (
    <div
      className={containerClasses}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-busy="true"
      aria-label={message || 'Loading'}
    >
      <div className="loading-spinner" aria-hidden="true"></div>
      {message && <p className="loading-message">{message}</p>}
    </div>
  );
};

export default LoadingState;
