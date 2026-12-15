import { Provider } from '@angular/core';
import { ArisethContext, ArisethNavigation, ArisethToasts } from './context';
import { ModuleGateway } from './gateway';
import { ARISETH_MODULE_ID } from './host';

/**
 * Providers the host puts into the child injector of each module page or slot.
 * Remotes share @ariseth/sdk as a singleton, so they inject exactly these instances.
 */
export function provideArisethModule(moduleId: string): Provider[] {
  return [
    { provide: ARISETH_MODULE_ID, useValue: moduleId },
    ArisethContext,
    ModuleGateway,
    ArisethNavigation,
    ArisethToasts
  ];
}
