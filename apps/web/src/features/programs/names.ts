import i18n from '../../i18n';

export const MAX_NAME = 60;

/** A pasted text can hold a tab or another control character, which the API refuses. */
export const cleanName = (text: string): string => text.replace(/\p{Cc}/gu, ' ');

/** What is wrong with the name of a program or a planned workout, if anything. */
export function nameProblem(name: string): string | undefined {
  const length = name.trim().length;
  if (length === 0) return i18n.t('editor.nameMissing');
  return length > MAX_NAME ? i18n.t('editor.nameLong', { max: MAX_NAME }) : undefined;
}
