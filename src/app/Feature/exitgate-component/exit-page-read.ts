import { Directive, Input, OnInit, signal, inject, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, catchError, of, switchMap, timer, takeUntil } from 'rxjs';
import { AuthService } from '../../Services/Auth/auth-service';

/** One cancellable read per panel, including the search debounce interval. */
@Directive()
export abstract class ExitPageRead<T> implements OnInit {
  @Input({ required: true }) refresh!: Observable<void>;
  private readonly destroy = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly requests = new Subject<number>();
  readonly result = signal<T | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);
  page = 1;
  private due = 0;
  protected abstract read(): Observable<T>;
  protected abstract empty(value: T): boolean;

  protected onReset(): void {}

  ngOnInit(): void {
    const token = this.auth.activeToken();
    if (!token) return;
    const stop = this.auth.sessionChanged$;
    stop.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      this.result.set(null);
      this.onReset();
    });
    this.requests
      .pipe(
        switchMap((delay) =>
          (delay ? timer(delay) : of(0)).pipe(
            switchMap(() => this.read()),
            catchError(() => of(null)),
          ),
        ),
        takeUntil(stop),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe((value) => {
        if (token !== this.auth.activeToken()) return;
        if (value && this.page > 1 && this.empty(value)) {
          this.go(1);
          return;
        }
        this.loading.set(false);
        this.failed.set(!value);
        if (value) this.result.set(value);
      });
    this.refresh
      .pipe(takeUntil(stop), takeUntilDestroyed(this.destroy))
      .subscribe(() => this.reload());
    this.reload();
  }

  reload(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.requests.next(Math.max(0, this.due - Date.now()));
  }

  go(page: number, debounce = 0): void {
    this.page = page;
    this.due = Date.now() + debounce;
    this.result.set(null);
    this.onReset();
    this.reload();
  }
}
