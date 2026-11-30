import React, { useContext, useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import { CrossIcon } from './icons';
import './Sidebar.css';

const Sidebar = ({
  items = [],
  title = 'VyasaPrep',
  icon = null,
  onLinkClick = null,
  logo = null,
  role = '',
  showLogout = false,
  headerActions = null,
  variant = 'authenticated',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const toggleRef = useRef(null);
  const sidebarRef = useRef(null);
  const { logout } = useContext(AuthContext);
  const navigate = useNavigate();
  const navigationId = `app-sidebar-${role.toLowerCase().replace(/[^a-z0-9-]/g, '-') || 'main'}`;
  const navigationLabel = role ? `${role} navigation` : 'Dashboard navigation';
  const sidebarVisible = isOpen || (variant === 'student' && isDesktop);
  const sidebarClassName = `sidebar-shell sidebar-shell-${variant}${isOpen ? ' sidebar-shell-open' : ''}${
    variant === 'student' && isCollapsed ? ' sidebar-shell-collapsed' : ''
  }`;

  const returnFocusToToggle = () => {
    if (toggleRef.current?.getClientRects().length) toggleRef.current.focus();
  };

  useEffect(() => {
    const desktopQuery = window.matchMedia('(min-width: 1024px)');
    const updateViewport = () => {
      setIsDesktop(desktopQuery.matches);
      setIsOpen(false);
    };
    updateViewport();
    desktopQuery.addEventListener('change', updateViewport);
    return () => desktopQuery.removeEventListener('change', updateViewport);
  }, []);

  const closeSidebar = () => {
    setIsOpen(false);
    returnFocusToToggle();
  };

  useEffect(() => {
    if (!isOpen) return undefined;

    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusFrame = window.requestAnimationFrame(() => {
      sidebarRef.current?.querySelector('a[href], button:not(:disabled)')?.focus();
    });

    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        toggleRef.current?.focus();
        return;
      }

      if (event.key === 'Tab') {
        const focusableItems = sidebarRef.current?.querySelectorAll('a[href], button:not(:disabled)');
        if (!focusableItems?.length) {
          event.preventDefault();
          toggleRef.current?.focus();
          return;
        }

        const firstItem = focusableItems[0];
        const lastItem = focusableItems[focusableItems.length - 1];
        const focusIsOutsideDrawer = !sidebarRef.current.contains(document.activeElement);

        if (event.shiftKey && (document.activeElement === firstItem || focusIsOutsideDrawer)) {
          event.preventDefault();
          lastItem.focus();
        } else if (!event.shiftKey && (document.activeElement === lastItem || focusIsOutsideDrawer)) {
          event.preventDefault();
          firstItem.focus();
        }
      }
    };

    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousBodyOverflow;
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  const handleLogout = async () => {
    setIsOpen(false);
    if (logout) {
      await logout();
    } else {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    }
    navigate('/login');
  };

  const handleLinkClick = () => {
    onLinkClick?.();
    setIsOpen(false);
    returnFocusToToggle();
  };

  const brand = logo || (icon ? <div className="sidebar-icon">{icon}</div> : null);

  return (
    <div className={sidebarClassName}>
      <header
        className="sidebar-mobile-header"
        onClick={(event) => {
          if (isOpen && !event.target.closest('.sidebar-toggle')) closeSidebar();
        }}
      >
        <div className="sidebar-header-left">
          <div className="sidebar-mobile-brand">
            {brand || <span className="sidebar-mobile-title">{title || 'VyasaPrep'}</span>}
          </div>
          <button
            ref={toggleRef}
            className="sidebar-toggle"
            type="button"
            aria-label={`${isOpen ? 'Close' : 'Open'} ${role ? `${role.toLowerCase()} ` : ''}navigation`}
            aria-expanded={isOpen}
            aria-controls={navigationId}
            onClick={() => setIsOpen((open) => !open)}
          >
            {isOpen
              ? <CrossIcon size={18} />
              : <span aria-hidden="true" className="sidebar-toggle-bars"><span /><span /><span /></span>}
          </button>
        </div>
        {variant === 'student' && isDesktop && (
          <button
            className="sidebar-collapse-toggle"
            type="button"
            aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} sidebar`}
            aria-expanded={!isCollapsed}
            aria-controls={navigationId}
            title={`${isCollapsed ? 'Expand' : 'Collapse'} sidebar`}
            onClick={() => setIsCollapsed((collapsed) => !collapsed)}
          >
            <svg className="sidebar-collapse-chevron" aria-hidden="true" viewBox="0 0 16 16">
              <path
                d={isCollapsed ? 'M6 3l5 5-5 5' : 'M10 3 5 8l5 5'}
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.8"
              />
            </svg>
          </button>
        )}
        {headerActions && <div className="sidebar-header-actions">{headerActions}</div>}
      </header>

      {isOpen && (
        <div
          className="sidebar-overlay"
          aria-hidden="true"
          onClick={closeSidebar}
        />
      )}

      <aside
        ref={sidebarRef}
        id={navigationId}
        className={`sidebar${isOpen ? ' sidebar-open' : ''}`}
        aria-label={navigationLabel}
        aria-hidden={!sidebarVisible}
        inert={!sidebarVisible}
      >
        {variant === 'student' && (
          <div className="sidebar-drawer-header">
            <button
              className="sidebar-drawer-close"
              type="button"
              aria-label={`Close ${role ? `${role.toLowerCase()} ` : ''}navigation`}
              onClick={closeSidebar}
            >
              <CrossIcon size={18} />
            </button>
          </div>
        )}
        <nav className="sidebar-nav" aria-label={`${role || 'Dashboard'} links`}>
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `sidebar-link${item.variant === 'primary' ? ' sidebar-link-primary' : ''}${
                  item.active ?? isActive ? ' sidebar-link-active' : ''
                }`
              }
              aria-label={item.label}
              title={variant === 'student' && isDesktop && isCollapsed ? item.label : undefined}
              onClick={handleLinkClick}
            >
              {item.icon && <span className="sidebar-link-icon">{item.icon}</span>}
              <span className="sidebar-link-label">{item.label}</span>
            </NavLink>
          ))}
        </nav>

        {showLogout && (
          <div className="sidebar-footer">
            <button type="button" className="sidebar-logout" onClick={handleLogout}>
              Logout
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};

export default Sidebar;
