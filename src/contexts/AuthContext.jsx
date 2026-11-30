import React, { createContext, useState, useEffect } from 'react';
import {
  clearExamCacheForIdentityChange,
  invalidateStudentExamQuestionCacheForProfile,
} from '../utils/studentExamQuestionCache';

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Check if user is logged in
    const checkAuth = async () => {
      try {
        const token = localStorage.getItem('token');
        if (token === 'http-only-cookie') {
          localStorage.removeItem('token');
        }
        const storedUserValue = localStorage.getItem('user');
        const storedUser = storedUserValue ? JSON.parse(storedUserValue) : null;
        if (storedUser) {
          setUser(storedUser);
        }
        // Fetch fresh user profile from backend /api/auth/me
        const meRes = await fetch('/api/auth/me', { credentials: 'include' });
        if (meRes.ok) {
          const meData = await meRes.json();
          if (meData?.authenticated) {
            clearExamCacheForIdentityChange(storedUser, meData);
            localStorage.setItem('user', JSON.stringify(meData));
            setUser(meData);
          } else {
            invalidateStudentExamQuestionCacheForProfile(storedUser);
            localStorage.removeItem('user');
            setUser(null);
          }
        } else if (meRes.status === 401 || meRes.status === 403) {
          invalidateStudentExamQuestionCacheForProfile(storedUser);
          localStorage.removeItem('user');
          setUser(null);
        }
      } catch (error) {
        console.error('Auth error', error);
      } finally {
        setLoading(false);
      }
    };
    checkAuth();
  }, []);

  const login = (userData, token) => {
    clearExamCacheForIdentityChange(user, userData);
    if (token && token !== 'http-only-cookie') {
      localStorage.setItem('token', token);
    } else {
      localStorage.removeItem('token');
    }
    localStorage.setItem('user', JSON.stringify(userData));
    setUser(userData);
  };

  const logout = async () => {
    invalidateStudentExamQuestionCacheForProfile(user);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch (e) {
      console.warn('Logout endpoint call failed:', e);
    }
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};
