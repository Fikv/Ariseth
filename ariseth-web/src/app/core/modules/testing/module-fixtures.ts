/** Test fixtures for module-host specs (not used by the app). */
export const HELLO_MODULE_JSON = {
  id: 'hello',
  version: '1.0.0',
  name: { pl: 'Cześć', en: 'Hello' },
  remoteEntry: '/modules/hello/ui/t/TICKET/remoteEntry.json',
  nav: [
    { type: 'link', key: 'hello', label: { pl: 'Cześć', en: 'Hello' }, icon: 'hand', route: '/m/hello', badge: 'greetings' },
    {
      type: 'group',
      key: 'tools',
      label: { pl: 'Narzędzia', en: 'Tools' },
      icon: 'wrench',
      children: [{ type: 'link', key: 'demo', label: { pl: 'Demo', en: 'Demo' }, icon: 'no-such-icon', route: '/m/hello/demo' }]
    }
  ],
  slots: [
    { type: 'page', exposed: './Page' },
    { type: 'dashboard-card', exposed: './DashboardCard' },
    { type: 'settings-section', exposed: './Settings' },
    { type: 'day-context', exposed: './DayContext' }
  ]
};
