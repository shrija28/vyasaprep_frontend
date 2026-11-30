import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './CustomDropdown.css';

const MENU_GAP = 6;
const VIEWPORT_PADDING = 8;
const OPTION_HEIGHT = 42;
const MAX_MENU_HEIGHT = 320;

const normalizeOptions = (options = []) => (
  Array.isArray(options)
    ? options.map((option) => {
        if (option !== null && typeof option === 'object') {
          const rawValue = option.value ?? option.id ?? option.label ?? '';
          const label = option.label ?? option.name ?? option.title ?? rawValue;
          return {
            value: String(rawValue),
            rawValue,
            label: String(label),
            disabled: Boolean(option.disabled),
          };
        }
        return {
          value: String(option ?? ''),
          rawValue: option,
          label: String(option ?? ''),
          disabled: false,
        };
      })
    : []
);

const getNextEnabledIndex = (options, startIndex, direction) => {
  if (!options.length) return -1;
  for (let step = 1; step <= options.length; step += 1) {
    const index = (startIndex + direction * step + options.length * 2) % options.length;
    if (!options[index]?.disabled) return index;
  }
  return -1;
};

const CustomDropdown = ({
  id,
  label = '',
  required = false,
  placeholder = 'Select an option',
  options = [],
  value,
  defaultValue,
  onChange,
  width,
  disabled = false,
  error = '',
  helperText = '',
  className = '',
  wrapperClassName = '',
  menuClassName = '',
  style,
  name,
  form,
  onClick,
  onKeyDown,
  ...props
}) => {
  const generatedId = useId();
  const dropdownId = id || generatedId;
  const labelId = `${dropdownId}-label`;
  const listboxId = `${dropdownId}-listbox`;
  const errorId = `${dropdownId}-error`;
  const helperId = `${dropdownId}-helper`;

  const normalizedOptions = useMemo(() => normalizeOptions(options), [options]);
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(() => (
    defaultValue !== undefined && defaultValue !== null ? String(defaultValue) : ''
  ));

  const selectedValue = isControlled
    ? (value === null || value === undefined ? '' : String(value))
    : uncontrolledValue;

  const selectedIndex = normalizedOptions.findIndex((opt) => opt.value === selectedValue);
  const selectedOption = selectedIndex >= 0 ? normalizedOptions[selectedIndex] : null;
  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const nativeSelectRef = useRef(null);
  const menuRef = useRef(null);
  const optionRefs = useRef(new Map());

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState(null);
  const [nativeInvalid, setNativeInvalid] = useState(false);

  const describedBy = [
    error ? errorId : null,
    helperText && !error ? helperId : null,
    props['aria-describedby'] || null,
  ].filter(Boolean).join(' ') || undefined;

  const resolvedWidth = typeof width === 'number' ? `${width}px` : width;
  const wrapperStyle = resolvedWidth
    ? { width: resolvedWidth, maxWidth: '100%', ...style }
    : style;

  const closeMenu = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    setActiveIndex(-1);
    setPosition(null);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const openMenu = () => {
    if (disabled) return;
    const selectedIsEnabled = selectedIndex >= 0 && !normalizedOptions[selectedIndex]?.disabled;
    setActiveIndex(
      selectedIsEnabled
        ? selectedIndex
        : getNextEnabledIndex(normalizedOptions, -1, 1)
    );
    setPosition(null);
    setIsOpen(true);
  };

  const selectOption = (index) => {
    const option = normalizedOptions[index];
    if (!option || option.disabled) return;

    setNativeInvalid(required && option.value === '');
    if (!isControlled) setUncontrolledValue(option.value);

    const nativeSelect = nativeSelectRef.current;
    if (nativeSelect && nativeSelect.value !== option.value) {
      const valueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        'value',
      )?.set;
      valueSetter?.call(nativeSelect, option.value);
    }

    onChange?.(option.rawValue, option);
    closeMenu(true);
  };

  useLayoutEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;

      const triggerRect = trigger.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = window.visualViewport?.height || window.innerHeight;

      if (triggerRect.bottom <= 0 || triggerRect.top >= viewportHeight) {
        closeMenu();
        return;
      }

      const menuWidth = Math.min(
        triggerRect.width,
        Math.max(0, viewportWidth - VIEWPORT_PADDING * 2),
      );
      const desiredHeight = Math.min(
        MAX_MENU_HEIGHT,
        Math.max(54, normalizedOptions.length * OPTION_HEIGHT + 14),
      );
      const spaceBelow = Math.max(
        0,
        viewportHeight - triggerRect.bottom - MENU_GAP - VIEWPORT_PADDING,
      );
      const spaceAbove = Math.max(0, triggerRect.top - MENU_GAP - VIEWPORT_PADDING);
      const opensAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
      const availableSpace = opensAbove ? spaceAbove : spaceBelow;
      const maxHeight = Math.min(
        MAX_MENU_HEIGHT,
        availableSpace,
        Math.max(0, viewportHeight - VIEWPORT_PADDING * 2),
      );
      const menuHeight = Math.min(desiredHeight, maxHeight);
      const maxLeft = Math.max(VIEWPORT_PADDING, viewportWidth - menuWidth - VIEWPORT_PADDING);
      const left = Math.max(VIEWPORT_PADDING, Math.min(triggerRect.left, maxLeft));
      const preferredTop = opensAbove
        ? triggerRect.top - MENU_GAP - menuHeight
        : triggerRect.bottom + MENU_GAP;
      const top = Math.max(
        VIEWPORT_PADDING,
        Math.min(preferredTop, viewportHeight - VIEWPORT_PADDING - menuHeight),
      );

      setPosition((previous) => {
        if (
          previous &&
          previous.left === left &&
          previous.top === top &&
          previous.width === menuWidth &&
          previous.maxHeight === maxHeight &&
          previous.opensAbove === opensAbove
        ) {
          return previous;
        }
        return { left, top, width: menuWidth, maxHeight, opensAbove };
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);

    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener('resize', updatePosition);
    visualViewport?.addEventListener('scroll', updatePosition);

    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      visualViewport?.removeEventListener('resize', updatePosition);
      visualViewport?.removeEventListener('scroll', updatePosition);
    };
  }, [closeMenu, isOpen, normalizedOptions.length]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleOutsideInteraction = (event) => {
      const target = event.target;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu();
    };

    document.addEventListener('pointerdown', handleOutsideInteraction);
    document.addEventListener('focusin', handleOutsideInteraction);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideInteraction);
      document.removeEventListener('focusin', handleOutsideInteraction);
    };
  }, [closeMenu, isOpen]);

  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    optionRefs.current.get(activeIndex)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const handleKeyDown = (event) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      if (!isOpen) {
        openMenu();
        return;
      }
      setActiveIndex((currentIndex) => {
        const startIndex = currentIndex >= 0 ? currentIndex : selectedIndex;
        return getNextEnabledIndex(normalizedOptions, startIndex, direction);
      });
      return;
    }

    if (event.key === 'Home' && isOpen) {
      event.preventDefault();
      setActiveIndex(getNextEnabledIndex(normalizedOptions, -1, 1));
      return;
    }

    if (event.key === 'End' && isOpen) {
      event.preventDefault();
      setActiveIndex(getNextEnabledIndex(normalizedOptions, 0, -1));
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!isOpen) {
        openMenu();
        return;
      }
      const targetIndex = activeIndex >= 0 ? activeIndex : selectedIndex;
      if (targetIndex >= 0) selectOption(targetIndex);
      else closeMenu(true);
      return;
    }

    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }

    if (event.key === 'Tab' && isOpen) {
      closeMenu();
    }
  };

  const handleNativeInvalid = () => {
    setNativeInvalid(true);
    openMenu();
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const menu = isOpen && position && typeof document !== 'undefined'
    ? createPortal(
      <div
        ref={menuRef}
        id={listboxId}
        className={`custom-dropdown-menu ${menuClassName}`.trim()}
        role="listbox"
        aria-labelledby={label ? labelId : props['aria-label'] ? undefined : dropdownId}
        style={{
          position: 'fixed',
          top: position.top,
          left: position.left,
          width: position.width,
          maxHeight: position.maxHeight,
          zIndex: 1400,
        }}
      >
        {normalizedOptions.length ? normalizedOptions.map((option, index) => {
          const isSelected = index === selectedIndex;
          const isActive = index === activeIndex;
          return (
            <div
              key={`${option.value}-${index}`}
              ref={(element) => {
                if (element) optionRefs.current.set(index, element);
                else optionRefs.current.delete(index);
              }}
              id={`${listboxId}-option-${index}`}
              className={[
                'custom-dropdown-option',
                isSelected ? 'is-selected' : '',
                isActive ? 'is-active' : '',
                option.disabled ? 'is-disabled' : '',
              ].filter(Boolean).join(' ')}
              role="option"
              aria-selected={isSelected}
              aria-disabled={option.disabled}
              onMouseMove={() => {
                if (!option.disabled) setActiveIndex(index);
              }}
              onClick={() => selectOption(index)}
            >
              <span className="custom-dropdown-option-label">{option.label}</span>
              {isSelected && (
                <span className="custom-dropdown-check" aria-hidden="true">
                  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
                  </svg>
                </span>
              )}
            </div>
          );
        }) : (
          <div className="custom-dropdown-empty" role="presentation">
            No options available
          </div>
        )}
      </div>,
      document.body,
    )
    : null;

  return (
    <div
      ref={rootRef}
      className={`custom-dropdown ${wrapperClassName}`.trim()}
      style={wrapperStyle}
    >
      {label && (
        <label id={labelId} htmlFor={dropdownId} className="custom-dropdown-label">
          {label}
          {required && <span className="custom-dropdown-required" aria-hidden="true">*</span>}
        </label>
      )}

      <select
        ref={nativeSelectRef}
        id={`${dropdownId}-native`}
        className="custom-dropdown-native-control"
        name={name}
        form={form}
        value={selectedValue}
        onChange={(event) => {
          const nextIdx = normalizedOptions.findIndex((opt) => opt.value === event.target.value);
          if (nextIdx >= 0) selectOption(nextIdx);
        }}
        onInvalid={handleNativeInvalid}
        disabled={disabled}
        required={required}
        tabIndex={-1}
        aria-hidden="true"
      >
        {!selectedOption && <option value="">{placeholder}</option>}
        {normalizedOptions.map((option, index) => (
          <option key={`${option.value}-${index}`} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>

      <button
        {...props}
        ref={triggerRef}
        id={dropdownId}
        type="button"
        role="combobox"
        className={`custom-dropdown-trigger ${error || nativeInvalid ? 'is-error' : ''} ${className}`.trim()}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={isOpen && activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined}
        aria-labelledby={label ? `${labelId} ${dropdownId}` : props['aria-labelledby']}
        aria-required={required || undefined}
        aria-invalid={Boolean(error || nativeInvalid) || props['aria-invalid']}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={(event) => {
          onClick?.(event);
          if (event.defaultPrevented) return;
          if (isOpen) closeMenu();
          else openMenu();
        }}
        onKeyDown={handleKeyDown}
      >
        <span className={`custom-dropdown-value${selectedOption ? '' : ' is-placeholder'}`}>
          {displayLabel}
        </span>
        <svg className="custom-dropdown-chevron" aria-hidden="true" viewBox="0 0 16 16">
          <path
            d="m4 6 4 4 4-4"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.8"
          />
        </svg>
      </button>

      {menu}

      {error && (
        <div id={errorId} className="custom-dropdown-error-text" role="alert">
          {error}
        </div>
      )}
      {helperText && !error && (
        <div id={helperId} className="custom-dropdown-helper-text">
          {helperText}
        </div>
      )}
    </div>
  );
};

export default CustomDropdown;
