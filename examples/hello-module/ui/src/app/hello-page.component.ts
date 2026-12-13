import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  ArisethButtonComponent,
  ArisethCardComponent,
  ArisethContext,
  ArisethStatComponent,
  CreatedTask,
  HelloResponse,
  ModuleGateway,
  errorText,
  pick,
} from './ariseth';

/** The module page (slot `page`, route /m/hello). */
@Component({
  standalone: true,
  selector: 'hello-page',
  imports: [ArisethCardComponent, ArisethButtonComponent, ArisethStatComponent],
  templateUrl: './hello-page.component.html',
  styleUrl: './hello-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HelloPageComponent {
  private readonly gateway = inject(ModuleGateway);
  private readonly ctx = inject(ArisethContext, { optional: true });

  private readonly locale = computed(() => this.ctx?.locale?.() ?? 'pl');
  readonly t = computed(() => {
    const l = this.locale();
    return {
      title: pick(l, 'Cześć', 'Hello'),
      sub: pick(
        l,
        'Wywołania idą przez bramkę modułu. Token JWT zostaje w aplikacji; moduł widzi tylko odpowiedź.',
        'Calls go through the module gateway. The JWT stays in the host; the module only sees the response.',
      ),
      greet: pick(l, 'Przywitaj się', 'Say hello'),
      task: pick(l, 'Utwórz zadanie', 'Create task'),
      calls: pick(l, 'Udane wywołania', 'Successful calls'),
      hello: pick(l, 'Odpowiedź backendu', 'Backend response'),
      created: pick(l, 'Utworzone zadanie', 'Created task'),
    };
  });

  readonly helloText = signal('');
  readonly taskText = signal('');
  readonly busy = signal(false);
  readonly calls = signal(0);

  greet(): void {
    this.busy.set(true);
    this.gateway.get<HelloResponse>('/hello').subscribe({
      next: (res) => {
        this.helloText.set(`${res.message} · user ${res.userId} · ${res.locale} · ${res.timezone} · ${res.at}`);
        this.calls.update((n) => n + 1);
        this.busy.set(false);
      },
      error: (err: unknown) => {
        this.helloText.set(errorText(err));
        this.busy.set(false);
      },
    });
  }

  createTask(): void {
    this.busy.set(true);
    this.gateway.post<CreatedTask>('/tasks', {}).subscribe({
      next: (task) => {
        this.taskText.set(`#${task.id} ${task.title} (${task.status})`);
        this.calls.update((n) => n + 1);
        this.busy.set(false);
      },
      error: (err: unknown) => {
        this.taskText.set(errorText(err));
        this.busy.set(false);
      },
    });
  }
}
