import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ArisethButtonComponent,
  ArisethCardComponent,
  ArisethCategoryMarkComponent,
  ArisethStatComponent
} from './components';

@Component({
  standalone: true,
  imports: [ArisethCardComponent, ArisethButtonComponent, ArisethStatComponent, ArisethCategoryMarkComponent],
  template: `
    <ariseth-card>
      <span class="inside">content</span>
      <ariseth-stat label="Calls" [value]="value"></ariseth-stat>
      <ariseth-button [disabled]="disabled" (click)="clicks = clicks + 1">Go</ariseth-button>
      <ariseth-category-mark color="#ff0000" label="Work"></ariseth-category-mark>
    </ariseth-card>
  `
})
class HostComponent {
  value: number | null = 3;
  disabled = false;
  clicks = 0;
}

describe('@ariseth/ui', () => {
  it('renders card content, stat, button and category mark', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.ar-card .inside')?.textContent).toBe('content');
    expect(el.querySelector('.ar-stat__label')?.textContent).toBe('Calls');
    expect(el.querySelector('.ar-stat__value')?.textContent).toBe('3');
    expect(el.querySelector('button.ar-btn')?.textContent?.trim()).toBe('Go');
    expect(el.querySelector('.ar-mark__label')?.textContent).toBe('Work');
    expect((el.querySelector('.ar-mark__swatch') as HTMLElement).style.background).toContain('rgb(255, 0, 0)');
  });

  it('shows a dash for an empty stat value and disables the button', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.value = null;
    fixture.componentInstance.disabled = true;
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.ar-stat__value')?.textContent).toBe('—');
    expect((el.querySelector('button.ar-btn') as HTMLButtonElement).disabled).toBeTrue();
  });

  it('button click reaches the host listener', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('button.ar-btn') as HTMLButtonElement).click();
    expect(fixture.componentInstance.clicks).toBe(1);
  });
});
