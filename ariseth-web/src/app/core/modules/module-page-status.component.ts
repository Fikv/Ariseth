import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs/operators';
import { LucidePuzzle } from '@lucide/angular';
import { TPipe } from '../i18n/t.pipe';
import { ModuleErrorPanelComponent } from './module-error-panel.component';
import { ModuleRegistryService } from './module-registry.service';

export const MODULE_PAGE_STATUS = 'arisethModulePageStatus';

export interface ModulePageStatusData {
  moduleId: string;
  detail: string;
  retry: () => void;
}

/**
 * `/m/:id/**` states that are not the module's own page:
 * - route data `arisethModulePageStatus` set: the remote failed to load → error panel with retry
 * - registry not loaded yet → loading
 * - otherwise → "module not available" (unknown, inactive or unlicensed id)
 */
@Component({
  selector: 'app-module-page-status',
  standalone: true,
  imports: [TPipe, RouterLink, ModuleErrorPanelComponent, LucidePuzzle],
  template: `
    <section class="mod-page">
      @if (failure(); as f) {
        <app-module-error-panel [moduleName]="moduleName()" [detail]="f.detail" (retry)="f.retry()"></app-module-error-panel>
      } @else if (!registry.loaded()) {
        <p class="mod-page__loading mono-label">{{ 'modules.loading' | t }}</p>
      } @else {
        <div class="mod-page__na">
          <svg lucidePuzzle size="22" strokeWidth="1.7" aria-hidden="true"></svg>
          <h1 class="title-md">{{ 'modules.unavailable.title' | t }}</h1>
          <p class="text-sub">{{ 'modules.unavailable.body' | t: { id: moduleId() } }}</p>
          <a class="btn btn--secondary btn--sm" routerLink="/home">{{ 'modules.unavailable.home' | t }}</a>
        </div>
      }
    </section>
  `,
  styles: [
    `
      .mod-page { padding: var(--app-panel-vertical-gutter, 24px) var(--app-page-gutter, 24px); }
      .mod-page__loading { padding: 8px 0; }
      .mod-page__na {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 10px;
        max-width: 520px;
        padding: 20px;
        background: var(--card);
        border: 1px solid var(--line-2);
        border-radius: var(--radius-md);
        color: var(--text);
      }
      .mod-page__na svg { color: var(--sub); }
    `
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ModulePageStatusComponent {
  private readonly route = inject(ActivatedRoute);
  readonly registry = inject(ModuleRegistryService);

  readonly failure = computed(() => (this.route.snapshot.data[MODULE_PAGE_STATUS] as ModulePageStatusData | undefined) ?? null);

  private readonly paramId = toSignal(this.route.paramMap.pipe(map(p => p.get('id') ?? '')), { initialValue: '' });

  readonly moduleId = computed(() => this.failure()?.moduleId ?? this.paramId());

  readonly moduleName = computed(() => {
    const m = this.registry.get(this.moduleId());
    return m ? this.registry.label(m.name) || m.id : this.moduleId();
  });
}
