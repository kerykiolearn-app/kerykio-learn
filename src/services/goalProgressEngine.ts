/**
 * KERYKIO LEARN — GOAL PROGRESS ENGINE WITH AUDIT RECORDS
 * 
 * Silnik stopniowego, dowodowego naliczania postępów celów edukacyjnych
 * z pełną historią audytu (audit log: userId, goalId, source, evidence, delta, newProgress).
 */

import type { LearningGoal } from '../types/index.ts';
import { goalService } from './goalService.ts';
import { authService } from './authService.ts';

export interface GoalAuditRecord {
  id: string;
  userId: string;
  goalId: string;
  source: 'chat' | 'tutor' | 'quiz' | 'flashcards' | 'plan' | 'manual';
  evidence: string;
  delta: number;
  previousProgress: number;
  newProgress: number;
  timestamp: string;
}

class GoalProgressEngine {
  private auditRecords: GoalAuditRecord[] = [];
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.loadRecords();
    authService.subscribe(() => {
      this.loadRecords();
    });
  }

  private getStorageKey(): string {
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_goal_audit_v1`;
      }
    } catch {}
    return 'kerykio_guest_goal_audit_v1';
  }

  private loadRecords() {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) return;
    try {
      const saved = (globalThis as any).localStorage.getItem(this.getStorageKey());
      if (saved) {
        this.auditRecords = JSON.parse(saved);
      } else {
        this.auditRecords = [];
      }
    } catch {
      this.auditRecords = [];
    }
    this.notify();
  }

  private saveRecords() {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) return;
    try {
      (globalThis as any).localStorage.setItem(this.getStorageKey(), JSON.stringify(this.auditRecords));
    } catch (e) {
      console.warn('Błąd zapisu audytu celów:', e);
    }
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  }

  /**
   * Zwraca wpisy audytowe (opcjonalnie przefiltrowane po goalId)
   */
  public getAuditRecords(goalId?: string): GoalAuditRecord[] {
    if (goalId) {
      return this.auditRecords.filter((r) => r.goalId === goalId);
    }
    return [...this.auditRecords];
  }

  public getGoalAuditLog(goalId: string): GoalAuditRecord[] {
    return this.getAuditRecords(goalId);
  }

  public getGoalProgress(goalId: string): number {
    const goal = goalService.getGoal(goalId);
    return goal ? (goal.progressPercent || 0) : 0;
  }

  /**
   * Rejestruje aktywność związaną z celem i nalicza kontrolowany postęp z audytem
   */
  public recordGoalActivity(
    goalId: string,
    source: 'chat' | 'tutor' | 'quiz' | 'flashcards' | 'plan' | 'manual',
    evidence: string,
    customDelta?: number
  ): GoalAuditRecord | null {
    const goal = goalService.getGoal(goalId);
    if (!goal) return null;

    let delta = customDelta;
    if (delta === undefined) {
      switch (source) {
        case 'chat':
          // Wyjaśnienie tematu lub rozwiązanie zadania w czacie
          delta = 3;
          break;
        case 'tutor':
          // Minuta dialogu głosowego / omówienie problemu z Mayą
          delta = 5;
          break;
        case 'quiz':
          // Poprawne ukończenie quizu powiązanego z celem
          delta = 10;
          break;
        case 'flashcards':
          // Opanowanie serii fiszek
          delta = 8;
          break;
        case 'plan':
          // Zaliczenie kroku w planie nauki
          delta = 12;
          break;
        default:
          delta = 2;
      }
    }

    const previousProgress = goal.progressPercent || 0;
    const newProgress = Math.min(100, Math.max(0, Math.round(previousProgress + delta)));
    const actualDelta = newProgress - previousProgress;

    const currentAcc = authService.getCurrentAccount();
    const userId = currentAcc?.id || 'guest';

    const record: GoalAuditRecord = {
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId,
      goalId,
      source,
      evidence: evidence.trim(),
      delta: actualDelta,
      previousProgress,
      newProgress,
      timestamp: new Date().toISOString()
    };

    this.auditRecords.unshift(record);
    if (this.auditRecords.length > 500) {
      this.auditRecords = this.auditRecords.slice(0, 500);
    }
    this.saveRecords();

    // Aktualizujemy cel w goalService
    goalService.updateGoal(goalId, {
      progressPercent: newProgress,
      completed: newProgress >= 100
    });

    this.notify();
    return record;
  }
}

export const goalProgressEngine = new GoalProgressEngine();
