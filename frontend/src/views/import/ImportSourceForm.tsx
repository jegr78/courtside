import { useEffect, useId, useState, type ChangeEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { api, type CanonicalField, type ImportSource, type ImportSourceRequest, type MembershipType } from "../../api/client";
import { EncodingUnreadableHereError, NotUtf8Error, looksLikeHeader, readCsvColumn, readCsvHeader, readCsvPosition, readCsvRows, suggestSeparator } from "../../import/read-csv";
import { Button } from "../../components/Button";
import { TextField } from "../../components/TextField";
import { FileInput } from "../../components/FileInput";
import { differs } from "../../unsaved/differs";
import { importSourceMark } from "./importSourceMark";
import { SaveBar } from "../../unsaved/SaveBar";

const FIELDS: CanonicalField[] = [
  "EXTERNAL_ID", "FIRST_NAME", "LAST_NAME", "EMAIL", "MEMBERSHIP_TYPE", "BIRTH_DATE"
];
// A record is identified by its external id and a birth date only chooses a band, so neither is owned.
const OWNABLE = FIELDS.filter((field) => field !== "EXTERNAL_ID" && field !== "BIRTH_DATE");
// No membership type id ever takes this value, so a category holding it is left out, not mapped.
const NOT_IN_ROSTER = "not-in-roster";
const KEY_LENGTH = 40;
const NAME_LENGTH = 80;

type Mapping = Partial<Record<CanonicalField, string>>;
interface Band { fromAge: string; membershipTypeId: string }
type Bands = Record<string, Band[]>;

function bandsOf(source: ImportSource | undefined): Bands {
  return Object.fromEntries(Object.entries(source?.ageBands ?? {}).map(([value, bands]) =>
    [value, bands.map((band) => ({ fromAge: String(band.fromAge), membershipTypeId: band.membershipTypeId }))]));
}

// Only a value mapped to a type can be split, because that type is the fallback for a row without a date.
function splitsOf(bands: Bands, categories: Record<string, string>) {
  return Object.fromEntries(Object.entries(bands)
    .filter(([value, listed]) => listed.length > 0 && categories[value] && categories[value] !== NOT_IN_ROSTER)
    .map(([value, listed]) => [value, listed.map((band) =>
      ({ fromAge: Number(band.fromAge), membershipTypeId: band.membershipTypeId }))
      .sort((left, right) => left.fromAge - right.fromAge)]));
}
type ColumnMode = "HEADER" | "POSITION";
type Positions = Partial<Record<CanonicalField, string>>;

function positionsOf(source: ImportSource | undefined): Positions {
  const positions: Positions = {};
  (source?.positions ?? []).forEach(({ position, field }) => { positions[field] = String(position); });
  return positions;
}

const countOf = (source: ImportSource | undefined) =>
  typeof source?.columnCount === "number" ? String(source.columnCount) : "";

function positionList(positions: Positions) {
  return FIELDS.filter((field) => positions[field])
    .map((field) => ({ position: Number(positions[field]), field }))
    .sort((left, right) => left.position - right.position);
}

function mappingOf(source: ImportSource | undefined): Mapping {
  const mapping: Mapping = {};
  Object.entries(source?.columns ?? {}).forEach(([column, field]) => { mapping[field] = column; });
  return mapping;
}

// What the server last confirmed, in the shape the form would send, so the two are comparable at
// all — and what the form starts as, so an untouched source cannot read as changed because the
// two sides spell a default differently. Deliberately unannotated: the generated request type
// carries its fields as optional, and only the inferred one is usable as an initial state.
function described(source: ImportSource | undefined) {
  return {
    sourceKey: source?.sourceKey ?? "",
    displayName: source?.displayName ?? "",
    separator: source?.separator ?? ",",
    encoding: source?.encoding ?? "UTF-8",
    ...layoutOf(source?.columnMode ?? "HEADER", source?.columns ?? {}, positionsOf(source),
      countOf(source)),
    membershipTypes: source?.membershipTypes ?? {},
    leftOutCategories: [...(source?.leftOutCategories ?? [])].sort(),
    ageBands: splitsOf(bandsOf(source), choicesOf(source)),
    defaultMembershipTypeId: source?.defaultMembershipTypeId ?? "",
    ownedFields: OWNABLE.filter((field) => (source?.ownedFields ?? []).includes(field)),
    removalWarningPercent: source?.removalWarningPercent ?? 10
  };
}

// Only the side of the layout the mode reads is sent, because the server refuses the other one.
function layoutOf(mode: ColumnMode, columns: Record<string, CanonicalField>, positions: Positions, columnCount: string) {
  return mode === "POSITION"
    ? { columnMode: mode, positions: positionList(positions), columnCount: Number(columnCount) }
    : { columnMode: mode, columns };
}

// A category left unassigned is absent from the request, so it has to be absent from the
// comparison too — otherwise one arriving from the server would mark the source unsaved for good.
function assigned(categories: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(categories ?? {})
    .filter(([, typeId]) => typeId && typeId !== NOT_IN_ROSTER));
}

