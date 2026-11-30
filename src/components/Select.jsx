import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './Select.css';

const MENU_GAP = 6;
const VIEWPORT_PADDING = 8;
const OPTION_HEIGHT = 40;
const MAX_MENU_HEIGHT = 320;

const getTextContent = (children) => React.Children.toArray(children)
  .map((child) => React.isValidElement(child)
    ? getTextContent(child.props.children)
    : String(child))
  .join('');

const getChildOptions = (children) => React.Children.toArray(children).flatMap((child) => {
  if (!React.isValidElement(child)) return [];
  if (child.type === React.Fragment || child.type === 'optgroup') {
    return getChildOptions(child.props.children);
  }
  if (child.type !== 'option') return [];

  const label = getTextContent(child.props.children);
  return [{
    value: String(child.props.value ?? label),
    label,
    disabled: Boolean(child.props.disabled),
  }];
});

const getOptionList = (children, options, placeholder) => {
  if (children !== null && children !== undefined) return getChildOptions(children);

  return [
    { value: '', label: placeholder, disabled: false },
    ...options.map((option) => ({
      value: String(option.value ?? option.label ?? ''),
      label: option.label ?? option.value ?? '',
      disabled: Boolean(option.disabled),
    })),
  ];
};

const getNextEnabledIndex = (options, startIndex, direction) => {
  if (!options.length) return -1;
  for (let step = 1; step <= options.length; step += 1) {
    const index = (startIndex + direction * step + options.length * 2) % options.length;
    if (!options[index]?.disabled) return index;
  }
  return -1;
};

const Select = ({
  id,
  label,
  options = [],
  value,
  defaultValue,
  onChange,
  error = '',
  disabled = false,
  required = false,
  placeholder = 'Select an option...',
  helperText = '',
  className = '',
  wrapperClassName = '',
  children = null,
  onClick,
  onKeyDown,
  name,
  form,
  ...props
}) => {
  const generatedId = useId();
  const selectId = id || generatedId;
  const labelId = `${selectId}-label`;
  const errorId = `${selectId}-error`;
  const helperId = `${selectId}-helper`;
  const listboxId = `${selectId}-listbox`;
  const selectOptions = getOptionList(children, options, placeholder);
  const initialValue = defaultValue !== undefined
    ? defaultValue
    : selectOptions[0]?.value ?? '';
  const [uncontrolledValue, setUncontrolledValue] = useState(String(initialValue));
  const selectedValue = value !== undefined ? String(value ?? '') : uncontrolledValue;
  const selectedIndex = selectOptions.findIndex((option) => option.value === selectedValue);
  const selectedOption = selectedIndex >= 0 ? selectOptions[selectedIndex] : null;
  const selectedLabel = selectedOption?.label ?? placeholder;
  const isControlled = value !== undefined;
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

  const closeMenu = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    setActiveIndex(-1);
    setPosition(null);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const openMenu = () => {
    const selectedIsEnabled = selectedIndex >= 0 && !selectOptions[selectedIndex]?.disabled;
    setActiveIndex(selectedIsEnabled
      ? selectedIndex
      : getNextEnabledIndex(selectOptions, -1, 1));
    setPosition(null);
    setIsOpen(true);
  };

  const selectOption = (index) => {
    const option = selectOptions[index];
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
      nativeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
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
      const width = Math.min(triggerRect.width, Math.max(0, viewportWidth - VIEWPORT_PADDING * 2));
      const desiredHeight = Math.min(
        MAX_MENU_HEIGHT,
        Math.max(48, selectOptions.length * OPTION_HEIGHT + 12),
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
      const maxLeft = Math.max(VIEWPORT_PADDING, viewportWidth - width - VIEWPORT_PADDING);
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
          previous.width === width &&
          previous.maxHeight === maxHeight &&
          previous.opensAbove === opensAbove
        ) {
          return previous;
        }
        return { left, top, width, maxHeight, opensAbove };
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
  }, [closeMenu, isOpen, selectOptions.length]);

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
    if (event.defaultPrevented) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      if (!isOpen) {
        openMenu();
        return;
      }
      setActiveIndex((currentIndex) => {
        const startIndex = currentIndex >= 0 ? currentIndex : selectedIndex;
        return getNextEnabledIndex(selectOptions, startIndex, direction);
      });
      return;
    }

    if (event.key === 'Home' && isOpen) {
      event.preventDefault();
      setActiveIndex(getNextEnabledIndex(selectOptions, -1, 1));
      return;
    }

    if (event.key === 'End' && isOpen) {
      event.preventDefault();
      setActiveIndex(getNextEnabledIndex(selectOptions, 0, -1));
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!isOpen) {
        openMenu();
        return;
      }
      selectOption(activeIndex >= 0 ? activeIndex : selectedIndex);
      return;
    }

    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      closeMenu(true);
      return;
    }

    if (event.key === 'Tab' && isOpen) closeMenu();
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
        className="select-menu"
        role="listbox"
        aria-labelledby={label ? labelId : props['aria-label'] ? undefined : selectId}
        style={{
          position: 'fixed',
          top: position.top,
          left: position.left,
          width: position.width,
          maxHeight: position.maxHeight,
          zIndex: 1400,
        }}
      >
        {selectOptions.length ? selectOptions.map((option, index) => {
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
                'select-option',
                isSelected ? 'select-option-selected' : '',
                isActive ? 'select-option-active' : '',
                option.disabled ? 'select-option-disabled' : '',
              ].filter(Boolean).join(' ')}
              role="option"
              aria-selected={isSelected}
              aria-disabled={Boolean(option.disabled)}
              onMouseMove={() => {
                if (!option.disabled) setActiveIndex(index);
              }}
              onClick={() => selectOption(index)}
            >
              <span>{option.label}</span>
              {isSelected && <span className="select-option-check" aria-hidden="true">✓</span>}
            </div>
          );
        }) : (
          <div className="select-menu-empty" role="presentation">No options available</div>
        )}
      </div>,
      document.body,
    )
    : null;

  return (
    <div ref={rootRef} className={`input-wrapper ${wrapperClassName}`.trim()}>
      {label && (
        <label id={labelId} htmlFor={selectId} className="input-label">
          {label}
          {required && <span className="input-required">*</span>}
        </label>
      )}

      <select
        ref={nativeSelectRef}
        id={`${selectId}-native`}
        className="select-native-control"
        name={name}
        form={form}
        value={selectedValue}
        onChange={onChange}
        onInvalid={handleNativeInvalid}
        disabled={disabled}
        required={required}
        tabIndex={-1}
        aria-hidden="true"
      >
        {selectOptions.map((option, index) => (
          <option key={`${option.value}-${index}`} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>

      <button
        {...props}
        ref={triggerRef}
        id={selectId}
        type="button"
        value={selectedValue}
        role="combobox"
        className={`select-field ${error ? 'input-error' : ''} ${className}`.trim()}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={isOpen && activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined}
        aria-labelledby={label ? `${labelId} ${selectId}` : props['aria-labelledby']}
        aria-required={required || undefined}
        aria-invalid={error ? true : nativeInvalid || props['aria-invalid']}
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
        <span className="select-field-value">{selectedLabel}</span>
        <svg className="select-field-chevron" aria-hidden="true" viewBox="0 0 16 16">
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
        </svg>
      </button>

      {menu}
      {error && <div id={errorId} className="input-error-text">{error}</div>}
      {helperText && !error && <div id={helperId} className="input-helper-text">{helperText}</div>}
    </div>
  );
};

export default Select;
