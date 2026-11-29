import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { LucideHourglass } from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';

/** Empty state for sections that are not built yet. Reads `data.titleKey` from the route. */
@Component({
  selector: 'app-coming-soon',
  standalone: true,
  imports: [PageHeaderComponent, RouterLink, LucideHourglass, TPipe],
  templateUrl: './coming-soon.component.html',
  styleUrl: './coming-soon.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ComingSoonComponent {
  private readonly i18n = inject(I18nService);
  private readonly titleKey: string = inject(ActivatedRoute).snapshot.data['titleKey'] ?? 'common.comingSoon';

  readonly title = computed(() => {
    this.i18n.lang();
    return this.i18n.t(this.titleKey);
  });

  readonly heading = computed(() => {
    this.i18n.lang();
    return this.i18n.t('common.comingSoonTitle', { name: this.title() });
  });
}
