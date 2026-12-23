import { track } from './analytics';
import { clearJustSignedUp, markJustSignedUp } from './welcome';

/**
 * Create the account, from either place that can: the /signup form and the
 * front page's dialog.
 *
 * The mark is set before the account exists, because the app swaps to the
 * signed-in shell the moment it does, and the site picker there reads the mark
 * on its first render to present itself as the second step (see utils/welcome).
 */
export async function createAccount(
  register: (username: string, password: string) => Promise<void>,
  username: string,
  password: string,
): Promise<void> {
  markJustSignedUp();
  try {
    await register(username, password);
    track('signup_complete');
  } catch (err) {
    clearJustSignedUp();
    throw err;
  }
}
