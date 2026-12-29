/**
 * ResumeIQ — API Client
 * Axios-based with JWT interceptor
 */

import axios from 'axios';

const api = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  timeout: 120000,
  headers: { 'Content-Type': 'application/json' },
});

export const getApiErrorMessage = (error, fallback = 'Something went wrong. Please try again.') => {
  if (error?.code === 'ERR_NETWORK' || (error?.response?.status >= 500 && !error.response.data?.detail) || error?.code === 'ECONNABORTED') {
    return 'ResumeIQ could not reach the service. Please try again in a moment.';
  }
  const detail = error?.response?.data?.detail;
  const legacy = error?.response?.data?.error;
  if (Array.isArray(detail) && detail[0]?.msg) return detail[0].msg;
  if (typeof detail === 'string') return detail;
  if (typeof legacy === 'string') return legacy;
  if (legacy?.message) return legacy.message;
  return error?.message || fallback;
};

// ─── JWT Interceptor ─────────────────────────
api.interceptors.request.use((config) => {
  // Relying entirely on HttpOnly cookie set by backend; no localStorage
  return config;
});

const PUBLIC_ROUTES = ['/', '/features', '/about', '/privacy', '/contact', '/ats-simulator', '/ats-lab', '/tools/ats-checker', '/method', '/resumelens', '/resume-builder', '/resume-optimizer', '/resume-templates', '/blog'];

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (typeof window !== 'undefined' && error.response?.status === 401 && !error.config?.skipAuthRedirect) {
      const pathname = window.location.pathname;
      const isPublic = PUBLIC_ROUTES.includes(pathname) || pathname.startsWith('/share/') || pathname.startsWith('/tools/');
      if (!isPublic && pathname !== '/auth') {
        localStorage.removeItem('resumeiq_user');
        window.location.pathname = '/auth';
      }
    }
    return Promise.reject(error);
  }
);

// ─── Auth ────────────────────────────────────
export const authAPI = {
  register: (email, password) =>
    api.post('/auth/register', { email, password }),
  login: (email, password, remember=true) =>
    api.post('/auth/login', { email, password, remember }, {skipAuthRedirect:true}),
  me: () => api.get('/auth/me', { skipAuthRedirect: true }),
  logout: () => api.post('/auth/logout'),
};

// ─── Resumes ─────────────────────────────────
export const resumeAPI = {
  list: () => api.get('/resumes'),
  get: (id) => api.get(`/resumes/${id}`),
  upload: (file, label, parentResumeId = null) => {
    const formData = new FormData();
    formData.append('file', file);
    if (label) formData.append('label', label);
    if (parentResumeId) formData.append('parentResumeId', parentResumeId);
    return api.post('/resumes', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  analyze: (id, jobDescriptionId = null) =>
    api.post(`/resumes/${id}/analyze`, { jobDescriptionId }),
  getVersions: (id) => api.get(`/resumes/${id}/versions`),
  getHeatmap: (id) => api.get(`/resumes/${id}/heatmap`),
  getATSSimulation: (id) => api.get(`/resumes/${id}/ats-simulation`),
  getInterviewQuestions: (id) => api.post(`/resumes/${id}/interview/questions`, {}),
  tailor: (id, jdId) => api.post(`/resumes/${id}/tailor/${jdId}`),
  delete: (id) => api.delete(`/resumes/${id}`),
};

// ─── Analysis ────────────────────────────────
export const analysisAPI = {
  get: (id) => api.get(`/analyses/${id}`),
  list: () => api.get('/analyses'),
  retry: (id) => api.post(`/analyses/${id}/retry`),
  poll: async (id, options = {}) => {
    const { maxAttempts = 40, interval = 1500, signal, onProgress } = options;
    for (let i = 0; i < maxAttempts; i++) {
      if (signal?.aborted) throw new Error('Polling cancelled');
      const { data } = await api.get(`/analyses/${id}`, { signal });
      if (onProgress && data.progress) onProgress(data.progress);
      if (data.status === 'completed' || data.status === 'failed' || data.status === 'cancelled') {
        return data;
      }
      if (data.status === 'stale') {
        throw new Error('Analysis job is stale');
      }
      await new Promise(resolve => setTimeout(resolve, interval));
    }
    throw new Error('Analysis timed out');
  },
};

// ─── Improve My Resume ───────────────────────
export const improveAPI = {
  suggestions: (id) => api.post(`/resumes/${id}/improve`),
  apply: (id, edits) => api.post(`/resumes/${id}/improve/apply`, { edits }),
};

// ─── Job Descriptions ────────────────────────
export const jobAPI = {
  list: () => api.get('/job-descriptions'),
  create: (title, company, rawText) =>
    api.post('/job-descriptions', { title, company, rawText }),
  delete: (id) => api.delete(`/job-descriptions/${id}`),
  match: (resumeId, jdId) =>
    api.post(`/resumes/${resumeId}/match/${jdId}`),
  coverLetter: (resumeId, jdId) =>
    api.post(`/resumes/${resumeId}/cover-letter/${jdId}`),
};

// ─── Contact ─────────────────────────────────
export const contactAPI = {
  submit: (name, email, subject, message) =>
    api.post('/contact', { name, email, subject, message }),
};

export const exportAPI = {
  pdf: (draftId) => api.post('/export/pdf', { draftId }, { responseType: 'blob' }),
  docx: (draftId) => api.post('/export/docx', { draftId }, { responseType: 'blob' }),
  resumeFile: (resumeId, format) =>
    api.get(`/resumes/${resumeId}/export/${format}`, { responseType: 'blob' }),
  data: () => api.get('/auth/export', { responseType: 'blob' }),
};

export default api;
