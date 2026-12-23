/** Another number for every sign-in, and for the time without one in between. */
let signIn = 0;

/** What was asked before this call belongs to a sign-in that is over. */
export function changeSignIn(): void {
  signIn += 1;
}

/**
 * The same promise, but it never settles once the sign-in it was made under is over. Whatever waits
 * for it stops there: no result is stored, no callback runs and no error is shown to the next person.
 * With `keep`, a result still arrives; only a failure does not.
 */
export function duringSignIn<T>(promise: Promise<T>, { keep = false } = {}): Promise<T> {
  const started = signIn;
  return new Promise((resolve, reject) => {
    promise.then(
      (value) => {
        if (keep || started === signIn) resolve(value);
      },
      (error: unknown) => {
        if (started === signIn) reject(error);
      },
    );
  });
}
