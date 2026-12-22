import { LoadingStatus } from "../components/LoadingGroup";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api, type MembershipType, type RuleSet } from "../api/client";
import { useReportedFailure } from "../failures/useReportedFailure";
import { Alert } from "../components/Alert";
import { LoadFailure } from "../components/LoadFailure";
import { useRetry } from "../failures/useRetry";
import { Button } from "../components/Button";
import { SuccessFeedback } from "../components/SuccessFeedback";
import { TextField } from "../components/TextField";
import { formString } from "../forms/formString";
import { differs } from "../unsaved/differs";
import { SaveBar } from "../unsaved/SaveBar";
import { saveInTurn } from "../unsaved/saveInTurn";
import { useUnsavedForm } from "../unsaved/useUnsavedForm";

const NAME_LENGTH = 60;
const HOLDER_PAGE = 200;

interface Holders {
  count: number;
  more: boolean;
}

type TypeEdit = { name: string; ruleSetId: string; grantsAccount: boolean };

function stored(type: MembershipType): TypeEdit {
  return { name: type.name, ruleSetId: type.ruleSetId ?? "", grantsAccount: type.grantsAccount };
}

export function AdminMembershipTypesView() {
  const newType = useUnsavedForm("membership-type:new");
  const { t } = useTranslation();
  const { message: error, report, clear } = useReportedFailure();
  const [types, setTypes] = useState<MembershipType[]>();
  const [ruleSets, setRuleSets] = useState<RuleSet[]>([]);
  const [holders, setHolders] = useState<Record<string, Holders>>({});
  const [success, setSuccess] = useState<string>();
  const [pending, setPending] = useState(false);
  const [edits, setEdits] = useState<Record<string, TypeEdit>>({});
  const [loadAttempt, retryLoad] = useRetry();

  const reportError = useCallback((failure: unknown) => {
    setSuccess(undefined);
    report(failure);
  }, [report]);

  const countHolders = useCallback(async (membershipTypes: MembershipType[]) => {
    const counted = await Promise.all(membershipTypes.map(async (type) => {
      const page = await api.roster({ limit: HOLDER_PAGE, membershipTypeId: type.id });
      return [type.id, { count: page.entries.length, more: Boolean(page.nextCursor) }] as const;
    }));
    setHolders((current) => ({ ...current, ...Object.fromEntries(counted) }));
  }, []);

  useEffect(() => {
    void Promise.all([api.membershipTypes(), api.ruleSets()])
      .then(async ([membershipTypes, sets]) => {
        setTypes(membershipTypes);
        setRuleSets(sets);
        await countHolders(membershipTypes);
      })
      .catch(reportError);
  }, [countHolders, loadAttempt, reportError]);

  async function mutate(change: () => Promise<MembershipType>, added = false): Promise<boolean> {
    if (pending) return false;
    setPending(true);
    try {
      const changed = await change();
      if (added) setHolders((current) => ({ ...current, [changed.id]: { count: 0, more: false } }));
      setTypes((current) => {
        const known = current ?? [];
        return known.some((type) => type.id === changed.id)
          ? known.map((type) => type.id === changed.id ? changed : type)
          : [...known, changed];
      });
      clear();
      setSuccess(t("admin.membershipTypes.saved"));
      return true;
    } catch (failure) {
      reportError(failure);
      return false;
    } finally {
      setPending(false);
    }
  }

  function replace(changed: MembershipType) {
    setTypes((current) => current?.map((type) => type.id === changed.id ? changed : type));
  }

  function edit(type: MembershipType, changed: Partial<TypeEdit>) {
    setEdits((current) => ({ ...current, [type.id]: { ...(current[type.id] ?? stored(type)), ...changed } }));
  }

  const edited = (types ?? []).filter((type) => type.id in edits && differs(edits[type.id], stored(type)));

  async function saveTypes() {
    if (pending) return;
    setPending(true);
    clear();
    setSuccess(undefined);
    try {
      await saveInTurn(edited.map((type) => ({
        subject: type.name,
        run: async () => {
          const { name, ruleSetId, grantsAccount } = edits[type.id];
          replace(await api.changeMembershipType(type.id, { name, ruleSetId: ruleSetId || null, grantsAccount }));
          setEdits((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== type.id)));
        }
      })));
      setSuccess(t("admin.membershipTypes.saved"));
    } catch (failure) {
      reportError(failure);
    } finally {
      setPending(false);
    }
  }

  async function toggleType(type: MembershipType) {
    await mutate(() => api.setMembershipTypeActive(type.id, !type.active));
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const formElement = event.currentTarget;
    const created = await mutate(() => api.createMembershipType({
      name: formString(form, "name"),
      ruleSetId: formString(form, "ruleSetId") || null,
      grantsAccount: form.get("grantsAccount") === "on"
    }), true);
    if (created) formElement.reset();
  }

  return <section data-testid="admin-membership-types-view" className="surface-panel grid gap-8 rounded-2xl border p-6 shadow-[0_20px_50px_var(--cs-shadow)] [&>*]:max-w-5xl sm:p-8">
    <h1 className="text-3xl font-bold">{t("admin.membershipTypes.title")}</h1>
    {!types
      ? (error ? <LoadFailure message={error} retry={() => { clear(); retryLoad(); }} /> : <LoadingStatus />)
      : <>
        {error && <Alert>{error}</Alert>}
        {success && <SuccessFeedback testId="admin-save-success">{success}</SuccessFeedback>}
        <section className="grid gap-4">
          <div className="text-muted grid gap-1 text-sm">
            <p data-testid="membership-types-grants-account-note">{t("admin.membershipTypes.grantsAccountNote")}</p>
            <p data-testid="membership-types-retire-note">{t("admin.membershipTypes.retireNote")}</p>
          </div>
          {types.length === 0
            ? <p data-testid="membership-types-empty">{t("admin.membershipTypes.empty")}</p>
            : <table role="table" className="block w-full text-left xl:table xl:table-fixed">
              <colgroup>
                <col className="xl:w-[31%]" />
                <col className="xl:w-[35%]" />
                <col className="xl:w-[9%]" />
                <col className="xl:w-[10%]" />
                <col className="xl:w-[15%]" />
              </colgroup>
              <thead role="rowgroup" className="sr-only xl:not-sr-only">
                <tr role="row">
                  <th role="columnheader" scope="col" className="p-2">{t("admin.membershipTypes.name")}</th>
                  <th role="columnheader" scope="col" className="p-2">{t("admin.membershipTypes.ruleSet")}</th>
                  <th role="columnheader" scope="col" className="p-2">{t("admin.membershipTypes.grantsAccountColumn")}</th>
                  <th role="columnheader" scope="col" className="p-2">{t("admin.membershipTypes.members")}</th>
                  <th role="columnheader" scope="col" className="p-2"><span className="sr-only">{t("admin.membershipTypes.actions")}</span></th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="grid gap-3 xl:table-row-group">
                {types.map((type) => <MembershipTypeRow
                  key={type.id}
                  type={type}
                  ruleSets={ruleSets}
                  holders={holders[type.id]}
                  disabled={pending}
                  value={edits[type.id] ?? stored(type)}
                  changed={(changed) => edit(type, changed)}
                  toggle={() => toggleType(type)}
                />)}
              </tbody>
            </table>}
        </section>
        <form noValidate {...newType.form} onSubmit={(event) => void create(event)} className="grid gap-3 rounded-xl border p-4">
          <h2 className="text-2xl font-bold">{t("admin.membershipTypes.newType")}</h2>
          <div className="grid gap-3 md:grid-cols-2">
            <TextField data-testid="new-membership-type-name" disabled={pending} name="name" maxLength={NAME_LENGTH} label={t("admin.membershipTypes.name")} />
            <label className="grid gap-2 font-medium">
              {t("admin.membershipTypes.ruleSet")}
              <select data-testid="new-membership-type-rule-set" disabled={pending} name="ruleSetId" className="form-control w-full min-w-0 rounded-lg border px-3 py-3" defaultValue="">
                <option value="">{t("admin.membershipTypes.noRuleSet")}</option>
                {ruleSets.map((set) => <option key={set.id} value={set.id}>{set.name}</option>)}
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 font-medium">
            <input data-testid="new-membership-type-grants-account" disabled={pending} name="grantsAccount" type="checkbox" className="size-5" />
            {t("admin.membershipTypes.grantsAccount")}
          </label>
          <Button variant="primary" data-testid="create-membership-type" disabled={pending} className="justify-self-start" type="submit">{t("admin.create")}</Button>
        </form>
        <SaveBar id="membership-types" subject={t("admin.membershipTypes.title")} saveTestId="save-membership-types"
                 unsaved={edited.length > 0} pending={pending} save={() => void saveTypes()} discard={() => setEdits({})} />
      </>}
  </section>;
}