function leftOut(categories: Record<string, string>): string[] {
  return Object.entries(categories).filter(([, choice]) => choice === NOT_IN_ROSTER)
    .map(([value]) => value).sort();
}

function choicesOf(source: ImportSource | undefined): Record<string, string> {
  return {
    ...source?.membershipTypes,
    ...Object.fromEntries((source?.leftOutCategories ?? []).map((value) => [value, NOT_IN_ROSTER]))
  };
}

// Without a prototype, because a column a club named __proto__ would otherwise reach the inherited
// setter and disappear from the mapping instead of becoming a key of its own.
function columnsOf(mapping: Mapping): Record<string, CanonicalField> {
  const columns = Object.create(null) as Record<string, CanonicalField>;
  FIELDS.forEach((field) => {
    const column = mapping[field];
    if (column) columns[column] = field;
  });
  return columns;
}


export function ImportSourceForm({ source, types, disabled, save }: {
  source: ImportSource | undefined;
  types: MembershipType[];
  disabled: boolean;
  save: (request: ImportSourceRequest) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const group = useId();
  const confirmed = described(source);
  const [chosen, setChosen] = useState<File>();
  const [headers, setHeaders] = useState<string[]>([]);
  const [readValues, setReadValues] = useState<string[]>([]);
  const [sourceKey, setSourceKey] = useState(confirmed.sourceKey);
  const [displayName, setDisplayName] = useState(confirmed.displayName);
  const [mapping, setMapping] = useState<Mapping>(mappingOf(source));
  const [categories, setCategories] = useState<Record<string, string>>(choicesOf(source));
  const [bands, setBands] = useState<Bands>(bandsOf(source));
  const [defaultType, setDefaultType] = useState(confirmed.defaultMembershipTypeId);
  const [owned, setOwned] = useState<CanonicalField[]>(confirmed.ownedFields);
  const [threshold, setThreshold] = useState(String(confirmed.removalWarningPercent));
  const [separator, setSeparator] = useState(confirmed.separator);
  const [encoding, setEncoding] = useState(confirmed.encoding);
  const [encodings, setEncodings] = useState<string[]>([]);
  const [unreadableHere, setUnreadableHere] = useState(false);
  const [asksEncoding, setAsksEncoding] = useState(false);
  const [mode, setMode] = useState<ColumnMode>(source?.columnMode ?? "HEADER");
  const [positions, setPositions] = useState<Positions>(positionsOf(source));
  const [columnCount, setColumnCount] = useState(countOf(source));
  const [sample, setSample] = useState<string[][]>([]);
  const [confirmingMode, setConfirmingMode] = useState(false);

  // A type that went inactive after it was chosen stays on its own list and says so: withholding it
  // would clear the club's own choice the next time anybody saves this form.
  function typeOptions(chosen: string) {
    return types.filter((type) => type.active || type.id === chosen)
      .map((type) => <option key={type.id} value={type.id}>
        {type.active ? type.name : t("admin.import.retiredType", { name: type.name })}
      </option>);
  }

  const categoryColumn = mode === "POSITION" ? positions.MEMBERSHIP_TYPE : mapping.MEMBERSHIP_TYPE;
  const birthDateMapped = mode === "POSITION" ? Boolean(positions.BIRTH_DATE) : Boolean(mapping.BIRTH_DATE);
  const knownValues = [...new Set([...Object.keys(categories), ...readValues])];
  const mapped = new Set(Object.values(mapping).filter(Boolean));
  const unmapped = headers.filter((header) => !mapped.has(header));

  useEffect(() => {
    void api.supportedEncodings().then(setEncodings).catch(() => setEncodings([]));
  }, []);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setChosen(file);
    setAsksEncoding(false);
    try {
      await readWith(encoding, file, await separatorFor(file, encoding));
    } catch (failure) {
      if (failure instanceof EncodingUnreadableHereError) return showUnreadableHere();
      if (!(failure instanceof NotUtf8Error)) throw failure;
      setAsksEncoding(true);
      const legacy = "windows-1252";
      await readWith(legacy, file, await separatorFor(file, legacy));
    }
  }

  // A source that has already been described carries the club's answer; only a new one is guessed at.
  async function separatorFor(file: File, chosenEncoding: string) {
    return source ? separator : suggestSeparator(file, chosenEncoding);
  }

  async function readWith(chosenEncoding: string, file = chosen, chosenSeparator = separator) {
    setEncoding(chosenEncoding);
    setSeparator(chosenSeparator);
    setUnreadableHere(false);
    if (!file) return;
    try {
      setHeaders(await readCsvHeader(file, chosenEncoding, chosenSeparator));
      const rows = await readCsvRows(file, chosenEncoding, chosenSeparator);
      setSample(rows);
      setColumnCount((current) => current || (rows[0] ? String(rows[0].length) : ""));
      await readCategories(mode, categoryColumn, file, chosenEncoding, chosenSeparator);
    } catch (failure) {
      if (!(failure instanceof EncodingUnreadableHereError)) throw failure;
      showUnreadableHere();
    }
  }

  function showUnreadableHere() {
    setUnreadableHere(true);
    setHeaders([]);
    setReadValues([]);
    setSample([]);
  }

  async function mapField(field: CanonicalField, column: string) {
    setMapping((current) => ({ ...current, [field]: column }));
    if (field === "MEMBERSHIP_TYPE") await readCategories("HEADER", column);
  }

  async function placeField(field: CanonicalField, position: string) {
    setPositions((current) => ({ ...current, [field]: position }));
    if (field === "MEMBERSHIP_TYPE") await readCategories("POSITION", position);
  }

  async function changeMode(next: ColumnMode) {
    setMode(next);
    await readCategories(next, next === "POSITION" ? positions.MEMBERSHIP_TYPE : mapping.MEMBERSHIP_TYPE);
  }

  async function readCategories(readBy: ColumnMode, column: string | undefined, file = chosen,
                                chosenEncoding = encoding, chosenSeparator = separator) {
    if (!file || !column || (file === chosen && chosenEncoding === encoding && unreadableHere)) {
      setReadValues([]);
      return;
    }
    setReadValues(readBy === "POSITION"
      ? await readCsvPosition(file, Number(column), chosenEncoding, chosenSeparator)
      : await readCsvColumn(file, column, chosenEncoding, chosenSeparator));
  }

  function requested(): ImportSourceRequest {
    return {
      sourceKey,
      displayName,
      separator,
      encoding,
      ...layoutOf(mode, columnsOf(mapping), positions, columnCount),
      membershipTypes: assigned(categories),
      leftOutCategories: leftOut(categories),
      ageBands: splitsOf(bands, categories),
      defaultMembershipTypeId: defaultType,
      // In the canonical order rather than the order they were ticked, so a field taken back and
      // given again leaves the same request rather than a reordered one.
      ownedFields: OWNABLE.filter((field) => owned.includes(field)),
      removalWarningPercent: Number(threshold)
    };
  }

  // A stored source read the other way changes what every column of the next snapshot means.
  function submit() {
    if (source && mode !== confirmed.columnMode) {
      setConfirmingMode(true);
      return;
    }
    void save(requested());
  }

  function confirmModeChange() {
    setConfirmingMode(false);
    void save({ ...requested(), confirmColumnModeChange: true });
  }

  function discard() {
    setSourceKey(confirmed.sourceKey);
    setDisplayName(confirmed.displayName);
    setMapping(mappingOf(source));
    setCategories(choicesOf(source));
    setBands(bandsOf(source));
    setDefaultType(confirmed.defaultMembershipTypeId);
    setOwned(confirmed.ownedFields);
    setThreshold(String(confirmed.removalWarningPercent));
    setSeparator(confirmed.separator);
    setEncoding(confirmed.encoding);
    setMode(confirmed.columnMode);
    setPositions(positionsOf(source));
    setColumnCount(countOf(source));
    setConfirmingMode(false);
  }

  const mark = importSourceMark(source);
  // Assigned on both sides: an unassigned category is dropped from the request, so comparing it
  // against one the server still holds would mark a source unsaved with nothing to save.
  const unsaved = differs(requested(), { ...confirmed, membershipTypes: assigned(confirmed.membershipTypes) });

  // The column choices come from the club's own file, which is why it is read here and never sent.
  return <section className="grid gap-4 rounded-xl border p-4">
    <h2 className="text-2xl font-bold">{t("admin.import.source")}</h2>

    <div className="grid gap-3 md:grid-cols-2">
      <TextField data-testid="source-key" disabled={disabled} maxLength={KEY_LENGTH} label={t("admin.import.sourceKey")} value={sourceKey} onChange={(event) => setSourceKey(event.target.value)} />
      <TextField data-testid="source-name" disabled={disabled} maxLength={NAME_LENGTH} label={t("admin.import.sourceName")} value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
    </div>

    <div className="grid gap-2">
      <label className="font-semibold" htmlFor={`${group}-file`}>{t("admin.import.file")}</label>
      <FileInput data-testid="source-file" id={`${group}-file`} file={chosen} accept=".csv,.txt,text/csv,text/plain" disabled={disabled} onChange={(event) => void chooseFile(event)} />
      <p className="text-sm">{t("admin.import.fileStaysHere")}</p>
      <label className="font-semibold" htmlFor={`${group}-separator`}>{t("admin.import.separator")}</label>
      <input data-testid="source-separator" id={`${group}-separator`} className="form-control rounded-lg border px-3 py-3" maxLength={1} disabled={disabled} value={separator} onChange={(event) => void readWith(encoding, chosen, event.target.value)} />
      <p className="text-sm">{t("admin.import.separatorHint")}</p>
      {asksEncoding && <p data-testid="source-not-utf8">{t("admin.import.notUtf8")}</p>}
      <label className="font-semibold" htmlFor={`${group}-encoding`}>{t("admin.import.encoding")}</label>
      <input data-testid="source-encoding" id={`${group}-encoding`} list={`${group}-encodings`} className="form-control rounded-lg border px-3 py-3" disabled={disabled} value={encoding} onChange={(event) => void readWith(event.target.value)} />
      <datalist id={`${group}-encodings`}>
        {encodings.map((name) => <option key={name} value={name} />)}
      </datalist>
      <p className="text-sm">{t("admin.import.encodingHint")}</p>
      {unreadableHere && <p data-testid="source-encoding-unreadable">{t("admin.import.encodingUnreadableHere")}</p>}
    </div>

    <fieldset className="grid gap-2">
      <legend className="font-semibold">{t("admin.import.columnMode")}</legend>
      {(["HEADER", "POSITION"] as ColumnMode[]).map((option) => <label key={option} className="flex items-center gap-2">
        <input data-testid={`column-mode-${option}`} type="radio" name={`${group}-mode`} disabled={disabled}
               checked={mode === option} onChange={() => void changeMode(option)} />
        {t(`admin.import.columnMode${option}`)}
      </label>)}
      <p className="text-sm">{t(`admin.import.columnModeHint${mode}`)}</p>
    </fieldset>

    {mode === "HEADER" ? <div className="grid gap-3">
      <h3 className="text-lg font-semibold">{t("admin.import.columns")}</h3>
      {FIELDS.map((field) => <div key={field} className="grid gap-1">
        <label className="font-semibold" htmlFor={`${group}-column-${field}`}>{t(`admin.import.field.${field}`)}</label>
        <select data-testid={`column-${field}`} id={`${group}-column-${field}`} className="w-full min-w-0 rounded-md border p-2" disabled={disabled} value={mapping[field] ?? ""} onChange={(event) => void mapField(field, event.target.value)}>
          <option value="">{t("admin.import.noColumn")}</option>
          {[...new Set([...headers, mapping[field] ?? ""])].filter(Boolean).map((header) =>
            <option key={header} value={header}>{header}</option>)}
        </select>
      </div>)}
      {unmapped.length > 0 && <p data-testid="unmapped-columns" className="text-sm">
        {t("admin.import.unmapped", { columns: unmapped.join(", ") })}
      </p>}
    </div> : <div className="grid gap-3">
      <h3 className="text-lg font-semibold">{t("admin.import.positions")}</h3>
      {sample.length > 0 && <div className="overflow-x-auto">
        {looksLikeHeader(sample) && <p data-testid="sample-header-row" className="font-semibold">{t("admin.import.sampleHeaderRow")}</p>}
        <table data-testid="column-sample" className="min-w-full text-sm">
          <thead><tr>{Array.from({ length: Math.max(...sample.map((row) => row.length)) }, (_, index) =>
            <th key={index} data-testid={`sample-column-${index + 1}`} scope="col" className="border px-2 py-1">{index + 1}</th>)}</tr></thead>
          <tbody>{sample.map((row, rowIndex) => <tr key={rowIndex} data-testid={`sample-row-${rowIndex + 1}`}
              data-header-like={rowIndex === 0 && looksLikeHeader(sample) ? "true" : undefined}>
            {row.map((cell, cellIndex) => <td key={cellIndex} className="border px-2 py-1">{cell}</td>)}
          </tr>)}</tbody>
        </table>
      </div>}
      {unreadableHere && <p data-testid="column-count-by-hand" className="text-sm">{t("admin.import.columnCountByHand")}</p>}
      <TextField data-testid="source-column-count" disabled={disabled} type="number" min={1} max={200}
                 label={t("admin.import.columnCount")} value={columnCount} onChange={(event) => setColumnCount(event.target.value)} />
      {FIELDS.map((field) => <div key={field} className="grid gap-1">
        <label className="font-semibold" htmlFor={`${group}-position-${field}`}>{t(`admin.import.field.${field}`)}</label>
        <select data-testid={`position-${field}`} id={`${group}-position-${field}`} className="rounded-md border p-2" disabled={disabled}
                value={positions[field] ?? ""} onChange={(event) => void placeField(field, event.target.value)}>
          <option value="">{t("admin.import.noColumn")}</option>
          {Array.from({ length: Number(columnCount) || 0 }, (_, index) => String(index + 1)).map((position) =>
            <option key={position} value={position}>{t("admin.import.columnNumber", { position })}</option>)}
        </select>
      </div>)}
    </div>}

    {categoryColumn && knownValues.length > 0 && <div className="grid gap-3">
      <h3 className="text-lg font-semibold">{t("admin.import.categories")}</h3>
      {knownValues.map((value) => <div key={value} className="grid gap-1">
        <label className="font-semibold" htmlFor={`${group}-category-${value}`}>{value}</label>
        <select data-testid={`category-${value}`} id={`${group}-category-${value}`} className="w-full min-w-0 rounded-md border p-2" disabled={disabled} value={categories[value] ?? ""} onChange={(event) => setCategories({ ...categories, [value]: event.target.value })}>
          <option value="">{t("admin.import.undecided")}</option>
          {typeOptions(categories[value] ?? "")}
          <option value={NOT_IN_ROSTER}>{t("admin.import.notInRoster")}</option>
        </select>
        {categories[value] && categories[value] !== NOT_IN_ROSTER && <AgeBands value={value} bands={bands[value] ?? []}
          disabled={disabled} typeOptions={typeOptions} birthDateMapped={birthDateMapped}
          changed={(listed) => setBands({ ...bands, [value]: listed })} />}
      </div>)}
    </div>}

    <div className="grid gap-1">
      <label className="font-semibold" htmlFor={`${group}-default-type`}>{t("admin.import.defaultType")}</label>
      <select data-testid="source-default-type" id={`${group}-default-type`} className="w-full min-w-0 rounded-md border p-2" disabled={disabled} value={defaultType} onChange={(event) => setDefaultType(event.target.value)}>
        <option value="">{t("admin.import.noType")}</option>
        {typeOptions(defaultType)}
      </select>
    </div>

    <fieldset className="grid gap-2">
      <legend className="font-semibold">{t("admin.import.ownedFields")}</legend>
      <p className="text-sm">{t("admin.import.ownedFieldsHint")}</p>
      {OWNABLE.map((field) => <label key={field} className="flex items-center gap-2">
        <input data-testid={`owned-${field}`} type="checkbox" disabled={disabled} checked={owned.includes(field)} onChange={(event) => setOwned(event.target.checked
          ? [...owned, field]
          : owned.filter((held) => held !== field))} />
        {t(`admin.import.field.${field}`)}
      </label>)}
    </fieldset>

    <TextField data-testid="source-threshold" disabled={disabled} type="number" min={0} max={100} label={t("admin.import.removalWarning")} value={threshold} onChange={(event) => setThreshold(event.target.value)} />

    {confirmingMode && <div data-testid="column-mode-confirmation" role="alertdialog" aria-labelledby={`${group}-mode-change`} className="grid gap-3 rounded-xl border p-4">
      <h3 id={`${group}-mode-change`} className="text-lg font-semibold">{t("admin.import.columnModeChangeTitle")}</h3>
      <p>{t(`admin.import.columnModeChange${mode}`)}</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" type="button" data-testid="confirm-column-mode-change" disabled={disabled} onClick={confirmModeChange}>
          {t("admin.import.columnModeChangeConfirm")}</Button>
        <Button variant="secondary" type="button" data-testid="cancel-column-mode-change" onClick={() => setConfirmingMode(false)}>
          {t("admin.import.columnModeChangeCancel")}</Button>
      </div>
    </div>}

    <SaveBar id={mark} subject={source?.displayName ?? t("admin.import.newSource")} saveTestId="save-source"
             unsaved={unsaved} pending={disabled} save={submit} discard={discard} />
  </section>;
}

