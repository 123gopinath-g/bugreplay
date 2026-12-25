import React, { createContext, useContext, useEffect, useState } from 'react';
import { bugApi } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (window.location.hash.startsWith('#reset=')) {
      localStorage.removeItem('bugreplay_token');
      setLoading(false);
      return;
    }
    const token = localStorage.getItem('bugreplay_token');
    if (!token) {
      setLoading(false);
      return;
    }
    bugApi
      .me()
      .then((res) => setUser(res.user))
      .catch(() => {
        localStorage.removeItem('bugreplay_token');
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  async function login(email, password) {
    const data = await bugApi.login(email, password);
    localStorage.setItem('bugreplay_token', data.token);
    setUser(data.user);
    return data.user;
  }

  async function register(name, email, password) {
    const data = await bugApi.register(name, email, password);
    localStorage.setItem('bugreplay_token', data.token);
    setUser(data.user);
    return data.user;
  }

  function logout() {
    localStorage.removeItem('bugreplay_token');
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
