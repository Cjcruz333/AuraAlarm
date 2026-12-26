// Centralized API Client
import { getOrCreateDeviceId } from '../utils/deviceId.js';

const resolveBaseUrl = () => {
  const envUrl = import.meta.env.VITE_API_BASE_URL;
  if (typeof envUrl === 'string' && envUrl.trim().startsWith('http')) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  // Hardcoded absolute production Worker proxy URL as guaranteed fallback
  return 'https://auraalarm-health-proxy-test.okeke12347.workers.dev/api';
};

const BASE_URL = resolveBaseUrl();
const API_ORIGIN = /^https?:\/\//i.test(BASE_URL)
  ? new URL(BASE_URL).origin
  : 'https://auraalarm-health-proxy-test.okeke12347.workers.dev';

class ApiService {
  constructor() {
    this.token = localStorage.getItem('aura_token') || null;
  }

  setToken(token) {
    this.token = token;
    if (token) {
      localStorage.setItem('aura_token', token);
    } else {
      localStorage.removeItem('aura_token');
    }
  }

  getHeaders(isFormData = false) {
    const headers = {};
    if (!isFormData) {
      headers['Content-Type'] = 'application/json';
    }
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    return headers;
  }

  async request(endpoint, options = {}) {
    const isFormData = options.body instanceof FormData;
    const headers = { ...this.getHeaders(isFormData), ...(options.headers || {}) };

    const config = {
      ...options,
      headers
    };

    const targetUrl = `${BASE_URL}${endpoint}`;

    let response;
    try {
      response = await fetch(targetUrl, config);
    } catch (networkErr) {
      console.error(`[API Network Failed] URL: ${targetUrl}`, networkErr);
      throw new Error('Cannot reach the server. Please check your connection.');
    }

    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');

    if (!response.ok) {
      let errorMessage = `HTTP error ${response.status}`;
      let errorCode = null;
      if (isJson) {
        try {
          const errorData = await response.json();
          if (errorData?.error) errorMessage = errorData.error;
          if (errorData?.code) errorCode = errorData.code;
        } catch {
          errorMessage = 'Cannot reach the server. Please check your connection.';
        }
      } else {
        const text = await response.text().catch(() => '');
        console.warn(`[API Non-JSON Response] URL: ${targetUrl}, Status: ${response.status}, Body preview:`, text.slice(0, 150));
        errorMessage = 'Cannot reach the server. Please check your connection.';
      }
      const err = new Error(errorMessage);
      if (errorCode) err.code = errorCode;
      err.status = response.status;
      throw err;
    }

    if (!isJson) {
      const text = await response.text().catch(() => '');
      console.warn(`[API Unexpected Content-Type] URL: ${targetUrl}, Status: ${response.status}, Content-Type: ${contentType}, Body preview:`, text.slice(0, 150));
      throw new Error('Cannot reach the server. Please check your connection.');
    }

    try {
      return await response.json();
    } catch (parseErr) {
      console.error(`[API JSON Parse Failed] URL: ${targetUrl}, Status: ${response.status}`, parseErr);
      throw new Error('Cannot reach the server. Please check your connection.');
    }
  }

  resolveAssetUrl(url) {
    if (typeof url !== 'string') return url;
    if (url.startsWith('/uploads/')) {
      return API_ORIGIN ? `${API_ORIGIN}${url}` : url;
    }
    const renderUploadPrefix = 'https://auraalarm.onrender.com/uploads/';
    if (url.startsWith(renderUploadPrefix) && API_ORIGIN) {
      return `${API_ORIGIN}/uploads/${url.slice(renderUploadPrefix.length)}`;
    }
    return url;
  }

