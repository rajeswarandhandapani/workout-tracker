import {
  type ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withHashLocation, withInMemoryScrolling } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { ThemeService } from './kit/theme.service';
import { ReminderService } from './services/reminder.service';
import { SheetHistoryService } from './services/sheet-history.service';
import { WorkoutStateService } from './services/workout-state.service';
import { WorkoutSyncService } from './services/workout-sync.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withHashLocation(),
      withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
    ),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerImmediately',
    }),
    provideAppInitializer(async () => {
      inject(SheetHistoryService); // Before anything that creates the router.
      inject(ThemeService);
      const state = inject(WorkoutStateService);
      const reminder = inject(ReminderService);
      const sync = inject(WorkoutSyncService);
      await sync.start();
      await state.init();
      reminder.start();
    }),
  ],
};
