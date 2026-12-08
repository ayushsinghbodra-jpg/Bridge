import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import {
  saveTokens,
  getAccessToken,
  getRefreshToken,
  clearTokens,
} from './storage/authStorage';
import * as authService from './api/auth.service';
import { api, ApiError } from '@/lib/api';

describe('Frontend Services and Storage', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.restoreAllMocks();
  });

  describe('authStorage', () => {
    it('should save, retrieve and clear tokens in localStorage', () => {
      expect(getAccessToken()).toBeNull();
      expect(getRefreshToken()).toBeNull();

      saveTokens('access-token-123', 'refresh-token-456');

      expect(getAccessToken()).toBe('access-token-123');
      expect(getRefreshToken()).toBe('refresh-token-456');

      clearTokens();

      expect(getAccessToken()).toBeNull();
      expect(getRefreshToken()).toBeNull();
    });
  });

  describe('auth.service', () => {
    it('should register user and store tokens in localStorage', async () => {
      const mockAuthResponse = {
        user: {
          id: 'u-1',
          username: 'alice',
          email: 'alice@example.com',
          displayName: 'Alice',
          avatarUrl: null,
          createdAt: new Date().toISOString(),
        },
        tokens: {
          accessToken: 'new-access-token',
          refreshToken: 'new-refresh-token',
          expiresIn: 900,
        },
      };

      jest.spyOn(api, 'post').mockImplementation((() => Promise.resolve(mockAuthResponse)) as any);

      const res = await authService.register({
        username: 'alice',
        email: 'alice@example.com',
        password: 'Password123!',
      });

      expect(res.user.username).toBe('alice');
      expect(getAccessToken()).toBe('new-access-token');
      expect(getRefreshToken()).toBe('new-refresh-token');
    });

    it('should clear tokens on logout', async () => {
      saveTokens('existing-access', 'existing-refresh');
      jest.spyOn(api, 'post').mockImplementation((() => Promise.resolve({})) as any);

      await authService.logout();

      expect(getAccessToken()).toBeNull();
      expect(getRefreshToken()).toBeNull();
    });
  });

  describe('api client error handling', () => {
    it('reports an unreachable API as a connection error', async () => {
      global.fetch = jest.fn<(...args: any[]) => Promise<any>>().mockRejectedValue(new TypeError('Failed to fetch')) as any;
      await expect(api.post('/auth/login', { email: 'user@example.test', password: 'test-only' })).rejects.toMatchObject({
        name: 'ApiError', status: 0,
        message: 'Cannot connect to the Bridge server. Please make sure the backend is running.',
      });
    });

    it('reports HTML from another service instead of attempting to log in', async () => {
      const json = jest.fn<(...args: any[]) => Promise<any>>();
      global.fetch = jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({
        ok: true, status: 200, headers: { get: () => 'text/html; charset=utf-8' }, json,
      }) as any;
      await expect(api.post('/auth/login', {})).rejects.toMatchObject({
        name: 'ApiError',
        message: 'Unexpected server response. Check that the API address points to the Bridge backend.',
      });
      expect(json).not.toHaveBeenCalled();
    });

    it('reports invalid JSON as an API response error', async () => {
      global.fetch = jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({
        ok: true, status: 200, headers: { get: () => 'application/json' },
        json: () => Promise.reject(new SyntaxError('Invalid JSON')),
      }) as any;
      await expect(api.get('/auth/me')).rejects.toMatchObject({
        name: 'ApiError', message: 'The Bridge server returned an invalid response. Please try again.',
      });
    });

    it('preserves cancelled requests instead of displaying a connection error', async () => {
      const cancelled = new DOMException('Cancelled', 'AbortError');
      global.fetch = jest.fn<(...args: any[]) => Promise<any>>().mockRejectedValue(cancelled) as any;
      await expect(api.get('/auth/me')).rejects.toBe(cancelled);
    });

    it('accepts a successful response without a body', async () => {
      const json = jest.fn<(...args: any[]) => Promise<any>>();
      global.fetch = jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({ ok: true, status: 204, json }) as any;
      await expect(api.delete('/resource')).resolves.toBeUndefined();
      expect(json).not.toHaveBeenCalled();
    });

    it('preserves validation messages supplied as an array', async () => {
      global.fetch = jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({
        ok: false, status: 400, json: () => Promise.resolve({ message: ['Email is invalid', 'Password is required'] }),
      }) as any;
      await expect(api.post('/auth/login', {})).rejects.toMatchObject({
        status: 400, message: 'Email is invalid, Password is required',
      });
    });

    it('preserves a real invalid-credentials response', async () => {
      global.fetch = jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({
        ok: false, status: 401, headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ message: 'Invalid credentials' }),
      }) as any;
      await expect(api.post('/auth/login', {})).rejects.toMatchObject({
        name: 'ApiError', status: 401, message: 'Invalid credentials',
      });
    });

    it('should throw ApiError with status and message when fetch fails', async () => {
      const mockFetch = jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({
        ok: false,
        status: 400,
        json: () => Promise.resolve({ message: 'Validation error', errors: [{ field: 'name', message: 'Required' }] }),
      });
      global.fetch = mockFetch as any;

      await expect(api.get('/test-error')).rejects.toThrow(ApiError);
    });
  });
});
