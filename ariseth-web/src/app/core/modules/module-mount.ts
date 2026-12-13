import {
  ComponentRef,
  EnvironmentInjector,
  Type,
  ViewContainerRef,
  reflectComponentType
} from '@angular/core';

/** True for a standalone Angular component class (compiled component definition present). */
export function isComponentType(value: unknown): value is Type<unknown> {
  return typeof value === 'function' && 'ɵcmp' in value;
}

/** The component an exposed slot module provides: `default` export, else the first exported component. */
export function exposedComponent(ns: Record<string, unknown>): Type<unknown> | null {
  const def = ns['default'];
  if (isComponentType(def)) return def;
  for (const value of Object.values(ns)) {
    if (isComponentType(value)) return value;
  }
  return null;
}

/**
 * Creates a module component and runs its first change detection, so errors thrown in the constructor
 * or ngOnInit surface here (the caller shows the error panel). Inputs the component does not declare
 * are skipped. On failure nothing stays mounted.
 */
export function mountModuleComponent(
  vcr: ViewContainerRef,
  type: Type<unknown>,
  inputs: Record<string, unknown> = {},
  environmentInjector?: EnvironmentInjector
): ComponentRef<unknown> {
  vcr.clear();
  let ref: ComponentRef<unknown> | null = null;
  try {
    ref = environmentInjector ? vcr.createComponent(type, { environmentInjector }) : vcr.createComponent(type);
    setKnownInputs(ref, type, inputs);
    ref.changeDetectorRef.detectChanges();
    return ref;
  } catch (err) {
    try {
      ref?.destroy();
    } catch {
      /* ignore secondary errors */
    }
    vcr.clear();
    throw err;
  }
}

export function setKnownInputs(ref: ComponentRef<unknown>, type: Type<unknown>, inputs: Record<string, unknown>): void {
  const declared = new Set((reflectComponentType(type)?.inputs ?? []).map(i => i.templateName));
  for (const [name, value] of Object.entries(inputs)) {
    if (declared.has(name)) ref.setInput(name, value);
  }
}
