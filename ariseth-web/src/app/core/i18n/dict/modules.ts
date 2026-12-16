import { DictPair } from './types';

export const modulesDict: DictPair = {
  en: {
    'modules.error.title': '{name} could not be loaded',
    'modules.error.body': 'This part comes from an installed module. The rest of Ariseth works normally.',
    'modules.error.retry': 'Retry',
    'modules.unavailable.title': 'Module not available',
    'modules.unavailable.body': 'The module "{id}" is not installed, not licensed or not running on this instance.',
    'modules.unavailable.home': 'Back to home',
    'modules.loading': 'Loading module…'
  },
  pl: {
    'modules.error.title': 'Nie udało się wczytać: {name}',
    'modules.error.body': 'Ta część pochodzi z zainstalowanego modułu. Reszta Ariseth działa normalnie.',
    'modules.error.retry': 'Spróbuj ponownie',
    'modules.unavailable.title': 'Moduł niedostępny',
    'modules.unavailable.body': 'Moduł „{id}” nie jest zainstalowany, licencjonowany ani uruchomiony w tej instancji.',
    'modules.unavailable.home': 'Wróć na start',
    'modules.loading': 'Wczytywanie modułu…'
  }
};
