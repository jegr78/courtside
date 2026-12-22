import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BookingCorrection, CancelScope, CorrectableBooking, PublicBookingCard } from "../api/client";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { DialogBody } from "../components/DialogBody";
import { LoadingStatus } from "../components/LoadingGroup";
import { Modal } from "../components/Modal";
import { useReportedFailure } from "../failures/useReportedFailure";
import { ScopeFields } from "./ScopeFields";

/** Corrects what was entered in a booking; {@code read}, {@code readCards} and {@code save} decide in whose name. */
export function CorrectionDialog({ read, readCards, save, closed, completed }: {
  read: () => Promise<CorrectableBooking>;
  readCards: () => Promise<PublicBookingCard[]>;
  save: (correction: BookingCorrection) => Promise<void>;
  closed: () => void;
  completed: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [booking, setBooking] = useState<CorrectableBooking>();
  const [scope, setScope] = useState<CancelScope>("THIS");
  const [note, setNote] = useState("");
  const [cards, setCards] = useState<PublicBookingCard[]>([]);
  const [cardId, setCardId] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const { message: error, report, clear } = useReportedFailure();
  const [readOnce] = useState(() => async () => {
    const [found, offered] = await Promise.all([read(), readCards()]);
    return { found, offered };
  });

  useEffect(() => {
    let active = true;
    readOnce().then(({ found, offered }) => {
      if (!active) return;
      setCards(offered.filter((card) => card.id !== found.cardId));
      setCardId(found.cardId);
      setBooking(found);
      setNote(found.note ?? "");
      setNames(Object.fromEntries(found.guests.map((guest) => [guest.participantId, guest.guestName])));
    }).catch((failure: unknown) => { if (active) report(failure); });
    return () => { active = false; };
  }, [readOnce, report]);

  const started = booking !== undefined && !booking.guestNamesOpen;
  // Once this date has started, its booker still chooses the card of the dates ahead.
  const cardLocked = booking !== undefined && !booking.cardOpen && !(started && scope !== "THIS");
  const renamed = booking?.guests.filter((guest) => booking.guestNamesOpen && names[guest.participantId]?.trim() !== guest.guestName.trim()) ?? [];
  const recarded = booking !== undefined && cardId !== booking.cardId;
  // Choosing more dates alone spreads the note; with a new card the notes of the other dates stay.
  const reworded = booking !== undefined && (note.trim() !== (booking.note ?? "").trim() || (scope !== "THIS" && !recarded));
  const nameless = renamed.some((guest) => !names[guest.participantId]?.trim());

  async function submit() {
    setPending(true);
    clear();
    try {
      await save({
        scope,
        ...(recarded ? { cardId } : {}),
        ...(reworded ? { note: note.trim() } : {}),
        ...(renamed.length > 0 ? { guests: renamed.map((guest) => ({ participantId: guest.participantId, guestName: names[guest.participantId].trim() })) } : {})
      });
      await completed();
    } catch (failure) {
      report(failure);
    } finally {
      setPending(false);
    }
  }

  // A save that answers after the dialog is gone would close the next one and drop its text.
  const close = () => { if (!pending) closed(); };

  return <Modal labelledBy="correct-booking-title" closed={close} width="lg" composed testId="correction-dialog">
    <DialogBody><div className="grid gap-4">
      <h2 id="correct-booking-title" className="text-xl font-bold">{t("booking.correct.title")}</h2>
      {!booking && !error && <LoadingStatus />}
      {booking && <>
        {booking.seriesId && <ScopeFields scope={scope} changed={(chosen) => { setScope(chosen); if (chosen === "THIS" && !booking.cardOpen) setCardId(booking.cardId); }} t={t} />}
        {scope !== "THIS" && <p data-testid="correct-series-hint" className="text-muted text-sm">{t("booking.correct.seriesHint")}</p>}
        <label className="grid gap-1 font-semibold">{t("booking.card")}
          <select data-testid="correct-card" value={cardId} disabled={cardLocked} onChange={(event) => setCardId(event.target.value)} className="form-control w-full min-w-0 rounded-lg border px-3 py-3">
            <option value={booking.cardId}>{booking.cardLabel}</option>
            {cards.map((card) => <option key={card.id} value={card.id}>{card.label}</option>)}
          </select>
        </label>
        {cardLocked && !started && <p data-testid="correct-card-charged" className="text-muted text-sm">{t("booking.correction.charged")}</p>}
        {recarded && booking.guests.length > 0 && <p data-testid="correct-card-fee" className="text-muted text-sm">{t("booking.correct.cardFee")}</p>}
        <label className="grid gap-1 font-semibold">{t("booking.note")}
          <textarea data-testid="correct-note" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} className="form-control rounded-lg border px-3 py-3" />
        </label>
        {booking.guests.map((guest, index) => <label key={guest.participantId} className="grid gap-1 font-semibold">
          {t(booking.guests.length > 1 ? "booking.guestNumber" : "booking.guest", { number: index + 1 })}
          <input data-testid="correct-guest" value={names[guest.participantId] ?? ""} disabled={!booking.guestNamesOpen}
            onChange={(event) => setNames((current) => ({ ...current, [guest.participantId]: event.target.value }))}
            className="form-control rounded border px-3 py-2" />
        </label>)}
        {started && <p data-testid="guest-names-closed" className="text-muted text-sm">{t("booking.correction.started")}</p>}
      </>}
    </div></DialogBody>
    {error && <div className="shrink-0 px-6 pt-3"><Alert>{error}</Alert></div>}
    <div className="surface-panel border-structural flex shrink-0 gap-2 border-t px-6 py-4">
      <Button variant="primary" data-testid="save-correction" disabled={pending || nameless || (!reworded && !recarded && renamed.length === 0)} onClick={() => void submit()}>{t("booking.correct.save")}</Button>
      <Button variant="secondary" disabled={pending} onClick={close}>{t("booking.close")}</Button>
    </div>
  </Modal>;
}
