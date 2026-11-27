/**
 * Google Cloud & Modular AI Services Architecture Adapter
 * 
 * Ten moduł definiuje kontrakty integracyjne dla usług Google Cloud:
 * - Google Cloud Run (Backend API hosting & serverless scaling)
 * - Google Cloud Vertex AI / Gemini API (Generative text, live streaming & multimodal vision)
 * - Google Cloud Text-to-Speech (Natural Neural2 / Journey voice synthesis)
 * - Google Cloud Speech-to-Text (Chirp v2 streaming speech recognition)
 * - Google Cloud Firestore / Cloud Storage (Persystencja i historia użytkowników)
 * 
 * Bezpieczeństwo:
 * Zgodnie z wymogami bezpieczeństwa żaden klucz ani token GCP nie może znajdować się
 * na froncie. Frontend komunikuje się wyłącznie z bezpiecznym punktem końcowym
 * backendu (Backend API Gateway).
 */

export interface GoogleCloudConfig {
  backendEndpoint: string;
  projectId?: string;
  region?: string;
  isCloudRunConnected: boolean;
}

export interface StreamChunkPayload {
  token: string;
  isComplete: boolean;
  metadata?: {
    model?: string;
    finishReason?: string;
  };
}

export interface MultimodalVisionPayload {
  imageMimeType: string;
  base64Data: string;
  prompt: string;
}

export class GoogleCloudServiceAdapter {
  private config: GoogleCloudConfig = {
    backendEndpoint: '',
    isCloudRunConnected: false
  };

  constructor() {
    if (typeof window !== 'undefined') {
      const savedEndpoint = localStorage.getItem('kerykio_learn_backend_url') || '';
      this.config.backendEndpoint = savedEndpoint;
      this.config.isCloudRunConnected = savedEndpoint.includes('run.app') || savedEndpoint.length > 0;
    }
  }

  public setBackendEndpoint(url: string) {
    this.config.backendEndpoint = url.trim();
    this.config.isCloudRunConnected = this.config.backendEndpoint.includes('run.app') || this.config.backendEndpoint.length > 0;
  }

  public getBackendEndpoint(): string {
    return this.config.backendEndpoint;
  }

  public isConfigured(): boolean {
    return !!this.config.backendEndpoint && this.config.backendEndpoint.length > 0;
  }

  /**
   * Sprawdza stan gotowości backendu (Health Check)
   */
  public async checkHealth(): Promise<{ status: 'ok' | 'unreachable'; latencyMs: number }> {
    if (!this.isConfigured()) {
      return { status: 'unreachable', latencyMs: 0 };
    }

    const start = performance.now();
    try {
      const response = await fetch(`${this.config.backendEndpoint}/health`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });
      const end = performance.now();
      if (response.ok) {
        return { status: 'ok', latencyMs: Math.round(end - start) };
      }
      return { status: 'unreachable', latencyMs: Math.round(end - start) };
    } catch {
      return { status: 'unreachable', latencyMs: 0 };
    }
  }
}

export const googleCloudAdapter = new GoogleCloudServiceAdapter();
