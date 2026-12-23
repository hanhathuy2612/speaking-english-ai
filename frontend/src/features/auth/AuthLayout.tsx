import * as React from 'react';
import { ReactNode } from 'react';
import { BrandMark } from '../../components/AppBar';
import '../../styles/auth.css';

/** Pages shown before login (and the email link pages): the two fields, the form on the learner's side. */
export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth">
      <section className="them live">
        <p className="auth-brand">
          <BrandMark />
          Phòng tập nói
        </p>
        <p className="auth-line" lang="en">
          What did you work on yesterday?
        </p>
        <p className="soft">AI hỏi, bạn nói. Mỗi câu trả lời có một cách nói tự nhiên hơn để tập lại.</p>
      </section>
      <section className="you live">
        <div className="auth-form-side">
          <h1>{title}</h1>
          {children}
        </div>
      </section>
    </main>
  );
}

export function Field({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input className="field-input" {...input} />
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function FormError({ error }: { error: string }) {
  return error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : null;
}

/** Calls `fn` on submit with the default navigation prevented. */
export const onSubmit = (fn: () => void) => (e: React.SubmitEvent<HTMLFormElement>) => {
  e.preventDefault();
  fn();
};
