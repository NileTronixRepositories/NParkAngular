import { Injectable, NgZone, OnDestroy, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { APP_BUILD_VERSION } from '../Shared/build-version';

interface VersionManifest {
  version?: string;
  builtAt?: string;
}

const CHECK_INTERVAL_MS = 60_000;
const MIN_CHECK_GAP_MS = 10_000;
const RELOAD_COOLDOWN_MS = 30_000;
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

const RELOADED_VERSION_KEY = 'npark_reloaded_version';
const RELOADED_AT_KEY = 'npark_reloaded_at';
const CHUNK_RELOAD_AT_KEY = 'npark_chunk_reload_at';

const CHUNK_ERROR_PATTERN =
  /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed/i;

@Injectable({ providedIn: 'root' })
export class AppVersionCheckService implements OnDestroy {
  private readonly ngZone = inject(NgZone);
  private readonly router = inject(Router);

  private initialized = false;
  private isChecking = false;
  private isReloading = false;
  private lastCheckAt = 0;

  private intervalId: ReturnType<typeof setInterval> | null = null;
  private routerSub: Subscription | null = null;

  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      void this.checkVersion();
    }
  };

  private readonly onWindowFocus = (): void => {
    void this.checkVersion();
  };

  private readonly onWindowError = (event: ErrorEvent): void => {
    const message = event.message || String(event.error ?? '');
    if (CHUNK_ERROR_PATTERN.test(message)) {
      this.handleChunkLoadFailure();
    }
  };

  private readonly onUnhandledRejection = (event: PromiseRejectionEvent): void => {
    const reason = event.reason;
    const message =
      typeof reason === 'string'
        ? reason
        : reason instanceof Error
          ? reason.message
          : String(reason ?? '');

    if (CHUNK_ERROR_PATTERN.test(message)) {
      this.handleChunkLoadFailure();
    }
  };

  init(): void {
    if (this.initialized || typeof window === 'undefined') {
      return;
    }
    this.initialized = true;

    this.clearCompletedReloadGuard();

    this.ngZone.runOutsideAngular(() => {
      void this.checkVersion(true);

      this.intervalId = setInterval(() => {
        if (document.visibilityState === 'visible') {
          void this.checkVersion();
        }
      }, CHECK_INTERVAL_MS);

      document.addEventListener('visibilitychange', this.onVisibilityChange);
      window.addEventListener('focus', this.onWindowFocus);
      window.addEventListener('error', this.onWindowError);
      window.addEventListener('unhandledrejection', this.onUnhandledRejection);

      this.routerSub = this.router.events
        .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
        .subscribe(() => {
          void this.checkVersion();
        });
    });
  }

  ngOnDestroy(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.routerSub) {
      this.routerSub.unsubscribe();
      this.routerSub = null;
    }
    if (typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      window.removeEventListener('focus', this.onWindowFocus);
      window.removeEventListener('error', this.onWindowError);
      window.removeEventListener('unhandledrejection', this.onUnhandledRejection);
    }
    this.initialized = false;
  }

  private async checkVersion(force = false): Promise<void> {
    if (this.isChecking || this.isReloading) {
      return;
    }

    const now = Date.now();
    if (!force && now - this.lastCheckAt < MIN_CHECK_GAP_MS) {
      return;
    }

    this.isChecking = true;
    this.lastCheckAt = now;

    try {
      const response = await fetch(`./assets/version.json?t=${now}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });

      if (!response.ok) {
        return;
      }

      const manifest = (await response.json()) as VersionManifest | null;
      const latestVersion = manifest?.version?.trim();

      if (!latestVersion || latestVersion === APP_BUILD_VERSION) {
        return;
      }

      if (this.wasRecentlyReloadedForVersion(latestVersion)) {
        return;
      }

      this.markReloadedVersion(latestVersion);
      await this.clearCachesAndReload();
    } catch {
      // Ignore transient network/offline failures.
    } finally {
      this.isChecking = false;
    }
  }

  private handleChunkLoadFailure(): void {
    if (this.isReloading) {
      return;
    }

    const lastReloadAt = Number(this.safeGetSession(CHUNK_RELOAD_AT_KEY) ?? 0);
    if (lastReloadAt && Date.now() - lastReloadAt < CHUNK_RELOAD_COOLDOWN_MS) {
      return;
    }

    this.safeSetSession(CHUNK_RELOAD_AT_KEY, String(Date.now()));
    void this.clearCachesAndReload();
  }

  private async clearCachesAndReload(): Promise<void> {
    if (this.isReloading) {
      return;
    }
    this.isReloading = true;

    try {
      if ('caches' in window && window.caches) {
        const cacheNames = await window.caches.keys();
        await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
      }
    } catch {
      // Proceed with reload even if Cache Storage API is unavailable.
    }

    window.location.reload();
  }

  private wasRecentlyReloadedForVersion(version: string): boolean {
    const lastVersion = this.safeGetSession(RELOADED_VERSION_KEY);
    const lastAt = Number(this.safeGetSession(RELOADED_AT_KEY) ?? 0);
    return lastVersion === version && Date.now() - lastAt < RELOAD_COOLDOWN_MS;
  }

  private markReloadedVersion(version: string): void {
    this.safeSetSession(RELOADED_VERSION_KEY, version);
    this.safeSetSession(RELOADED_AT_KEY, String(Date.now()));
  }

  private clearCompletedReloadGuard(): void {
    const lastVersion = this.safeGetSession(RELOADED_VERSION_KEY);
    if (lastVersion && lastVersion === APP_BUILD_VERSION) {
      this.safeRemoveSession(RELOADED_VERSION_KEY);
      this.safeRemoveSession(RELOADED_AT_KEY);
    }
  }

  private safeGetSession(key: string): string | null {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private safeSetSession(key: string, value: string): void {
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      // Ignore storage access restrictions.
    }
  }

  private safeRemoveSession(key: string): void {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore storage access restrictions.
    }
  }
}
