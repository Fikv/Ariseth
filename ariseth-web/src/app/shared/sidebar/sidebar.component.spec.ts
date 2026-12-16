import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { LucideHand, LucidePuzzle, LucideWrench } from '@lucide/angular';

import { SidebarComponent } from './sidebar.component';
import { AuthService } from '../../core/auth/auth.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { ModuleRegistryService } from '../../core/modules/module-registry.service';
import { MODULES_URL, moduleBadgesUrl } from '../../core/modules/module-api';
import { HELLO_MODULE_JSON } from '../../core/modules/testing/module-fixtures';
import { ShellStateService } from '../app-shell/shell-state.service';

describe('SidebarComponent', () => {
  let component: SidebarComponent;
  let fixture: ComponentFixture<SidebarComponent>;
  let http: HttpTestingController;

  const navButtons = () =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.rail__nav .rail__btn'));
  const labels = () => navButtons().map(b => b.getAttribute('aria-label'));

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SidebarComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: () => true, getToken: () => null, logout: () => undefined } }
      ]
    }).compileComponents();

    TestBed.inject(I18nService).setLang('pl');
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SidebarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    window.localStorage.removeItem('ariseth-lang');
  });

  function loadHello(badges: Record<string, number> = { greetings: 3 }): void {
    TestBed.inject(ModuleRegistryService).refresh();
    http.expectOne(MODULES_URL).flush([HELLO_MODULE_JSON]);
    http.expectOne(moduleBadgesUrl('hello')).flush(badges);
    fixture.detectChanges();
  }

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders exactly the core entries when there are no modules', () => {
    expect(labels()).toEqual(['Start', 'Planer', 'Finanse', 'Ustawienia']);
    expect(component.moduleEntries()).toEqual([]);
    expect(component.allEntries().length).toBe(component.entries.length);
  });

  it('appends module entries after the unchanged core entries, with existing markup', () => {
    loadHello();

    expect(labels()).toEqual(['Start', 'Planer', 'Finanse', 'Ustawienia', 'Cześć', 'Narzędzia']);
    const [link, group] = navButtons().slice(4);
    expect(link.tagName).toBe('A');
    expect(link.classList).toContain('rail__btn');
    expect(link.getAttribute('href')).toBe('/m/hello');
    expect(group.tagName).toBe('BUTTON');
    expect(group.parentElement?.classList).toContain('rail__group');

    const sub = (fixture.nativeElement as HTMLElement).querySelector('a.rail__sub-btn[href="/m/hello/demo"]');
    expect(sub?.getAttribute('aria-label')).toBe('Demo');
  });

  it('resolves manifest icon names and falls back for unknown names', () => {
    loadHello();
    const [link, group] = component.moduleEntries();
    expect(link.icon).toBe(LucideHand);
    expect(group.icon).toBe(LucideWrench);
    expect(group.kind === 'group' && group.children[0].icon).toBe(LucidePuzzle);
  });

  it('switches module labels live with the language', () => {
    loadHello();
    TestBed.inject(I18nService).setLang('en');
    fixture.detectChanges();

    expect(labels()).toEqual(['Home', 'Planner', 'Finance', 'Settings', 'Hello', 'Tools']);
    component.showTip('m:hello:hello');
    expect(component.tipLabel()).toBe('Hello');
    component.showTip('nav.home');
    expect(component.tipLabel()).toBe('Home');
  });

  it('shows module badges and keeps the tasks badge working', () => {
    loadHello({ greetings: 3 });
    const link = navButtons()[4];
    expect(link.querySelector('.rail__badge')?.textContent).toBe('3');

    TestBed.inject(ShellStateService).taskBadge.set(5);
    component.toggleGroup('planner');
    fixture.detectChanges();
    const tasks = (fixture.nativeElement as HTMLElement).querySelector('a.rail__sub-btn[href="/tasks"]');
    expect(tasks?.querySelector('.rail__badge')?.textContent).toBe('5');
  });

  it('removes module entries when the registry is cleared (logout)', () => {
    loadHello();
    TestBed.inject(ModuleRegistryService).clear();
    fixture.detectChanges();
    expect(labels()).toEqual(['Start', 'Planer', 'Finanse', 'Ustawienia']);
  });
});
