import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

// The exposed components need the host's SDK context (module id, gateway, auth), so the
// standalone shell only explains where to look.
@Component({
  standalone: true,
  selector: 'hello-root',
  template: `<p class="note">hello-module remote. Open it through Ariseth at /m/hello.</p>`,
  styles: ['.note { color: var(--sub); font-family: var(--font-sans); padding: 24px; }'],
})
class HelloRootComponent {}

bootstrapApplication(HelloRootComponent).catch((err) => console.error(err));
