import { LoadingStatus } from "../../components/LoadingGroup";
import { type ReactNode } from "react";
import { Alert } from "../../components/Alert";
import { LoadFailure } from "../../components/LoadFailure";
import { SuccessFeedback } from "../../components/SuccessFeedback";

interface FacilityPageProps {
  testId: string;
  title: string;
  error?: string;
  success?: string;
  retry: (() => void) | undefined;
  children?: ReactNode;
}

// A page without children has not loaded yet, so each one states that once, where it builds them.
export function FacilityPage({ testId, title, error, success, retry, children }: FacilityPageProps) {
  return <section data-testid={testId} className="surface-panel grid gap-6 rounded-2xl border p-6 shadow-[0_20px_50px_var(--cs-shadow)] sm:p-8">
    <h1 className="text-3xl font-bold">{title}</h1>
    {error && (children || !retry ? <Alert>{error}</Alert> : <LoadFailure message={error} retry={retry} />)}
    {children
      ? <>
        {success && <SuccessFeedback testId="admin-save-success">{success}</SuccessFeedback>}
        {children}
      </>
      : !error && <LoadingStatus />}
  </section>;
}