function holderCount(holders: Holders): string {
  return holders.more ? `${holders.count}+` : String(holders.count);
}

function MembershipTypeRow({ type, ruleSets, holders, disabled, value, changed, toggle }: {
  type: MembershipType;
  ruleSets: RuleSet[];
  holders: Holders | undefined;
  disabled: boolean;
  value: TypeEdit;
  changed: (changed: Partial<TypeEdit>) => void;
  toggle: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const { name, ruleSetId, grantsAccount } = value;
  const cell = "grid min-w-0 gap-1 sm:grid-cols-[minmax(0,8rem)_minmax(0,1fr)] sm:items-center sm:gap-3 xl:table-cell xl:border-t xl:p-2 xl:align-middle";
  const label = "font-medium xl:hidden";

  return <tr role="row" data-testid={`membership-type-${type.id}`} className="grid gap-2 rounded-xl border p-4 xl:table-row xl:rounded-none xl:border-0 xl:bg-transparent xl:p-0">
    <th role="rowheader" scope="row" className={`${cell} font-normal`}>
      <span aria-hidden="true" data-testid="membership-type-label-name" className={label}>{t("admin.membershipTypes.name")}</span>
      <span className="flex min-w-0 items-center gap-2 xl:flex-col xl:items-start xl:gap-1">
        <input data-testid={`membership-type-name-${type.id}`} aria-label={t("admin.membershipTypes.name")} disabled={disabled}
               maxLength={NAME_LENGTH} className="form-control w-0 min-w-0 flex-1 rounded-lg border px-3 py-1.5 font-semibold xl:w-full xl:flex-none"
               value={name} onChange={(event) => changed({ name: event.target.value })} />
        <span data-testid={`membership-type-state-${type.id}`} className={`w-min shrink-0 text-sm leading-tight xl:w-auto ${type.active ? "text-muted" : "font-semibold"}`}>
          {t(type.active ? "admin.membershipTypes.offered" : "admin.membershipTypes.retired")}
        </span>
      </span>
    </th>
    <td role="cell" className={cell}>
      <span aria-hidden="true" data-testid="membership-type-label-rule-set" className={label}>{t("admin.membershipTypes.ruleSet")}</span>
      <span className="flex min-w-0 items-center gap-3 xl:flex-col xl:items-start xl:gap-1">
        <select data-testid={`membership-type-rule-set-${type.id}`} aria-label={t("admin.membershipTypes.ruleSet")} disabled={disabled}
                className="form-control w-0 min-w-0 flex-1 rounded-lg border px-3 py-1.5 xl:w-full xl:flex-none" value={ruleSetId} onChange={(event) => changed({ ruleSetId: event.target.value })}>
          <option value="">{t("admin.membershipTypes.noRuleSet")}</option>
          {ruleSets.map((set) => <option key={set.id} value={set.id}>{set.name}</option>)}
        </select>
        {type.ruleSetId && <Link data-testid={`membership-type-rules-link-${type.id}`} className="inline-flex min-h-6 w-min shrink-0 items-center text-xs leading-tight underline xl:w-auto"
                                 to={`/admin/rule-sets?ruleSetId=${encodeURIComponent(type.ruleSetId)}#rule-set`}>
          {t("admin.membershipTypes.ruleSetLink")}
        </Link>}
      </span>
    </td>
    <td role="cell" className={cell}>
      <span aria-hidden="true" data-testid="membership-type-label-grants-account" className={label}>{t("admin.membershipTypes.grantsAccount")}</span>
      <input data-testid={`membership-type-grants-account-${type.id}`} aria-label={t("admin.membershipTypes.grantsAccount")} disabled={disabled}
             type="checkbox" className="size-5" checked={grantsAccount} onChange={(event) => changed({ grantsAccount: event.target.checked })} />
    </td>
    <td role="cell" className={cell}>
      <span aria-hidden="true" data-testid="membership-type-label-members" className={label}>{t("admin.membershipTypes.members")}</span>
      {holders
        ? <Link data-testid={`membership-type-holders-${type.id}`} className="font-semibold whitespace-nowrap underline" to={`/admin/roster?membershipTypeId=${type.id}`}
                aria-label={t("admin.membershipTypes.holders", { holders: holderCount(holders) })}>
          {holderCount(holders)}
        </Link>
        : <span data-testid={`membership-type-holders-${type.id}`} className="text-muted">
          <span aria-hidden="true">…</span><span className="sr-only">{t("status.loading")}</span>
        </span>}
    </td>
    <td role="cell" className="min-w-0 xl:border-t xl:p-2 xl:align-middle">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={type.active ? "destructive" : "primary"} data-testid={`toggle-membership-type-${type.id}`} disabled={disabled} type="button"
                className="px-3 py-1.5 text-sm" onClick={() => void toggle()}>{t(type.active ? "admin.deactivate" : "admin.activate")}</Button>
      </div>
    </td>
  </tr>;
}