function AgeBands({ value, bands, disabled, typeOptions, birthDateMapped, changed }: {
  value: string;
  bands: Band[];
  disabled: boolean;
  typeOptions: (chosen: string) => ReactNode;
  birthDateMapped: boolean;
  changed: (bands: Band[]) => void;
}) {
  const { t } = useTranslation();
  const group = useId();
  const split = bands.length > 0;
  const replace = (index: number, band: Band) => changed(bands.map((held, at) => at === index ? band : held));
  return <div data-testid={`age-bands-${value}`} className="grid gap-2 border-l-2 pl-3">
    <label className="flex items-center gap-2 text-sm">
      <input data-testid={`split-by-age-${value}`} type="checkbox" disabled={disabled} checked={split}
        onChange={(event) => changed(event.target.checked ? [{ fromAge: "0", membershipTypeId: "" }] : [])} />
      {t("admin.import.splitByAge")}
    </label>
    {split && <>
      <p className="text-muted text-sm">{t(birthDateMapped ? "admin.import.splitByAgeHint" : "admin.import.splitByAgeNoColumn")}</p>
      {bands.map((band, index) => <div key={index} data-testid={`age-band-${value}-${index}`} className="flex flex-wrap items-end gap-2">
        <TextField data-testid={`age-band-from-${value}-${index}`} id={`${group}-from-${index}`} type="number" min={0} max={150}
          className="max-w-24" disabled={disabled || index === 0} label={t("admin.import.fromAge")} value={band.fromAge}
          onChange={(event) => replace(index, { ...band, fromAge: event.target.value })} />
        <label className="grid min-w-0 gap-1 font-semibold">
          {t("admin.import.bandType")}
          <select data-testid={`age-band-type-${value}-${index}`} className="min-w-0 rounded-md border p-2" disabled={disabled}
            value={band.membershipTypeId} onChange={(event) => replace(index, { ...band, membershipTypeId: event.target.value })}>
            <option value="">{t("admin.import.undecided")}</option>
            {typeOptions(band.membershipTypeId)}
          </select>
        </label>
        {index > 0 && <Button variant="secondary" type="button" data-testid={`age-band-remove-${value}-${index}`} disabled={disabled}
          onClick={() => changed(bands.filter((_, at) => at !== index))}>{t("admin.import.removeBand")}</Button>}
      </div>)}
      <Button variant="secondary" type="button" data-testid={`age-band-add-${value}`} className="justify-self-start" disabled={disabled}
        onClick={() => changed([...bands, { fromAge: "", membershipTypeId: "" }])}>{t("admin.import.addBand")}</Button>
    </>}
  </div>;
}
