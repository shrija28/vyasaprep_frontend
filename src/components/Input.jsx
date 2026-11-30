import React, { useId, useState } from 'react';
import { EyeIcon, EyeOffIcon } from './index';
import './Input.css';

/**
 * Reusable Input component
 * Types: text, email, password, number, search, textarea
 * Includes label, helper text, error display
 */
const Input = ({
  id,
  label,
  type = 'text',
  placeholder = '',
  value = '',
  onChange = () => {},
  onBlur = () => {},
  error = '',
  helperText = '',
  disabled = false,
  required = false,
  icon = null,
  className = '',
  rows = 3,
  ...props
}) => {
  const [showPassword, setShowPassword] = useState(false);

  const generatedId = useId();
  const inputId = id || generatedId;
  const errorId = `${inputId}-error`;
  const helperId = `${inputId}-helper`;
  const isTextarea = type === 'textarea';
  const displayType = type === 'password' && showPassword ? 'text' : type;
  const describedBy = error ? errorId : helperText ? helperId : undefined;

  const inputClasses = `input-field ${error ? 'input-error' : ''} ${className}`.trim();

  return (
    <div className="input-wrapper">
      {label && (
        <label htmlFor={inputId} className="input-label">
          {label}
          {required && <span className="input-required">*</span>}
        </label>
      )}

      <div className="input-container">
        {icon && <span className="input-icon-left">{icon}</span>}

        {isTextarea ? (
          <textarea
            id={inputId}
            className={inputClasses}
            placeholder={placeholder}
            value={value}
            onChange={onChange}
            onBlur={onBlur}
            disabled={disabled}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            rows={rows}
            {...props}
          />
        ) : (
          <input
            id={inputId}
            type={displayType}
            className={inputClasses}
            placeholder={placeholder}
            value={value}
            onChange={onChange}
            onBlur={onBlur}
            disabled={disabled}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            {...props}
          />
        )}

        {type === 'password' && (
          <button
            type="button"
            className="input-icon-right input-password-toggle"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text-secondary)' }}
          >
            {showPassword ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
          </button>
        )}
      </div>

      {error && <div id={errorId} className="input-error-text">{error}</div>}
      {helperText && !error && <div id={helperId} className="input-helper-text">{helperText}</div>}
    </div>
  );
};

export default Input;
