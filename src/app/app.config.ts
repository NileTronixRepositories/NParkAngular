import {
  ApplicationConfig,
  importProvidersFrom,
  inject,
  provideAppInitializer,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';

import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { tokenInterceptor } from './interceptors/Auth/token.interceptor';
import { errorInterceptor } from './interceptors/Auth/error.interceptor';
import { languageHeaderInterceptor } from './interceptors/Lang/language-header.interceptor';
import { GateSessionLifecycleService } from './Services/Auth/gate-session-lifecycle.service';
import { AppVersionCheckService } from './Services/app-version-check.service';

import { provideZoneChangeDetection } from '@angular/core';
import { provideAnimations } from '@angular/platform-browser/animations';

import { ToastrModule } from 'ngx-toastr';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),

    provideAppInitializer(() => inject(GateSessionLifecycleService).init()),
    provideAppInitializer(() => inject(AppVersionCheckService).init()),

    provideHttpClient(
      withFetch(),
      withInterceptors([tokenInterceptor, errorInterceptor, languageHeaderInterceptor]),
    ),

    provideRouter(routes),

    provideAnimations(),

    importProvidersFrom(
      ToastrModule.forRoot({
        positionClass: 'toast-top-center',
        timeOut: 4000,
        progressBar: true,
        preventDuplicates: true,
        closeButton: true,
      }),
    ),
  ],
};
