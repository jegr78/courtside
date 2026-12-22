import { LoadingStatus } from "../components/LoadingGroup";
import { useProofContinuation } from "../security/useProofContinuation";
import { ReauthenticationCode } from "../components/ReauthenticationCode";
import { reauthenticateForm } from "../security/reauthentication";
import { securityKeyFailure } from "../security/webauthn";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, type MessageKind, type MessageTemplate, type MessageTemplateLanguage, type MessageTemplateText } from "../api/client";
import { problemMessage, violationMessage } from "../api/problem-message";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { LoadFailure } from "../components/LoadFailure";
import { Modal } from "../components/Modal";
import { SuccessFeedback } from "../components/SuccessFeedback";
import { TextField } from "../components/TextField";
import { useReportedFailure } from "../failures/useReportedFailure";
import { useRetry } from "../failures/useRetry";
import { differs } from "../unsaved/differs";
import { useUnsavedMark } from "../unsaved/registry";
import { useUnsavedQuestion } from "../unsaved/useUnsavedQuestion";

const RECENT_AUTH = "urn:courtside:error:recent-authentication-required";
const REFUSED = "urn:courtside:error:message-template-refused";
const MARK = "message-wording";
const LANGUAGES: MessageTemplateLanguage[] = ["de", "en"];

type Write = { action: "save" | "reset"; kind: MessageKind; language: MessageTemplateLanguage; text: MessageTemplateText };

function wordingOf(templates: MessageTemplate[] | undefined, kind: MessageKind | undefined, language: MessageTemplateLanguage) {
  return templates?.find((candidate) => candidate.kind === kind)?.languages.find((candidate) => candidate.language === language);
}

