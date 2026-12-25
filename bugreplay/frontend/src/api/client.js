import axios from 'axios';

import {Capacitor} from '@capacitor/core';
const usb = Capacitor.isNativePlatform() && window.location.protocol==='http:';
export const API_BASE = import.meta.env.VITE_API_URL || (usb?'http://localhost:4000/api':'/api');

export const api = axios.create({
  baseURL: API_BASE,
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('bugreplay_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && !err.config?.url?.includes('/auth/login') && !err.config?.url?.includes('/demo/')) {
      localStorage.removeItem('bugreplay_token');
    }
    return Promise.reject(err);
  }
);

export const bugApi = {
  health: () => api.get('/health').then((r) => r.data),
  login: (email, password) => api.post('/auth/login', { email, password }).then((r) => r.data),
  register: (name, email, password) => api.post('/auth/register', { name, email, password }).then((r) => r.data),
  me: () => api.get('/auth/me').then((r) => r.data),

  listProjects: () => api.get('/projects').then((r) => r.data),
  createProject: (payload) => api.post('/projects', payload).then((r) => r.data),

  listBugs: (params) => api.get('/bugs', { params }).then((r) => r.data),
  getBug: (id) => api.get(`/bugs/${id}`).then((r) => r.data),
  listClusters: (projectId) => api.get('/bugs/clusters', { params: { projectId } }).then((r) => r.data),
  ingestBug: (payload, apiKey) =>
    api.post('/bugs/ingest', payload, { headers: apiKey ? { 'x-bugreplay-key': apiKey } : {} }).then((r) => r.data),
  updateBug: (id, patch) => api.patch(`/bugs/${id}`, patch).then((r) => r.data),
  deleteBug: (id) => api.delete(`/bugs/${id}`).then((r) => r.data),
  analyzeBug: (id) => api.post(`/bugs/${id}/analyze`).then((r) => r.data),
  generatePlaywright: (id, baseUrl) => api.post(`/bugs/${id}/playwright`, { baseUrl }).then((r) => r.data),
  getGitHubMarkdown: (id) => api.get(`/bugs/${id}/github-markdown`).then((r) => r.data),
  createGitHubIssue: (id, payload) => api.post(`/bugs/${id}/github-issue`, payload).then((r) => r.data),

  getSettings: () => api.get('/settings').then((r) => r.data),
  updateSettings: (patch) => api.put('/settings', patch).then((r) => r.data),
  cleanupRetention: (retentionDays) => api.post('/settings/cleanup', { retentionDays }).then((r) => r.data),
  resetDemo: () => api.post('/settings/reset-demo').then((r) => r.data),
};
