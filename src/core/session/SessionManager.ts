/**
 * Generic session manager for agent SDK runtimes.
 *
 * Tracks session ID, model, interruption state, and history rebuild needs.
 * Used by both Claude and CodeBuddy runtimes.
 */
export class SessionManager {
  private sessionId: string | null = null;
  private sessionModel: string | null = null;
  private pendingSessionModel: string | null = null;
  private _wasInterrupted = false;
  private _needsHistoryRebuild = false;
  private sessionInvalidated = false;

  getSessionId(): string | null {
    return this.sessionId;
  }

  setSessionId(sessionId: string | null, model: string | null): boolean {
    const changed = this.sessionId !== sessionId;
    this.sessionId = sessionId;
    if (model) {
      this.sessionModel = model;
    }
    // Clear rebuild flag when switching sessions to prevent carrying over
    if (changed && sessionId !== null) {
      this._needsHistoryRebuild = false;
    }
    // Clear invalidation flag when explicitly setting session
    if (sessionId !== null) {
      this.sessionInvalidated = false;
    }
    return changed;
  }

  reset(): void {
    this.sessionId = null;
    this.sessionModel = null;
    this.pendingSessionModel = null;
    this._wasInterrupted = false;
    this._needsHistoryRebuild = false;
    this.sessionInvalidated = false;
  }

  consumeInvalidation(): boolean {
    const invalidated = this.sessionInvalidated;
    this.sessionInvalidated = false;
    return invalidated;
  }

  invalidateSession(): void {
    this.sessionId = null;
    this.sessionModel = null;
    this.sessionInvalidated = true;
  }

  markInterrupted(): void {
    this._wasInterrupted = true;
  }

  clearInterrupted(): void {
    this._wasInterrupted = false;
  }

  wasInterrupted(): boolean {
    return this._wasInterrupted;
  }

  needsHistoryRebuild(): boolean {
    return this._needsHistoryRebuild;
  }

  clearHistoryRebuild(): void {
    this._needsHistoryRebuild = false;
  }

  captureSession(newSessionId: string, model?: string | null): void {
    if (this.sessionId && this.sessionId !== newSessionId) {
      this._needsHistoryRebuild = true;
    }
    this.sessionId = newSessionId;
    if (model) {
      this.sessionModel = model;
    } else if (this.pendingSessionModel) {
      this.sessionModel = this.pendingSessionModel;
    }
    this.pendingSessionModel = null;
    this.sessionInvalidated = false;
  }

  setPendingModel(model: string | null): void {
    this.pendingSessionModel = model;
  }

  clearPendingModel(): void {
    this.pendingSessionModel = null;
  }

  getPendingModel(): string | null {
    return this.pendingSessionModel;
  }
}
