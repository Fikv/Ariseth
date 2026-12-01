import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-content-panel',
  standalone: true,
  imports: [],
  templateUrl: './content-panel.component.html',
  styleUrl: './content-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ContentPanelComponent {}
