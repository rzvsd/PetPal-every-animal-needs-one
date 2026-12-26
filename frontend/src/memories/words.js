import { fmt } from '../ui/kit';

// The notification Android shows for as long as a walk is being recorded.
export const walkWords = (t, name) => ({
  title: name ? fmt(t('memories.outWith'), { name }) : t('memories.out'),
  message: t('memories.notification'),
});
