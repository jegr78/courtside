import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type ImportPreview, type ImportSource, type ImportSourceRequest, type MembershipType } from "../api/client";
import { useClubConfiguration } from "../club/registry";
import { useReportedFailure } from "../failures/useReportedFailure";
import { Alert } from "../components/Alert";
import { LoadFailure } from "../components/LoadFailure";
import { LoadingStatus } from "../components/LoadingGroup";
import { useRetry } from "../failures/useRetry";
import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import { SuccessFeedback } from "../components/SuccessFeedback";
import { ExternalReferencePanel } from "./import/ExternalReferencePanel";
import { ImportExecutionPanel } from "./import/ImportExecutionPanel";
import { ImportPreviewPanel } from "./import/ImportPreviewPanel";
import { ImportProgress } from "./import/ImportProgress";
import { ImportSourceForm } from "./import/ImportSourceForm";
import { isExecutable } from "./import/previewState";
import type { ImportStep } from "./import/steps";
import { importSourceMark } from "./import/importSourceMark";
import { useUnsavedChanges } from "../unsaved/registry";
import { UnsavedChangesQuestion } from "../unsaved/UnsavedChangesQuestion";

type Editing = { source: ImportSource } | { source: undefined } | undefined;

export function AdminImportView() {
  const { t } = useTranslation();
  const { club, error: clubError, load: loadClub } = useClubConfiguration();
  const { message: error, report, clear } = useReportedFailure();
  const [sources, setSources] = useState<ImportSource[]>();
  const [types, setTypes] = useState<MembershipType[]>([]);
  const [editing, setEditing] = useState<Editing>();
  const [removing, setRemoving] = useState(false);
  const [preview, setPreview] = useState<ImportPreview>();
  const [runCount, setRunCount] = useState(0);
  const [success, setSuccess] = useState<string>();
  const [pending, setPending] = useState(false);
  const [loadAttempt, retryLoad] = useRetry();
  // Wrapped because a choice of undefined is one the board can make — it means no source open —
  // so the wrapper is what tells an awaited choice apart from none.
  const [pendingChoice, setPendingChoice] = useState<{ next: Editing }>();
  const { holds } = useUnsavedChanges();

  function editorOf(what: Editing): string | undefined {
    return what && importSourceMark(what.source);
  }

  function heldHere(): string[] {
    const editor = editorOf(editing);
    if (!editor) return [];
    return [editor, "import-reference:new"].filter(holds);
  }

  function openSource(next: Editing) {
    setEditing(next);
    setPreview(undefined);
  }

  // Opening another source rebuilds the form from that source, which is how this surface leaves an
  // editor: the description on screen would be gone with nothing asked. Choosing the source
  // already open rebuilds nothing, so there is nothing to lose and nothing to ask.
  function askBeforeOpening(next: Editing) {
    const leaves = editorOf(next) !== editorOf(editing);
    if (leaves && heldHere().length > 0) setPendingChoice({ next }); else openSource(next);
  }

  const reportError = useCallback((failure: unknown) => {
    setSuccess(undefined);
    report(failure);
  }, [report]);

  useEffect(() => {
    void Promise.all([api.importSources(), api.membershipTypes()])
      .then(([described, membershipTypes]) => {
        setSources(described);
        setTypes(membershipTypes);
      })
      .catch(reportError);
  }, [loadAttempt, reportError]);

  async function save(request: ImportSourceRequest) {
    if (pending || !editing) return;
    setPending(true);
    try {
      const chosen = editing.source;
      const written = chosen
        ? await api.changeImportSource(chosen.id, request)
        : await api.createImportSource(request);
      setSources((current) => {
        const known = current ?? [];
        return known.some((source) => source.id === written.id)
          ? known.map((source) => source.id === written.id ? written : source)
          : [...known, written];
      });
      setEditing({ source: written });
      setPreview(undefined);
      clear();
      setSuccess(t("admin.import.saved"));
    } catch (failure) {
      reportError(failure);
    } finally {
      setPending(false);
    }
  }

  async function remove(source: ImportSource) {
    if (pending) return;
    setPending(true);
    try {
      await api.deleteImportSource(source.id);
      setSources((current) => (current ?? []).filter((known) => known.id !== source.id));
      setEditing(undefined);
      setRemoving(false);
      clear();
      setSuccess(t("admin.import.saved"));
    } catch (failure) {
      setRemoving(false);
      reportError(failure);
    } finally {
      setPending(false);
    }
  }

  const chosen = editing?.source;
  const holdsPreview = preview !== undefined && isExecutable(preview);
  const step: ImportStep = !chosen ? "source" : holdsPreview ? "execution" : "preview";
  const reached: ImportStep[] = !chosen ? [] : holdsPreview ? ["source", "preview"] : ["source"];

  const problem = error ?? clubError;

  function goTo(part: ImportStep) {
    document.getElementById(`import-part-${part}`)?.focus();
  }

  return <section data-testid="admin-import-view" className="surface-panel grid gap-8 rounded-2xl border p-6 shadow-[0_20px_50px_var(--cs-shadow)] [&>*]:max-w-5xl sm:p-8">
    <h1 className="text-3xl font-bold">{t("admin.import.title")}</h1>
    {problem && (sources ? <Alert>{problem}</Alert>
      : <LoadFailure message={problem} retry={() => { clear(); loadClub(); retryLoad(); }} />)}
    {!sources && !problem && <LoadingStatus />}
    {success && <SuccessFeedback>{success}</SuccessFeedback>}

    <ImportProgress current={step} reached={reached} goTo={goTo} />

    <div id="import-part-source" data-testid="import-part-source" tabIndex={-1} className="grid gap-8">
      {sources && <div className="grid gap-3">
        <h2 className="text-2xl font-bold">{t("admin.import.sources")}</h2>
        {sources.length === 0
          ? <p data-testid="no-sources">{t("admin.import.noSources")}</p>
          : <ul className="grid gap-2">
            {sources.map((source) => <li key={source.id}>
              <Button variant="secondary" data-testid={`source-choice-${source.id}`} disabled={pending} type="button" onClick={() => askBeforeOpening({ source })}>
                {source.displayName}
              </Button>
            </li>)}
          </ul>}
        <Button variant="primary" data-testid="new-source" disabled={pending} className="justify-self-start" type="button" onClick={() => askBeforeOpening({ source: undefined })}>
          {t("admin.import.newSource")}
        </Button>
      </div>}

      {pendingChoice && <UnsavedChangesQuestion
        count={heldHere().length}
        stay={() => setPendingChoice(undefined)}
        discard={() => { openSource(pendingChoice.next); setPendingChoice(undefined); }}
      />}

      {editing && <ImportSourceForm
        key={chosen?.id ?? "new"}
        source={chosen}
        types={types}
        disabled={pending}
        save={save}
      />}
    </div>

    {chosen && <div id="import-part-preview" data-testid="import-part-preview" tabIndex={-1}>
      <ImportPreviewPanel
        key={`preview-${chosen.id}`}
        sourceId={chosen.id}
        sourceEncoding={chosen.encoding}
        columnMode={chosen.columnMode}
        preview={preview}
        disabled={pending}
        previewed={(next) => {
          setSuccess(undefined);
          setPreview(next);
        }}
        reportError={reportError}
      />
    </div>}

    {chosen && <div id="import-part-execution" data-testid="import-part-execution" tabIndex={-1}>
      <ImportExecutionPanel
        key={`execution-${chosen.id}`}
        sourceId={chosen.id}
        preview={preview}
        disabled={pending}
        timeZone={club?.timeZone}
        executed={() => {
          setPreview(undefined);
          setRunCount((runs) => runs + 1);
        }}
        reportError={reportError}
      />
    </div>}

    {chosen && <ExternalReferencePanel
      key={`references-${chosen.id}-${runCount}`}
      sourceId={chosen.id}
      disabled={pending}
      reportError={reportError}
    />}

    {chosen && <Button variant="destructive" data-testid="remove-source" disabled={pending} className="justify-self-start" type="button" onClick={() => setRemoving(true)}>
      {t("admin.import.removeSource")}
    </Button>}

    {removing && chosen && <Modal labelledBy="remove-source-title" closed={() => setRemoving(false)}>
      <div className="grid gap-4">
        <h2 id="remove-source-title" className="text-2xl font-bold">{t("admin.import.removeSource")}</h2>
        <p>{t("admin.import.removeSourceExplain")}</p>
        <div className="flex flex-wrap gap-3">
          <Button variant="destructive-confirm" data-testid="confirm-remove-source" disabled={pending} type="button" onClick={() => void remove(chosen)}>
            {t("admin.import.removeSource")}
          </Button>
          <Button variant="secondary" data-testid="cancel-remove-source" type="button" onClick={() => setRemoving(false)}>
            {t("admin.cancel")}
          </Button>
        </div>
      </div>
    </Modal>}
  </section>;
}