  // --- Auth & Profile ---
  async login(login, password) {
    const data = await this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ login, password })
    });
    this.setToken(data.token);
    return data;
  }

  async requestPasswordReset(email) {
    return await this.request('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email })
    });
  }

  async resetPassword(token, password) {
    return await this.request('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password })
    });
  }

  async register(payload) {
    const deviceId = getOrCreateDeviceId();
    const data = await this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ ...payload, deviceId })
    });
    this.setToken(data.token);
    return data;
  }

  async verifyEmail(payload) {
    const deviceId = getOrCreateDeviceId();
    return await this.request('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ ...payload, deviceId })
    });
  }

  async resendVerification() {
    return await this.request('/auth/resend-verification', {
      method: 'POST'
    });
  }

  async deleteAccount() {
    const data = await this.request('/auth/me', {
      method: 'DELETE'
    });
    this.setToken(null);
    return data;
  }

  async biometricLogin(credentialId) {
    const data = await this.request('/auth/biometric/login', {
      method: 'POST',
      body: JSON.stringify({ credentialId })
    });
    this.setToken(data.token);
    return data;
  }

  async enrollBiometric(credentialId, authenticatorName) {
    return await this.request('/auth/biometric/register', {
      method: 'POST',
      body: JSON.stringify({ credentialId, authenticatorName })
    });
  }

  async getMe() {
    return await this.request('/auth/me');
  }

  async updateLovedOne(lovedOneData) {
    return await this.request('/auth/loved-one', {
      method: 'PUT',
      body: JSON.stringify(lovedOneData)
    });
  }

  async uploadPhoto(file) {
    const formData = new FormData();
    formData.append('photo', file);
    return await this.request('/auth/upload-photo', {
      method: 'POST',
      body: formData
    });
  }

  // --- Alarms ---
  async getAlarms() {
    return await this.request('/alarms');
  }

  async createAlarm(alarmData) {
    return await this.request('/alarms', {
      method: 'POST',
      body: JSON.stringify(alarmData)
    });
  }

  async updateAlarm(id, alarmData) {
    return await this.request(`/alarms/${id}`, {
      method: 'PUT',
      body: JSON.stringify(alarmData)
    });
  }

  async toggleAlarm(id) {
    return await this.request(`/alarms/${id}/toggle`, {
      method: 'PATCH'
    });
  }

  async deleteAlarm(id) {
    return await this.request(`/alarms/${id}`, {
      method: 'DELETE'
    });
  }

  async dismissAlarm(id, locationInfo = {}) {
    return await this.request(`/alarms/${id}/dismiss`, {
      method: 'POST',
      body: JSON.stringify(locationInfo)
    });
  }

  async uploadAlarmSound(file) {
    const formData = new FormData();
    formData.append('sound', file);
    return await this.request('/alarms/upload-sound', {
      method: 'POST',
      body: formData
    });
  }

  // --- Sleep Aid ---
  async getSleepSounds() {
    return await this.request('/sleep/sounds');
  }

  async getSleepHistory() {
    return await this.request('/sleep/history');
  }

  async logSleepSession(sessionData) {
    return await this.request('/sleep/session', {
      method: 'POST',
      body: JSON.stringify(sessionData)
    });
  }

  // --- Location Reminders ---
  async getLocationReminders() {
    return await this.request('/location');
  }

  async createLocationReminder(data) {
    return await this.request('/location', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async deleteLocationReminder(id) {
    return await this.request(`/location/${id}`, {
      method: 'DELETE'
    });
  }

  async checkProximity(latitude, longitude) {
    return await this.request('/location/check', {
      method: 'POST',
      body: JSON.stringify({ latitude, longitude })
    });
  }

  // --- Loved Ones & Peace of Mind ---
  async getLovedOnePings() {
    return await this.request('/loved-ones/pings');
  }

  async sendLovedOnePing(pingData) {
    return await this.request('/loved-ones/ping', {
      method: 'POST',
      body: JSON.stringify(pingData)
    });
  }

  // --- Aura Duo Stage 1 (in-app invite/accept/unlink/sharing/feed) ---
  async getDuoStatus() {
    return await this.request('/duo/status');
  }

  async createDuoInvite() {
    return await this.request('/duo/invite', { method: 'POST' });
  }

  async acceptDuoInvite(code) {
    return await this.request('/duo/accept', {
      method: 'POST',
      body: JSON.stringify({ code })
    });
  }

  async unlinkDuo() {
    return await this.request('/duo/unlink', { method: 'POST' });
  }

  async setDuoSharing(enabled) {
    return await this.request('/duo/sharing', {
      method: 'PATCH',
      body: JSON.stringify({ enabled: Boolean(enabled) })
    });
  }

  async getDuoFeed() {
    return await this.request('/duo/feed');
  }

  // --- Fitness & Nutrition ---
  async getFitnessPlans() {
    return await this.request('/fitness/plans');
  }

  async completeWorkout(data) {
    return await this.request('/fitness/complete', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async getNutrition() {
    return await this.request('/fitness/nutrition');
  }

  async updateWater(change, target) {
    return await this.request('/fitness/nutrition/water', {
      method: 'POST',
      body: JSON.stringify({ change, target })
    });
  }

  async addMeal(mealData) {
    return await this.request('/fitness/nutrition/meal', {
      method: 'POST',
      body: JSON.stringify(mealData)
    });
  }

  // --- Stats & Badges ---
  async getDashboardStats() {
    return await this.request('/stats/dashboard');
  }

  // --- Support & Feedback ---
  async sendFeedback(feedbackData) {
    return await this.request('/feedback', {
      method: 'POST',
      body: JSON.stringify(feedbackData)
    });
  }

  // --- Monetization & Subscriptions ---
  async getSubscriptionPlans() {
    return await this.request('/subscriptions/plans');
  }

  async getSubscriptionStatus() {
    return await this.request('/subscriptions/my-status');
  }

  async initializeSubscription(payload) {
    return await this.request('/subscriptions/initialize', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  async processCardSubscription(payload) {
    return await this.request('/subscriptions/process-card', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  async verifySubscription(payload) {
    return await this.request('/subscriptions/verify', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  async initializePaystackCheckout(planId, expectedAmountNGN) {
    return await this.request('/subscriptions/paystack/initialize', {
      method: 'POST',
      body: JSON.stringify({ planId, expectedAmountNGN })
    });
  }

  async verifyPaystackPayment(reference) {
    return await this.request('/subscriptions/paystack/verify', {
      method: 'POST',
      body: JSON.stringify({ reference })
    });
  }

  async uploadReceipt(file) {
    const formData = new FormData();
    formData.append('receipt', file);
    return await this.request('/subscriptions/upload-receipt', {
      method: 'POST',
      body: formData
    });
  }

  async submitBankProof(payload) {
    return await this.request('/subscriptions/submit-proof', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  async getAdminProofs() {
    return await this.request('/subscriptions/admin/proofs');
  }

  async getAdminPayments(params = {}) {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.search) query.set('search', params.search);
    const qs = query.toString();
    return await this.request(`/subscriptions/admin/payments${qs ? `?${qs}` : ''}`);
  }

  async downloadAdminPaymentsCsv() {
    const response = await fetch(`${BASE_URL}/subscriptions/admin/payments/csv`, {
      method: 'GET',
      headers: this.getHeaders()
    });
    if (!response.ok) {
      throw new Error('Failed to download CSV');
    }
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `AuraAlarm-Payment-Records-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  }

  async adminApproveProof(proofId) {
    return await this.request('/subscriptions/admin/approve', {
      method: 'POST',
      body: JSON.stringify({ proofId })
    });
  }

  async adminRejectProof(proofId, reason) {
    return await this.request('/subscriptions/admin/reject', {
      method: 'POST',
      body: JSON.stringify({ proofId, reason })
    });
  }

  async cancelSubscription() {
    return await this.request('/subscriptions/cancel', {
      method: 'POST'
    });
  }

  // --- Referrals & Rewards ---
  async getMyReferrals() {
    return await this.request('/referrals/me');
  }

  async getPaidReferralRewards() {
    return await this.request('/referrals/paid');
  }

  async claimReferralReward(rewardId) {
    return await this.request('/referrals/claim', {
      method: 'POST',
      body: JSON.stringify({ rewardId })
    });
  }

  async getAdminReferralRequests() {
    return await this.request('/referrals/admin/requests');
  }

  async adminMarkReferralRewardPaid(rewardId) {
    return await this.request('/referrals/admin/mark-paid', {
      method: 'POST',
      body: JSON.stringify({ rewardId })
    });
  }
}

export const api = new ApiService();
