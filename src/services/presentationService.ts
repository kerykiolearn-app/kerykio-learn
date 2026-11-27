export interface PresentationStatusResponse {
  success: boolean;
  enabled: boolean;
  authenticated: boolean;
  permitted: boolean;
  accountId: string | null;
}

export interface PresentationSessionAuthResult {
  success: boolean;
  permitted: boolean;
  code?: string;
  error?: string;
  accountId?: string;
  timestamp?: string;
}

export const presentationService = {
  async getStatus(): Promise<PresentationStatusResponse> {
    try {
      const res = await fetch('/api/presentation/status', {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json'
        }
      });
      if (!res.ok) {
        return {
          success: false,
          enabled: false,
          authenticated: false,
          permitted: false,
          accountId: null
        };
      }
      const data = await res.json();
      return {
        success: Boolean(data?.success),
        enabled: Boolean(data?.enabled),
        authenticated: Boolean(data?.authenticated),
        permitted: Boolean(data?.enabled && data?.authenticated && data?.permitted),
        accountId: typeof data?.accountId === 'string' ? data.accountId : null
      };
    } catch {
      return {
        success: false,
        enabled: false,
        authenticated: false,
        permitted: false,
        accountId: null
      };
    }
  },

  async authorizeExecution(action: 'playback' | 'recording'): Promise<PresentationSessionAuthResult> {
    try {
      const res = await fetch('/api/presentation/session', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ action })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.permitted) {
        return {
          success: false,
          permitted: false,
          code: data?.code || `HTTP_${res.status}`,
          error:
            data?.error ||
            'Tryb prezentacji nie jest dozwolony dla tej sesji lub został wyłączony w konfiguracji serwera.'
        };
      }
      return {
        success: true,
        permitted: true,
        accountId: data.accountId,
        timestamp: data.timestamp
      };
    } catch (err: any) {
      return {
        success: false,
        permitted: false,
        code: 'NETWORK_ERROR',
        error: err?.message || 'Nie udało się zweryfikować uprawnień trybu prezentacji na serwerze.'
      };
    }
  }
};
