import { useState, type FormEvent } from 'react';

type Errors<Name extends string> = Partial<Record<Name, string>>;

/**
 * A short form that is checked when it is sent. `check` returns what is wrong per field; with
 * nothing wrong, `send` gets the values. A message goes away as soon as its field is changed.
 */
export function useForm<Name extends string>(
  names: readonly Name[],
  check: (values: Record<Name, string>) => Errors<Name>,
  send: (values: Record<Name, string>) => void,
) {
  const [errors, setErrors] = useState<Errors<Name>>({});

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const values = Object.fromEntries(names.map((name) => [name, String(data.get(name) ?? '')])) as Record<Name, string>;
    const found = check(values);
    setErrors(found);
    const firstWrong = names.find((name) => found[name]);
    if (firstWrong) form.querySelector<HTMLInputElement>(`[name="${firstWrong}"]`)?.focus();
    else send(values);
  };

  const onChange = (event: FormEvent<HTMLFormElement>) => {
    const { name } = event.target as HTMLInputElement;
    setErrors((before) => ({ ...before, [name]: undefined }));
  };

  return { errors, form: { noValidate: true, onSubmit, onChange } };
}
