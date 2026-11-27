import type { StoredLearningPlan, LearningPlanResult } from '../types/index.ts';
export type { StoredLearningPlan, LearningPlanMilestone, LearningPlanResult } from '../types/index.ts';
import { authService } from './authService.ts';
import { soundEffects } from '../utils/soundEffects.ts';
import { mergeLearningPlans } from '../utils/statisticsRange.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { safeSetLocalStorageItem } from '../utils/storageQuota.ts';

type Listener = () => void;

export function calculateDeadlineDate(timelineStr: string): string {
  const now = new Date();
  const lower = (timelineStr || '').toLowerCase().trim();
  let daysToAdd = 7; // domyślnie 1 tydzień

  if (lower.includes('dziś') || lower.includes('1 dzień') || lower.includes('dzisiaj') || lower.includes('doraźnie') || lower.includes('jutro')) {
    daysToAdd = 1;
  } else if (lower.includes('2-3 dni') || lower.includes('3 dni')) {
    daysToAdd = 3;
  } else if (lower.includes('1 tydzień') || lower.includes('tydzień')) {
    daysToAdd = 7;
  } else if (lower.includes('2 tygodnie')) {
    daysToAdd = 14;
  } else if (lower.includes('1 miesiąc') || lower.includes('miesiąc')) {
    daysToAdd = 30;
  } else if (lower.includes('matur') || lower.includes('sesj') || lower.includes('2-3 miesiące') || lower.includes('egzamin')) {
    daysToAdd = 60;
  }

  const target = new Date(now.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
  return target.toISOString().split('T')[0];
}

export function isPlanCompleted(plan: StoredLearningPlan): boolean {
  if (plan.status === 'completed') return true;
  if (plan.milestones.length > 0 && plan.completedSteps.length >= plan.milestones.length) return true;
  if (plan.deadlineDate) {
    const deadlineTime = new Date(`${plan.deadlineDate}T23:59:59`).getTime();
    if (deadlineTime < Date.now()) {
      return true;
    }
  }
  return false;
}

export function calculateTotalDurationMinutes(plan: LearningPlanResult | StoredLearningPlan): number {
  return learningPlanService.calculateTotalDurationMinutes(plan);
}

class LearningPlanService {
  private plans: StoredLearningPlan[] = [];
  private listeners: Set<Listener> = new Set();

  constructor() {
    this.reloadForUser();
    registerNonPersonalizedResetHandler(() => {
      this.reset();
    });
    authService.registerResetHandler(() => {
      this.reset();
    });
    authService.subscribe((account) => {
      this.reloadForUser(account && !account.isGuest ? account.id : undefined);
    });
  }

  public getStorageKey(): string {
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_learning_plans_v1`;
      }
    } catch {}
    return 'kerykio_guest_learning_plans_v1';
  }

  public reloadForUser(userId?: string) {
    if (typeof window === 'undefined') return;
    if (isNonPersonalizedMode()) {
      this.plans = [];
      this.notify();
      return;
    }
    try {
      const key = userId ? `kerykio_user_${userId}_learning_plans_v1` : this.getStorageKey();
      const raw = localStorage.getItem(key);
      if (raw) {
        this.plans = JSON.parse(raw);
      } else {
        this.plans = [];
      }
    } catch {
      this.plans = [];
    }
    this.notify();
  }

  private saveToStorage() {
    if (typeof window === 'undefined' || !canPersistUserData()) return;
    try {
      const key = this.getStorageKey();
      safeSetLocalStorageItem(key, JSON.stringify(this.plans));
    } catch (err) {
      console.warn('Nie udało się zapisać planów do pamięci:', err);
    }
    this.notify();
  }

  public reset() {
    this.plans = [];
    this.notify();
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((l) => {
      try {
        l();
      } catch (err) {
        console.error('LearningPlanService listener error:', err);
      }
    });
  }

  public getPlans(): StoredLearningPlan[] {
    return [...this.plans];
  }

  public mergeRemotePlans(
    remotePlans: StoredLearningPlan[],
    options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean }
  ): StoredLearningPlan[] {
    if (isNonPersonalizedMode()) return [];
    const merged = mergeLearningPlans(this.plans, remotePlans || [], options);
    const changed =
      merged.length !== this.plans.length ||
      merged.some(
        (p, i) =>
          p.id !== this.plans[i]?.id ||
          (p.completedSteps?.length || 0) !== (this.plans[i]?.completedSteps?.length || 0) ||
          p.status !== this.plans[i]?.status ||
          p.title !== this.plans[i]?.title
      );
    if (changed) {
      this.plans = merged;
      this.saveToStorage();
    }
    return [...this.plans];
  }

  public getActivePlans(): StoredLearningPlan[] {
    return this.plans.filter((p) => !isPlanCompleted(p));
  }

  public getCompletedPlans(): StoredLearningPlan[] {
    return this.plans.filter((p) => isPlanCompleted(p));
  }

  public getPlanById(id: string): StoredLearningPlan | undefined {
    return this.plans.find((p) => p.id === id);
  }

  public calculateTotalDurationMinutes(plan: LearningPlanResult | StoredLearningPlan): number {
    if (!plan || !Array.isArray(plan.milestones)) return 0;
    return plan.milestones.reduce((acc, m) => acc + (Number(m.estimatedMinutes) || 0), 0);
  }

  public savePlan(planData: Omit<StoredLearningPlan, 'id' | 'createdAt' | 'status' | 'completedSteps' | 'progressPercent'> & Partial<StoredLearningPlan>): StoredLearningPlan {
    const id = planData.id || `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const deadline = planData.deadlineDate || calculateDeadlineDate(planData.targetTimeline);
    const completedSteps = planData.completedSteps || [];
    const totalSteps = planData.milestones?.length || 0;
    const progressPercent = totalSteps > 0 ? Math.min(100, Math.round((completedSteps.length / totalSteps) * 100)) : 0;
    const totalMinutes = this.calculateTotalDurationMinutes(planData as any);

    const existingIndex = this.plans.findIndex((p) => p.id === id);
    const newPlan: StoredLearningPlan = {
      ...planData,
      id,
      title: planData.title || planData.topic,
      deadlineDate: deadline,
      level: planData.level || 'Średniozaawansowany',
      totalEstimatedMinutes: totalMinutes,
      completedSteps,
      progressPercent,
      status: planData.status || (totalSteps > 0 && completedSteps.length >= totalSteps ? 'completed' : 'active'),
      createdAt: planData.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      completedQuizzesCount: planData.completedQuizzesCount || 0,
      chatInteractionsCount: planData.chatInteractionsCount || 0
    };

    if (isNonPersonalizedMode()) {
      return newPlan;
    }

    if (existingIndex >= 0) {
      this.plans[existingIndex] = newPlan;
    } else {
      this.plans.unshift(newPlan);
    }

    this.saveToStorage();
    return newPlan;
  }

  public updatePlan(id: string, updates: Partial<StoredLearningPlan>): StoredLearningPlan | undefined {
    if (isNonPersonalizedMode()) return undefined;
    const plan = this.plans.find((p) => p.id === id);
    if (!plan) return undefined;

    Object.assign(plan, updates);
    plan.updatedAt = new Date().toISOString();

    if (plan.milestones?.length) {
      const totalSteps = plan.milestones.length;
      plan.progressPercent = totalSteps > 0 ? Math.min(100, Math.round(((plan.completedSteps?.length || 0) / totalSteps) * 100)) : 0;
      plan.totalEstimatedMinutes = this.calculateTotalDurationMinutes(plan);
      if (plan.completedSteps.length >= totalSteps) {
        plan.status = 'completed';
      }
    }

    this.saveToStorage();
    return plan;
  }

  public toggleStep(planId: string, stepNumber: number): StoredLearningPlan | undefined {
    if (isNonPersonalizedMode()) return undefined;
    const plan = this.plans.find((p) => p.id === planId);
    if (!plan) return undefined;

    const exists = plan.completedSteps.includes(stepNumber);
    if (exists) {
      plan.completedSteps = plan.completedSteps.filter((s) => s !== stepNumber);
    } else {
      plan.completedSteps = [...plan.completedSteps, stepNumber];
      soundEffects.play('stageComplete');
    }

    const total = plan.milestones?.length || 0;
    plan.progressPercent = total > 0 ? Math.min(100, Math.round((plan.completedSteps.length / total) * 100)) : 0;
    plan.status = total > 0 && plan.completedSteps.length >= total ? 'completed' : 'active';
    plan.lastStudiedAt = new Date().toISOString();
    plan.updatedAt = new Date().toISOString();

    if (plan.status === 'completed' && !exists) {
      soundEffects.play('generationComplete');
    }

    this.saveToStorage();
    return plan;
  }

  /**
   * Zarejestruj automatyczny postęp ze szczegółowej rozmowy w czacie
   * z niewidzialnym tagiem PLAN_TAG:planId=...&stepNumber=...
   */
  public recordChatActivity(planId: string, stepNumber: number): boolean {
    if (isNonPersonalizedMode()) return false;
    const plan = this.plans.find((p) => p.id === planId);
    if (!plan) return false;

    plan.chatInteractionsCount = (plan.chatInteractionsCount || 0) + 1;
    plan.lastStudiedAt = new Date().toISOString();
    plan.updatedAt = new Date().toISOString();

    if (!plan.completedSteps.includes(stepNumber)) {
      plan.completedSteps.push(stepNumber);
      const total = plan.milestones?.length || 1;
      plan.progressPercent = Math.round((plan.completedSteps.length / total) * 100);
      if (plan.completedSteps.length >= total) {
        plan.status = 'completed';
      }
      soundEffects.play('stageComplete');
    }

    this.saveToStorage();
    return true;
  }

  /**
   * Zarejestruj automatyczny postęp po rozwiązaniu quizu dla danego etapu
   */
  public recordQuizCompletion(planId: string, stepNumber: number, score: number): boolean {
    if (isNonPersonalizedMode()) return false;
    const plan = this.plans.find((p) => p.id === planId);
    if (!plan) return false;

    plan.completedQuizzesCount = (plan.completedQuizzesCount || 0) + 1;
    plan.lastStudiedAt = new Date().toISOString();
    plan.updatedAt = new Date().toISOString();

    // Jeśli uczeń uzyskał co najmniej 50%, etap zostaje automatycznie zaliczony
    if (score >= 50 && !plan.completedSteps.includes(stepNumber)) {
      plan.completedSteps.push(stepNumber);
      const total = plan.milestones?.length || 1;
      plan.progressPercent = Math.round((plan.completedSteps.length / total) * 100);
      if (plan.completedSteps.length >= total) {
        plan.status = 'completed';
      }
      soundEffects.play('stageComplete');
    }

    this.saveToStorage();
    return true;
  }

  public deletePlan(id: string): boolean {
    if (isNonPersonalizedMode()) return false;
    const initialLen = this.plans.length;
    this.plans = this.plans.filter((p) => p.id !== id);
    if (this.plans.length !== initialLen) {
      this.saveToStorage();
      return true;
    }
    return false;
  }
}

export const learningPlanService = new LearningPlanService();
