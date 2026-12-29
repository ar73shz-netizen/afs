import axios from 'axios';
const serverUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3100').replace(/\\/$/, '');
const api = axios.create({ baseURL: `${serverUrl}/api` });
api.interceptors.request.use(config => {
  const token = localStorage.getItem('rasa_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
export default api;
