# Frontend module host

How `ariseth-web` shows a module's UI: sidebar entries, the `/m/{id}` page, slot widgets, and the two author libraries.

> **Status.** The host code, the libraries and their specs are in place. Two steps are still pending because they need `npm` (see "Pending wiring" at the end). Until then every remote load fails on purpose, and each module page or slot shows its error panel.

## Lifecycle in the browser

1. After login the authenticated shell (`AppShellComponent`) calls `ModuleRegistryService.refresh()`. This sends `GET /api/modules` with the user's Bearer token.
2. The registry keeps only well-formed entries and drops anything malformed: a bad id, a nav route outside `/m/{id}`, or an unknown slot type. If the request fails, the list is empty and the app works as if no modules were installed.
3. For each module with a nav badge, the registry calls `GET /api/modules/{id}/badges` (`{"<key>": number|null}`). Any non-200 is ignored.
4. On logout (sidebar) the registry is cleared, and the next login loads it again. The server render (SSR/prerender) always has zero modules.

## Sidebar

- Module nav entries come after the core entries and use the same markup and styles (`rail__btn`, `rail__group`, `rail__sub-btn`, `rail__badge`).
- Labels are the manifest `{pl, en}` text for the current language and switch live.
- Icons are looked up by kebab-case lucide name in a curated allowlist (`src/app/core/modules/module-icons.ts`). **Unknown names fall back to `puzzle`.** Supported names: activity, banknote, bell, blocks, book, bookmark, box, briefcase, calculator, calendar, camera, car, chart-bar, chart-line, chart-pie, clipboard-list, clock, cloud, code, coins, compass, credit-card, database, dumbbell, file, flag, flask-conical, folder, gift, globe, graduation-cap, hand, heart, house, inbox, key, landmark, layers, layout-grid, leaf, lightbulb, link, list, mail, map, message-square, music, package, pencil, piggy-bank, plane, puzzle, receipt, rocket, settings, shield, shopping-cart, smile, sparkles, square-check, star, stethoscope, tag, target, trending-up, trophy, user, users, utensils, wallet, wrench, zap.
- A badge shows when the nav link has `badge: <key>` and the badges endpoint returns a number for that key.

## Page slot: `/m/{id}/**`

- For every active module with a `page` slot, `ModuleRoutesService` adds a route `m/{id}` to the authenticated shell. The route carries the module's SDK providers (`provideArisethModule(id)`) and lazy-loads the exposed page entry.
- The exposed page module may export:
  - `default` or `routes`: an Angular `Routes` array, mounted under `/m/{id}`, so the remote handles its own sub-routes. This is the recommended form.
  - or a component, as `default` or the first exported component, which is shown for every sub-path.
- Every component route of the remote is wrapped by the host. If the component throws in its constructor or first `ngOnInit`, the page shows the error panel instead of breaking navigation.
- If `remoteEntry.json` or a chunk fails to load, the page shows the error panel with the module name and a **Retry** button. Retry rebuilds the route and loads it again.
- An unknown, inactive or unlicensed id shows "Module not available". While the registry is still loading, the page shows a loading line, and it re-navigates once the list arrives.
- The sidebar active state uses the URL prefix, so `/m/{id}/...` highlights the module's entry.

## Slot widgets

| Slot type | Where | Inputs |
|---|---|---|
| `dashboard-card` | Home, below the dashboard grid (auto-fill grid of cards) | none |
| `settings-section` | Settings, end of the right column | none |
| `day-context` | Journal (after the day-context card) and planner (side column, after "Day notes") | `date: string` (`YYYY-MM-DD`, the selected/anchor day) |

- The exposed slot module must export the component as `default`, or as its first exported component.
- Inputs are set only if the component declares them (`@Input() date`).
- An outlet with no contributions renders nothing. The host element is `display: contents` and has no children, so screens look exactly as before.
- A load failure, or a component that throws while initialising, shows the inline error panel with **Retry**. Other widgets and the page keep working.
- Each widget gets its own environment injector with the module's SDK providers.

## `@ariseth/sdk` (`ariseth-web/projects/ariseth-sdk`)

| Export | Purpose |
|---|---|
| `ModuleGateway` | `get/post/put/patch/delete(path, …)` → `/api/modules/{id}{path}` on the backend origin. Uses the host `HttpClient`, so the host adds the Bearer token. Adds `X-Ariseth-Locale` and `X-Ariseth-Timezone`. `url(path)` returns the absolute URL. |
| `ArisethContext` | `moduleId`, and signals `locale` (`pl`/`en`), `timezone` (IANA), `user` (`{login, name, initial}`), `selectedDate` (`YYYY-MM-DD`; journal/planner day, otherwise today) |
| `ArisethNavigation` | `toModule(subPath?)` → `/m/{id}/…`, `toHost(url)` |
| `ArisethToasts` | `info/success/error(message)`: shell toasts |
| `ARISETH_HOST`, `ARISETH_MODULE_ID`, `provideArisethModule(id)` | Host wiring. Module code does not use these. |

All four services are provided per module by the host. Inject them; never provide them yourself.

## `@ariseth/ui` (`ariseth-web/projects/ariseth-ui`)

- Components (standalone):
  - `<ariseth-card [padded]>`
  - `<ariseth-button [variant]="'primary'|'secondary'|'ghost'" [size]="'md'|'sm'" [type] [disabled]>`
  - `<ariseth-stat [label] [value] [hint]>`
  - `<ariseth-category-mark [color] [label]>`
- They are flat and opaque, with even 1px outlines and no glass, tints or one-sided stripes.
- `styles/tokens.css` holds the app's CSS variables. Inside Ariseth the host already defines them; include the file only for standalone development.

## Building the libraries

```sh
cd ariseth-web
npx ng build ariseth-sdk   # -> dist/ariseth-sdk
npx ng build ariseth-ui    # -> dist/ariseth-ui
npm run test:ci            # runs the app specs and both library specs
```

Inside the app the libraries resolve from source through `tsconfig.json` `paths`.

## Pending wiring (needs npm)

These steps could not be done in the session that wrote the host, because `npm` was not permitted there:

1. **Install the dev dependencies**, pinned, and commit the regenerated `package-lock.json`:
   ```sh
   npm i -E @angular-architects/native-federation@17.1.8 es-module-shims@1.10.0
   npm i -D ng-packagr@^17.3.0
   ```
2. **Native Federation dynamic host:**
   - Move `src/main.ts` to `src/bootstrap.ts`.
   - Make `main.ts` run `initFederation({}).then(() => import('./bootstrap'))`. There is no static manifest: remotes come from `/api/modules`.
   - Add `federation.config.mjs`, which shares `@angular/core`, `@angular/common`, `@angular/router`, `@ariseth/ui` and `@ariseth/sdk` as strict singletons.
   - Switch the build to the NF builder while keeping SSR, prerender and Karma.
3. **Bind the real loader** in `app.config.ts`:
   ```ts
   import { loadRemoteModule } from '@angular-architects/native-federation';
   { provide: REMOTE_LOADER, useValue: { load: (remoteEntry, exposed) => loadRemoteModule({ remoteEntry, exposedModule: exposed }) } }
   ```
4. **CI:** add `npx ng build ariseth-sdk` and `npx ng build ariseth-ui` before `npm run test:ci`.
