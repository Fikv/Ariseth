import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Legacy wrapper kept for the planner (okabber). Inside the v2 AppShell the
 * shell already provides the main panel, so this is just a scroll container.
 */
@Component({
  selector: 'app-content-panel',
  standalone: true,
  imports: [],
  templateUrl: './content-panel.component.html',
  styleUrl: './content-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ContentPanelComponent {}
