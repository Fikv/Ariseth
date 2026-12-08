import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { OkabberComponent } from './okabber.component';
import { PlannerTask } from './planner.logic';

const task = (over: Partial<PlannerTask> = {}): PlannerTask => ({
  id: '1', title: 'T', date: '2026-12-08', startTime: '10:00', durationMinutes: 60, allDay: false,
  isRecurring: false, categoryId: null, noteCount: 0, ...over
});

describe('OkabberComponent (planner)', () => {
  let c: OkabberComponent;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OkabberComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(OkabberComponent);
    c = fixture.componentInstance;
  });

  it('should create', () => {
    expect(c).toBeTruthy();
  });

  describe('spanLabel', () => {
    it('formats minutes, whole hours and mixed durations', () => {
      expect(c.spanLabel(15)).toBe('15M');
      expect(c.spanLabel(45)).toBe('45M');
      expect(c.spanLabel(60)).toBe('1H');
      expect(c.spanLabel(90)).toBe('1H 30M');
      expect(c.spanLabel(120)).toBe('2H');
      expect(c.spanLabel(0)).toBe('0M');
    });
  });

  describe('taskPhase', () => {
    const day = new Date(2026, 11, 8);

    it('is "past" once the end has passed (inclusive of the exact end)', () => {
      c.now.set(new Date(2026, 11, 8, 11, 0));
      expect(c.taskPhase(task(), day)).toBe('past');
      c.now.set(new Date(2026, 11, 8, 12, 30));
      expect(c.taskPhase(task(), day)).toBe('past');
    });

    it('is "live" between start (inclusive) and end (exclusive)', () => {
      c.now.set(new Date(2026, 11, 8, 10, 0));
      expect(c.taskPhase(task(), day)).toBe('live');
      c.now.set(new Date(2026, 11, 8, 10, 59));
      expect(c.taskPhase(task(), day)).toBe('live');
    });

    it('is empty before the start', () => {
      c.now.set(new Date(2026, 11, 8, 9, 59));
      expect(c.taskPhase(task(), day)).toBe('');
    });

    it('evaluates against the rendered grid day, not the task date (recurring tasks)', () => {
      c.now.set(new Date(2026, 11, 8, 10, 30));
      expect(c.taskPhase(task(), new Date(2026, 11, 7))).toBe('past');
      expect(c.taskPhase(task(), new Date(2026, 11, 9))).toBe('');
    });
  });

  describe('timeline geometry', () => {
    it('taskEndTime wraps past midnight', () => {
      expect(c.taskEndTime(task({ startTime: '10:15', durationMinutes: 90 }))).toBe('11:45');
      expect(c.taskEndTime(task({ startTime: '23:30', durationMinutes: 60 }))).toBe('00:30');
    });

    it('taskHeight has a minimum and taskTop never goes negative', () => {
      expect(c.taskHeight(task({ durationMinutes: 5 }))).toBe(30);
      expect(c.taskHeight(task({ durationMinutes: 120 }))).toBeGreaterThan(30);
      expect(c.taskTop(task({ startTime: '00:00' }))).toBeGreaterThanOrEqual(0);
      expect(c.taskTop(task({ startTime: '12:00' }))).toBeGreaterThan(c.taskTop(task({ startTime: '10:00' })));
    });

    it('durationLabel', () => {
      expect(c.durationLabel(30)).toBe('30 min');
      expect(c.durationLabel(60)).toBe('1h block');
      expect(c.durationLabel(90)).toBe('1h 30m block');
    });
  });

  it('loads tasks from the API on creation', () => {
    const reqs = http.match(r => r.url.endsWith('/tasks'));
    expect(reqs.length).toBeGreaterThan(0);
  });
});