export function AdminMessageWordingView() {
  const { t } = useTranslation();
  const [templates, setTemplates] = useState<MessageTemplate[]>();
  const [kind, setKind] = useState<MessageKind>();
  const [language, setLanguage] = useState<MessageTemplateLanguage>("de");
  const [draft, setDraft] = useState<MessageTemplateText>({ subject: "", body: "" });
  const [preview, setPreview] = useState<MessageTemplateText>();
  const [refusals, setRefusals] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [success, setSuccess] = useState<string>();
  const proofContinuation = useProofContinuation(kind);
  const [retry, setRetry] = useState<Write>();
  const [reauthenticationFailure, setReauthenticationFailure] = useState<string>();
  const [pending, setPending] = useState(false);
  const [loadAttempt, retryLoad] = useRetry();
  const { message: loadFailure, report: reportLoad, clear: clearLoad } = useReportedFailure();
  const { ask, question } = useUnsavedQuestion();

  useEffect(() => {
    let active = true;
    void api.messageTemplates()
      .then((read) => {
        if (!active) return;
        setTemplates(read);
        setKind((current) => current ?? read[0]?.kind);
      })
      .catch((failure: unknown) => {
        if (active) reportLoad(failure);
      });
    return () => {
      active = false;
    };
  }, [loadAttempt, reportLoad]);

  const template = templates?.find((candidate) => candidate.kind === kind);
  const wording = wordingOf(templates, kind, language);
  const stored = wording && (wording.own ?? wording.shipped);

  const shown = wording && `${kind}:${language}`;
  const [editing, setEditing] = useState<string>();
  if (editing !== shown) {
    setEditing(shown);
    if (stored) setDraft(stored);
    setPreview(undefined);
    setRefusals([]);
  }
  useUnsavedMark(MARK, editing === shown && differs(draft, stored));

  function failed(failure: unknown, write?: Write) {
    if (failure instanceof ApiError && failure.problem?.type === RECENT_AUTH && write) {
      setRetry(write);
    } else if (failure instanceof ApiError && failure.problem?.type === REFUSED) {
      setRefusals((failure.problem.violations ?? []).map((violation) => violationMessage(violation.code, violation.params, t)));
    } else {
      setError(problemMessage(failure, t));
    }
  }

  async function perform(write: Write) {
    if (write.action === "save") {
      await api.changeMessageTemplate(write.kind, write.language, write.text);
    } else {
      await api.resetMessageTemplate(write.kind, write.language);
    }
    const read = await api.messageTemplates();
    const written = wordingOf(read, write.kind, write.language);
    setTemplates(read);
    setPreview(undefined);
    if (written) setDraft((current) => differs(current, write.text) ? current : written.own ?? written.shipped);
    setSuccess(t(write.action === "save" ? "admin.messageWording.saved" : "admin.messageWording.resetDone"));
  }

  async function run(action: () => Promise<void>, write?: Write) {
    if (pending) return;
    setPending(true);
    setError(undefined);
    setSuccess(undefined);
    setRefusals([]);
    try {
      await action();
    } catch (failure) {
      failed(failure, write);
    } finally {
      setPending(false);
    }
  }

  function write(action: Write["action"]) {
    if (!kind) return;
    const requested: Write = { action, kind, language, text: draft };
    void run(() => perform(requested), requested);
  }

  function showPreview() {
    if (!kind) return;
    void run(async () => setPreview(await api.previewMessageTemplate(kind, language, draft)));
  }

  async function reauthenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("admin-reauthentication-password");
    const requested = retry;
    if (typeof password !== "string" || !requested || pending) return;
    const ownsProof = proofContinuation.begin();
    setPending(true);
    setReauthenticationFailure(undefined);
    try {
      await reauthenticateForm(event.currentTarget, password);
    } catch (failure) {
      if (!ownsProof()) return;
      setReauthenticationFailure(securityKeyFailure(failure, t) ?? problemMessage(failure, t));
      setPending(false);
      return;
    }
    if (!ownsProof()) return;
    setRetry(undefined);
    setPending(false);
    await run(() => perform(requested), requested);
  }

  return <section data-testid="admin-message-wording-view" className="surface-panel min-w-0 grid gap-5 rounded-2xl border p-6 shadow-[0_20px_50px_var(--cs-shadow)] [&>*]:min-w-0 [&>*]:max-w-5xl sm:p-8">
    <h1 className="text-3xl font-bold">{t("admin.messageWording.title")}</h1>
    <p className="text-muted">{t("admin.messageWording.explain")}</p>
    {!templates || !template || !wording
      ? (loadFailure ? <LoadFailure message={loadFailure} retry={() => { clearLoad(); retryLoad(); }} /> : <LoadingStatus />)
      : <>
        {question}
        {error && <Alert testId="wording-error">{error}</Alert>}
        {refusals.length > 0 && <Alert testId="wording-refusals"><ul className="grid gap-1">
          {refusals.map((refusal) => <li key={refusal}>{refusal}</li>)}
        </ul></Alert>}
        {success && <SuccessFeedback testId="wording-success">{success}</SuccessFeedback>}
        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-2 font-medium">{t("admin.messageWording.kind")}
            <select data-testid="wording-kind" className="form-control w-full min-w-0 rounded-lg border px-3 py-3" value={kind} onChange={(event) => { const next = event.target.value as MessageKind; ask([MARK], () => setKind(next)); }}>
              {templates.map((candidate) => <option key={candidate.kind} value={candidate.kind}>{t(`messages.kind.${candidate.kind}`)}</option>)}
            </select>
          </label>
          <label className="grid gap-2 font-medium">{t("admin.messageWording.language")}
            <select data-testid="wording-language" className="form-control w-full min-w-0 rounded-lg border px-3 py-3" value={language} onChange={(event) => { const next = event.target.value as MessageTemplateLanguage; ask([MARK], () => setLanguage(next)); }}>
              {LANGUAGES.map((candidate) => <option key={candidate} value={candidate}>{new Intl.DisplayNames([candidate], { type: "language" }).of(candidate) ?? candidate}</option>)}
            </select>
          </label>
        </div>
        <p data-testid="wording-state" data-own={wording.own ? "true" : "false"}>
          {t(wording.own ? "admin.messageWording.usesOwn" : "admin.messageWording.usesShipped")}
        </p>
        <div className="grid gap-1">
          <p className="font-medium">{t("admin.messageWording.placeholders")}</p>
          <ul data-testid="wording-placeholders" className="flex flex-wrap gap-2">
            {template.placeholders.map((placeholder) => <li key={placeholder} data-required={template.requiredPlaceholders.includes(placeholder) ? "true" : "false"} className="rounded border px-2 py-1 font-mono text-sm">
              {`{${placeholder}}`}{template.requiredPlaceholders.includes(placeholder) && ` ${t("admin.messageWording.required")}`}
            </li>)}
          </ul>
        </div>
        <TextField data-testid="wording-subject" maxLength={200} label={t("admin.messageWording.subject")} value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} />
        <label className="grid gap-2 font-medium">{t("admin.messageWording.body")}
          <textarea data-testid="wording-body" rows={7} maxLength={10000} className="form-control w-full min-w-0 rounded-lg border px-3 py-3 font-mono text-sm" value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
        </label>
        <div className="flex flex-wrap gap-3">
          <Button data-testid="wording-preview" variant="secondary" disabled={pending} type="button" onClick={showPreview}>{t("admin.messageWording.preview")}</Button>
          <Button data-testid="wording-save" variant="primary" disabled={pending} type="button" onClick={() => write("save")}>{t("admin.messageWording.save")}</Button>
          <Button data-testid="wording-reset" variant="secondary" disabled={pending || !wording.own} type="button" onClick={() => write("reset")}>{t("admin.messageWording.reset")}</Button>
        </div>
        {preview && <div data-testid="wording-preview-result" className="grid gap-2 rounded-xl border p-4">
          <h2 className="text-lg font-semibold">{t("admin.messageWording.previewTitle")}</h2>
          <p data-testid="wording-preview-subject" className="font-medium [overflow-wrap:anywhere]">{preview.subject}</p>
          <p data-testid="wording-preview-body" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{preview.body}</p>
        </div>}
      </>}
    {retry && <Modal labelledBy="admin-reauthentication-title" closed={() => {
      proofContinuation.cancel();
      setPending(false);
      setRetry(undefined);
      setReauthenticationFailure(undefined);
    }}>
      <form className="grid gap-4" onSubmit={(event) => void reauthenticate(event)}>
        <h2 id="admin-reauthentication-title" className="text-2xl font-bold">{t("accountSecurity.reauthenticateTitle")}</h2>
        <p>{t("accountSecurity.reauthenticate")}</p>
        {reauthenticationFailure && <Alert testId="admin-reauthentication-failure">{reauthenticationFailure}</Alert>}
        <TextField data-testid="admin-reauthentication-password" id="admin-reauthentication-password" name="admin-reauthentication-password" type="password" autoComplete="current-password" required label={t("auth.password")} />
        <ReauthenticationCode />
        <Button data-testid="admin-reauthentication-submit" variant="primary" disabled={pending} type="submit">{t("accountSecurity.continue")}</Button>
      </form>
    </Modal>}
  </section>;
}
