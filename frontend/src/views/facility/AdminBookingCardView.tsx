import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams } from "react-router-dom";
import { api, type BookingCard } from "../../api/client";
import { refusesField } from "../../api/problem-message";
import { useClubConfiguration } from "../../club/registry";
import { Button } from "../../components/Button";
import { ImpactPanel } from "../../components/ImpactPanel";
import { TextField } from "../../components/TextField";
import { minorAsDecimal, parseMinor } from "../../money";
import { differs } from "../../unsaved/differs";
import { SaveBar } from "../../unsaved/SaveBar";
import { CardPreview } from "./CardPreview";
import { AllowedRoleCheckboxes, BookingRules, Checkbox, CardColorField, AmountField, ManagingRoleCheckboxes, PlayerCounts } from "./cardControls";
import { useRetry } from "../../failures/useRetry";
import { FacilityPage } from "./FacilityPage";
import { useSaving } from "./useSaving";

const MARK = "booking-card";
const COURT_CLOSED = "44444444-4444-4444-4444-444444444444";

function arrivedFromCardCreation(state: unknown): boolean {
  return typeof state === "object" && state !== null && "cardCreated" in state
    && state.cardCreated === true;
}

export function AdminBookingCardView() {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const { cardId = "" } = useParams();
  const { club, error: clubError, load: loadClub } = useClubConfiguration();
  const [card, setCard] = useState<BookingCard>();
  const [missing, setMissing] = useState(false);
  const [confirmed, setConfirmed] = useState<BookingCard>();
  const [feeDraft, setFeeDraft] = useState<string>();
  const [priceDraft, setPriceDraft] = useState<string>();
  const { error, failure, success, pending, reportError, save, clear } = useSaving();
  const [loadAttempt, retryLoad] = useRetry();
  const [created, setCreated] = useState(() => arrivedFromCardCreation(location.state as unknown));
  const disabled = pending.has(MARK);
  const feeInvalid = feeDraft !== undefined && club !== undefined && parseMinor(feeDraft, club.currency) === undefined;
  const priceInvalid = card?.allowedRoles.includes("EXTERNAL") === true && priceDraft !== undefined && club !== undefined
    && parseMinor(priceDraft, club.currency) === undefined;

  useEffect(() => {
    void api.adminBookingCards()
      .then((cards) => {
        const found = cards.find((candidate) => candidate.id === cardId);
        setMissing(found === undefined);
        setCard(found);
        setConfirmed(found);
      })
      .catch(reportError);
  }, [cardId, loadAttempt, reportError]);

  function confirm(changed: BookingCard) {
    setCreated(false);
    setFeeDraft(undefined);
    setPriceDraft(undefined);
    setCard(changed);
    setConfirmed(changed);
  }

  function changeFee(text: string) {
    setFeeDraft(text);
    const minor = club && parseMinor(text, club.currency);
    if (card && minor !== undefined) setCard({ ...card, guestFeeMinor: minor });
  }

  function changePrice(text: string) {
    setPriceDraft(text);
    const minor = club && parseMinor(text, club.currency);
    if (card && minor !== undefined) setCard({ ...card, externalPriceMinor: minor });
  }

  function discard() {
    setFeeDraft(undefined);
    setPriceDraft(undefined);
    setCard(confirmed);
  }

  function saveCard() {
    if (!card || feeInvalid || priceInvalid) return Promise.resolve();
    setCreated(false);
    return save(MARK, async () => confirm(await api.changeAdminBookingCard(card.id, {
      label: card.label, color: card.color, allowedRoles: card.allowedRoles,
      managingRoles: card.managingRoles, allowedPlayerCounts: card.allowedPlayerCounts,
      countsAgainstLimits: card.countsAgainstLimits, guestAllowed: card.guestAllowed,
      showGenericOccupancy: card.showGenericOccupancy, grantsAccess: card.grantsAccess,
      signalsOccupancy: card.signalsOccupancy, holdsDoorsOpen: card.holdsDoorsOpen, guestFeeMinor: card.guestFeeMinor,
      externalPriceMinor: card.externalPriceMinor
    })));
  }

  // Taking a card out of service is not a save, so it answers for `active` and for nothing else
  // that somebody may still be editing on this page.
  function toggleActive() {
    if (!card) return Promise.resolve();
    setCreated(false);
    return save(MARK, async () => {
      const { active } = await api.setAdminBookingCardActive(card.id, !card.active);
      setCreated(false);
      setCard((current) => current && { ...current, active });
      setConfirmed((current) => current && { ...current, active });
    });
  }

  return <FacilityPage
    testId="admin-booking-card-view"
    title={confirmed?.label ?? t("admin.facility.cards")}
    error={error ?? (missing ? t("admin.facility.cardNotFound") : undefined) ?? clubError}
    retry={missing ? undefined : () => { clear(); loadClub(); retryLoad(); }}
    success={success ?? (created ? t("admin.facility.cardCreated") : undefined)}
  >
    {card !== undefined && club !== undefined && <>
      <Link data-testid="back-to-cards" className="font-semibold underline" to="/admin/facility/booking-cards">
        {t("admin.facility.backToCards")}
      </Link>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <TextField data-testid="card-label" disabled={disabled} label={t("admin.facility.label")} value={card.label} onChange={(event) => setCard({ ...card, label: event.target.value })} />
          <CardColorField testId="card-color" disabled={disabled} value={card.color} changed={(color) => setCard({ ...card, color })} />
          <CardPreview label={card.label} color={card.color} showGenericOccupancy={card.showGenericOccupancy} />
          <Checkbox disabled={disabled} data-testid="card-generic-occupancy" label={t("admin.facility.showGenericOccupancy")} checked={card.showGenericOccupancy} changed={(showGenericOccupancy) => setCard({ ...card, showGenericOccupancy })} />
          <PlayerCounts idPrefix="card-counts" disabled={disabled} counts={card.allowedPlayerCounts} changed={(allowedPlayerCounts) => setCard({ ...card, allowedPlayerCounts })} />
        </div>
        <div className="grid content-start gap-4">
          <AllowedRoleCheckboxes disabled={disabled} testIdPrefix="card-allowed-roles" selected={card.allowedRoles} changed={(allowedRoles) => setCard({ ...card, allowedRoles })} />
          <ManagingRoleCheckboxes disabled={disabled} testIdPrefix="card-managing-roles" selected={card.managingRoles} changed={(managingRoles) => setCard({ ...card, managingRoles })} />
          <BookingRules>
            <Checkbox disabled={disabled} data-testid="card-counts-against-limits" label={t("admin.facility.countsAgainstLimits")} checked={card.countsAgainstLimits} changed={(countsAgainstLimits) => setCard({ ...card, countsAgainstLimits })} />
            <Checkbox disabled={disabled} data-testid="card-guest-allowed" label={t("admin.facility.guestAllowed")} checked={card.guestAllowed} changed={(guestAllowed) => setCard({ ...card, guestAllowed })} />
            <AmountField kind="guestFee" testId="card-guest-fee" disabled={disabled} currency={club.currency} invalid={feeInvalid}
                         refused={refusesField(failure, "guestFeeMinor")} changed={changeFee}
                         value={feeDraft ?? minorAsDecimal(card.guestFeeMinor, i18n.language, club.currency)} />
            {card.allowedRoles.includes("EXTERNAL") &&
              <AmountField kind="externalPrice" testId="card-external-price" disabled={disabled} currency={club.currency} invalid={priceInvalid}
                           refused={refusesField(failure, "externalPriceMinor")} changed={changePrice}
                           value={priceDraft ?? minorAsDecimal(card.externalPriceMinor, i18n.language, club.currency)} />}
            {card.id === COURT_CLOSED
              ? <p data-testid="card-grants-access-closure" className="text-muted text-sm">{t("admin.facility.grantsAccessClosure")}</p>
              : <Checkbox disabled={disabled} data-testid="card-grants-access" label={t("admin.facility.grantsAccess")} hint={t("admin.facility.grantsAccessHint")} checked={card.grantsAccess} changed={(grantsAccess) => setCard({ ...card, grantsAccess })} />}
            {card.id === COURT_CLOSED
              ? <p data-testid="card-signals-occupancy-closure" className="text-muted text-sm">{t("admin.facility.signalsOccupancyClosure")}</p>
              : <Checkbox disabled={disabled} data-testid="card-signals-occupancy" label={t("admin.facility.signalsOccupancy")} hint={t("admin.facility.signalsOccupancyHint")} checked={card.signalsOccupancy} changed={(signalsOccupancy) => setCard({ ...card, signalsOccupancy })} />}
            {card.id === COURT_CLOSED
              ? <p data-testid="card-holds-doors-open-closure" className="text-muted text-sm">{t("admin.facility.holdsDoorsOpenClosure")}</p>
              : <Checkbox disabled={disabled} data-testid="card-holds-doors-open" label={t("admin.facility.holdsDoorsOpen")} hint={t("admin.facility.holdsDoorsOpenHint")} checked={card.holdsDoorsOpen} changed={(holdsDoorsOpen) => setCard({ ...card, holdsDoorsOpen })} />}
          </BookingRules>
        </div>
      </div>
      <Button variant={card.active ? "destructive" : "primary"} disabled={disabled} data-testid="toggle-card" className="justify-self-start" type="button" onClick={() => void toggleActive()}>{t(card.active ? "admin.deactivate" : "admin.activate")}</Button>
      <ImpactPanel kind="booking-card" subject={card.id} timeZone={club.timeZone} ask={() => api.bookingCardImpact(card.id)} reportError={reportError} />
      <SaveBar id={MARK} subject={t("admin.facility.card")} saveTestId="save-card" unsaved={feeInvalid || priceInvalid || differs(card, confirmed)}
               pending={disabled} save={() => void saveCard()} discard={discard} />
    </>}
  </FacilityPage>;
}
