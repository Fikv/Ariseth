import { Dict, DictPair, Lang } from './types';
import { commonDict } from './common';
import { shellDict } from './shell';
import { homeDict } from './home';
import { tasksDict } from './tasks';
import { habitsDict } from './habits';
import { plannerDict } from './planner';
import { authDict } from './auth';
import { vaultDict } from './vault';
import { settingsDict } from './settings';
import { dialDict } from './dial';

export type { Dict, DictPair, Lang } from './types';

const ALL: DictPair[] = [commonDict, shellDict, homeDict, tasksDict, habitsDict, plannerDict, authDict, vaultDict, settingsDict, dialDict];

export const DICTIONARIES: Record<Lang, Dict> = {
  en: Object.assign({}, ...ALL.map(d => d.en)),
  pl: Object.assign({}, ...ALL.map(d => d.pl))
};
