import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import BrandLogo from './BrandLogo';
import Sidebar from './Sidebar';

const publicLinks = [
  { to: '/', label: 'Home', end: true },
  { to: '/#features', label: 'Features' },
  { to: '/#subjects', label: 'Subjects' },
  { to: '/#how-it-works', label: 'How it Works' },
  { to: '/#pricing', label: 'Pricing' },
];

const Navbar = () => {
  const location = useLocation();

  useEffect(() => {
    if (!location.hash) return undefined;
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!target) return undefined;
    const frame = window.requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.hash, location.pathname]);

  const items = [
    ...publicLinks.map((link) => ({
      ...link,
      active: location.pathname === '/' && (
        link.to === '/' ? !location.hash : location.hash === link.to.slice(1)
      ),
    })),
    {
      to: '/login',
      label: 'Login',
      active: location.pathname === '/login',
    },
    {
      to: '/register',
      label: 'Create Account',
      variant: 'primary',
      active: location.pathname === '/register',
    },
  ];

  return (
    <Sidebar
      title=""
      role="Public"
      logo={<BrandLogo size="md" />}
      items={items}
      variant="public"
    />
  );
};

export default Navbar;
